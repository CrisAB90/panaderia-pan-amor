/**
 * Expansión de eventos recurrentes (subconjunto de RFC 5545):
 * FREQ=DAILY|WEEKLY|MONTHLY|YEARLY; INTERVAL; BYDAY (con ordinal en MONTHLY: 1MO, -1FR);
 * BYMONTHDAY; COUNT; UNTIL. La recurrencia se calcula en hora local de la zona del evento.
 */
import type { CalendarEvent, DateKey, Occurrence } from './types';
import {
  addDays, dateKeyFromParts, daysInMonth, diffDays, parseDateKey, startOfWeek,
  toDateKey, toLocalParts, weekday, zonedToUtc,
} from './time';

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

export interface ByDay { weekday: number; ordinal?: number }

export interface RRule {
  freq: Freq;
  interval: number;
  byDay?: ByDay[];
  byMonthDay?: number[];
  count?: number;
  until?: Date;
}

export class RRuleError extends Error {}

export function parseRRule(text: string): RRule {
  const parts = Object.fromEntries(
    text.replace(/^RRULE:/, '').split(';').filter(Boolean).map((kv) => {
      const [k, v] = kv.split('=');
      if (!k || v === undefined) throw new RRuleError(`Segmento inválido: ${kv}`);
      return [k.toUpperCase(), v.toUpperCase()];
    }),
  );
  const freq = parts.FREQ as Freq | undefined;
  if (!freq || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) {
    throw new RRuleError('FREQ requerido (DAILY, WEEKLY, MONTHLY o YEARLY)');
  }
  const rule: RRule = { freq, interval: 1 };
  if (parts.INTERVAL) {
    const n = Number(parts.INTERVAL);
    if (!Number.isInteger(n) || n < 1 || n > 365) throw new RRuleError('INTERVAL inválido');
    rule.interval = n;
  }
  if (parts.BYDAY) {
    rule.byDay = parts.BYDAY.split(',').map((tok: string) => {
      const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(tok);
      if (!m) throw new RRuleError(`BYDAY inválido: ${tok}`);
      const bd: ByDay = { weekday: WEEKDAY_CODES.indexOf(m[2] as WeekdayCode) };
      if (m[1]) bd.ordinal = Number(m[1]);
      return bd;
    });
  }
  if (parts.BYMONTHDAY) {
    rule.byMonthDay = parts.BYMONTHDAY.split(',').map((t: string) => {
      const n = Number(t);
      if (!Number.isInteger(n) || n === 0 || n < -31 || n > 31) throw new RRuleError('BYMONTHDAY inválido');
      return n;
    });
  }
  if (parts.COUNT) {
    const n = Number(parts.COUNT);
    if (!Number.isInteger(n) || n < 1 || n > 10000) throw new RRuleError('COUNT inválido');
    rule.count = n;
  }
  if (parts.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(parts.UNTIL);
    if (!m) throw new RRuleError('UNTIL inválido');
    rule.until = m[4]
      ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!))
      : new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 23, 59, 59));
  }
  if (rule.count && rule.until) throw new RRuleError('COUNT y UNTIL son excluyentes');
  return rule;
}

export function formatRRule(rule: RRule): string {
  const out = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) out.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay?.length) {
    out.push(`BYDAY=${rule.byDay.map((b) => `${b.ordinal ?? ''}${WEEKDAY_CODES[b.weekday]}`).join(',')}`);
  }
  if (rule.byMonthDay?.length) out.push(`BYMONTHDAY=${rule.byMonthDay.join(',')}`);
  if (rule.count) out.push(`COUNT=${rule.count}`);
  if (rule.until) {
    const u = rule.until;
    const p = (n: number) => String(n).padStart(2, '0');
    out.push(`UNTIL=${u.getUTCFullYear()}${p(u.getUTCMonth() + 1)}${p(u.getUTCDate())}T${p(u.getUTCHours())}${p(u.getUTCMinutes())}${p(u.getUTCSeconds())}Z`);
  }
  return out.join(';');
}

/** Texto legible en español: "Cada semana: lunes y miércoles". */
export function describeRRule(text: string | null | undefined): string {
  if (!text) return 'No se repite';
  let r: RRule;
  try { r = parseRRule(text); } catch { return 'Repetición personalizada'; }
  const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
  const every: Record<Freq, [string, string]> = {
    DAILY: ['Todos los días', 'días'], WEEKLY: ['Cada semana', 'semanas'],
    MONTHLY: ['Cada mes', 'meses'], YEARLY: ['Cada año', 'años'],
  };
  let s = r.interval > 1 ? `Cada ${r.interval} ${every[r.freq][1]}` : every[r.freq][0];
  if (r.byDay?.length) {
    const ord = (o?: number) => (o === undefined ? '' : o === -1 ? 'último ' : `${o}.º `);
    s += `: ${join(r.byDay.map((b) => ord(b.ordinal) + names[b.weekday]))}`;
  }
  if (r.byMonthDay?.length) s += ` (día ${r.byMonthDay.join(', ')})`;
  if (r.count) s += `, ${r.count} veces`;
  if (r.until) s += `, hasta ${String(r.until.getUTCDate()).padStart(2, '0')}/${String(r.until.getUTCMonth() + 1).padStart(2, '0')}/${r.until.getUTCFullYear()}`;
  return s;
}

/** Días locales (DateKey) en que ocurre la regla, empezando en `startKey`, en orden. */
export function* iterateDates(rule: RRule, startKey: DateKey, hardLimit = 5000): Generator<DateKey> {
  const start = parseDateKey(startKey);
  let emitted = 0;
  let guard = 0;
  const emit = function* (keys: DateKey[]) {
    for (const k of keys.sort()) {
      if (k < startKey) continue;
      yield k;
    }
  };

  if (rule.freq === 'DAILY') {
    for (let i = 0; guard++ < hardLimit; i += rule.interval) {
      const k = addDays(startKey, i);
      if (rule.byDay && !rule.byDay.some((b) => b.weekday === weekday(k))) continue;
      yield k;
      if (rule.count && ++emitted >= rule.count) return;
    }
    return;
  }

  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay?.map((b) => b.weekday) ?? [weekday(startKey)];
    const week0 = startOfWeek(startKey, 1);
    for (let w = 0; guard++ < hardLimit; w += rule.interval) {
      const ws = addDays(week0, w * 7);
      const keys = days.map((wd) => addDays(ws, (wd - 1 + 7) % 7));
      for (const k of emit(keys)) {
        yield k;
        if (rule.count && ++emitted >= rule.count) return;
      }
    }
    return;
  }

  if (rule.freq === 'MONTHLY') {
    for (let mi = 0; guard++ < hardLimit; mi += rule.interval) {
      const y = start.year + Math.floor((start.month - 1 + mi) / 12);
      const m = ((start.month - 1 + mi) % 12) + 1;
      const dim = daysInMonth(y, m);
      const keys: DateKey[] = [];
      if (rule.byDay?.length) {
        for (const b of rule.byDay) {
          const matches: number[] = [];
          for (let d = 1; d <= dim; d++) if (weekday(dateKeyFromParts(y, m, d)) === b.weekday) matches.push(d);
          if (b.ordinal === undefined) matches.forEach((d) => keys.push(dateKeyFromParts(y, m, d)));
          else {
            const d = b.ordinal > 0 ? matches[b.ordinal - 1] : matches[matches.length + b.ordinal];
            if (d) keys.push(dateKeyFromParts(y, m, d));
          }
        }
      } else {
        for (const md of rule.byMonthDay ?? [start.day]) {
          const d = md > 0 ? md : dim + md + 1;
          if (d >= 1 && d <= dim) keys.push(dateKeyFromParts(y, m, d)); // meses sin ese día se omiten (RFC 5545)
        }
      }
      for (const k of emit(keys)) {
        yield k;
        if (rule.count && ++emitted >= rule.count) return;
      }
    }
    return;
  }

  // YEARLY: mismo mes y día; 29/02 sólo en años bisiestos.
  for (let yi = 0; guard++ < hardLimit; yi += rule.interval) {
    const y = start.year + yi;
    if (start.day > daysInMonth(y, start.month)) continue;
    yield dateKeyFromParts(y, start.month, start.day);
    if (rule.count && ++emitted >= rule.count) return;
  }
}

/**
 * Ocurrencias de un evento que se solapan con [rangeStart, rangeEnd).
 * Los eventos de todo el día se representan desde la medianoche local.
 */
export function expandEvent(ev: CalendarEvent, rangeStart: Date, rangeEnd: Date): Occurrence[] {
  if (ev.deletedAt) return [];
  const tz = ev.timezone || 'America/Santiago';
  const start = new Date(ev.startsAt);
  const end = new Date(ev.endsAt);
  const make = (s: Date, e: Date, recurring: boolean): Occurrence => ({
    key: `${ev.id}::${s.toISOString()}`,
    eventId: ev.id, event: ev,
    start: s.toISOString(), end: e.toISOString(), originalStart: s.toISOString(),
    allDay: ev.allDay, isRecurring: recurring,
  });
  const overlaps = (s: Date, e: Date) =>
    s < rangeEnd && (e > rangeStart || (e.getTime() === s.getTime() && s >= rangeStart));

  if (!ev.rrule) return overlaps(start, end) ? [make(start, end, false)] : [];

  let rule: RRule;
  try { rule = parseRRule(ev.rrule); } catch { return overlaps(start, end) ? [make(start, end, false)] : []; }

  const lp = toLocalParts(start, tz);
  const startKey = dateKeyFromParts(lp.year, lp.month, lp.day);
  const endKey = toDateKey(end, tz);
  const spanDays = diffDays(endKey, startKey);
  const el = toLocalParts(end, tz);
  const durationMs = end.getTime() - start.getTime();
  const ex = new Set(ev.exdates.map((d) => new Date(d).getTime()));
  const out: Occurrence[] = [];
  const rangeEndKey = toDateKey(rangeEnd, tz);

  for (const key of iterateDates(rule, startKey)) {
    if (key > rangeEndKey) break;
    const { year, month, day } = parseDateKey(key);
    const s = zonedToUtc(year, month, day, lp.hour, lp.minute, tz);
    if (rule.until && s > rule.until) break;
    let e: Date;
    if (ev.allDay || spanDays > 0) {
      const ek = parseDateKey(addDays(key, spanDays));
      e = zonedToUtc(ek.year, ek.month, ek.day, el.hour, el.minute, tz);
    } else {
      e = new Date(s.getTime() + durationMs);
    }
    if (ex.has(s.getTime())) continue;
    if (overlaps(s, e)) out.push(make(s, e, true));
  }
  return out;
}

/** Expande y ordena todos los eventos visibles en un rango. */
export function expandEvents(events: CalendarEvent[], rangeStart: Date, rangeEnd: Date): Occurrence[] {
  return events
    .flatMap((e) => expandEvent(e, rangeStart, rangeEnd))
    .sort((a, b) => (a.allDay === b.allDay ? a.start.localeCompare(b.start) : a.allDay ? -1 : 1));
}

/** ¿La regla de una tarea aplica a un día dado? (tareas recurrentes) */
export function ruleOccursOn(rrule: string, startKey: DateKey, key: DateKey): boolean {
  if (key < startKey) return false;
  let rule: RRule;
  try { rule = parseRRule(rrule); } catch { return false; }
  for (const k of iterateDates(rule, startKey)) {
    if (k === key) return true;
    if (k > key) return false;
  }
  return false;
}
