/**
 * Contrato del asistente familiar.
 *
 * Toda acción sugerida (por el intérprete local o por un modelo de IA) se expresa como una
 * PROPUESTA que el usuario debe confirmar antes de aplicarse. Las respuestas de la IA se
 * validan y sanean con `sanitizeProposal`: nunca se confía en su salida tal cual.
 */
import type { DateKey, MealSlot, Member } from './types';
import { formatRRule, parseRRule, type ByDay, type RRule } from './recurrence';
import { addDays, dateKeyFromParts, daysInMonth, parseDateKey, toDateKey, weekday, zonedToUtc } from './time';

export interface ProposedEvent {
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  rrule?: string | null;
  memberIds: string[];
  location?: string | null;
  description?: string | null;
}

export type ProposedAction =
  | { type: 'create_event'; event: ProposedEvent }
  | { type: 'add_list_items'; listName?: string | null; items: { name: string; quantity?: number | null; unit?: string | null }[] }
  | { type: 'set_meal'; date: DateKey; slot: MealSlot; title: string }
  | { type: 'create_chore'; title: string; assigneeMemberId?: string | null; rrule?: string | null; dueDate?: DateKey | null };

export type AssistantProvider = 'local-rules' | 'openai';

export interface AssistantProposal {
  summary: string;
  actions: ProposedAction[];
  warnings: string[];
  provider: AssistantProvider;
}

export interface ParseContext {
  now: Date;
  tz: string;
  members: Pick<Member, 'id' | 'displayName'>[];
}

// --------------------------------------------------------------------------------------
// Normalización que preserva posiciones (á→a, ñ→n) para poder recortar el texto original.
function normalize(s: string): string {
  let out = '';
  for (const ch of s) {
    const base = ch.normalize('NFD')[0] ?? ch;
    out += ch.length === 1 ? base.toLowerCase() : ch.toLowerCase();
  }
  return out;
}

const WEEKDAY_WORDS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTH_WORDS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WD = WEEKDAY_WORDS.join('|');
const NUM_WORDS: Record<string, number> = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, media: 0.5 };

class Cursor {
  norm: string;
  orig: string;
  constructor(text: string) {
    this.orig = text;
    this.norm = normalize(text);
  }
  /** Busca y consume (blanquea) la primera coincidencia. */
  take(re: RegExp): RegExpExecArray | null {
    const m = re.exec(this.norm);
    if (!m) return null;
    const blank = ' '.repeat(m[0].length);
    this.norm = this.norm.slice(0, m.index) + blank + this.norm.slice(m.index + m[0].length);
    this.orig = this.orig.slice(0, m.index) + blank + this.orig.slice(m.index + m[0].length);
    return m;
  }
}

function nextWeekday(today: DateKey, target: number, mode: 'next' | 'this' | 'plain'): DateKey {
  let diff = (target - weekday(today) + 7) % 7;
  if (diff === 0 && mode !== 'this') diff = 7;
  return addDays(today, diff);
}

function cleanupTitle(s: string): string {
  let t = s.replace(/\s+/g, ' ').trim();
  const lead = /^(por favor\s+)?(agenda(r|me)?|anota(r|me)?|crea(r)?|agrega(r)?|añade|anade|pon(er|me)?|recu[eé]rda(me|nos)?|recordar|record[aá]rmelo|programa(r)?|evento|cita|tengo|tiene|tenemos|hay)\b[:,]?\s*/i;
  const lead2 = /^(un|una|el|la|que|de|al calendario|en el calendario)\b\s*/i;
  for (let i = 0; i < 4; i++) t = t.replace(lead, '').replace(lead2, '').trim();
  const edge = /^(de|del|con|el|la|a|al|y|para|en|,|-)\s+|\s+(de|del|con|el|la|a|al|y|para|en|las|los|,|-)$/i;
  for (let i = 0; i < 6; i++) t = t.replace(edge, '').trim();
  t = t.replace(/\s+,/g, ',').replace(/^[,.:;-]+|[,.:;-]+$/g, '').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : '';
}

function to24(h: number, qualifier: string | undefined, warnings: string[], raw: string): number {
  if (qualifier === 'tarde' || qualifier === 'noche') return h < 12 ? h + 12 : h;
  if (qualifier === 'manana') return h === 12 ? 0 : h;
  if (h >= 1 && h <= 7) {
    warnings.push(`Interpreté "${raw.trim()}" como ${h + 12}:00. Corrígelo si era en la mañana.`);
    return h + 12;
  }
  return h;
}

/**
 * Intérprete de comandos en español basado en reglas (sin IA, sin red).
 * Entiende fechas relativas, horas, recurrencias simples, integrantes y listas de compras.
 */
export function parseSpanishCommand(text: string, ctx: ParseContext): AssistantProposal {
  const warnings: string[] = [];
  const input = text.trim();
  const today = toDateKey(ctx.now, ctx.tz);
  const n = normalize(input);

  // ---------------------------------------------------------------- Listas de compras
  const listRe = /^(?:por favor\s+)?(?:agrega(?:r)?|anade|añade|anadir|pon(?:er)?|compra(?:r)?|falta(?:n)?|necesitamos)\s+(.+?)(?:\s+(?:a|en)\s+la\s+lista(?:\s+del?\s+([\w\s]+))?)?\s*\.?$/;
  const lm = listRe.exec(n);
  const mentionsCalendarWords = /\b(a las|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|calendario|reunion|cita)\b/.test(n);
  if (lm && (/\blista\b/.test(n) || /^(?:compra|falta|necesitamos)/.test(n) || !mentionsCalendarWords)) {
    const start = n.indexOf(lm[1]!);
    const origItems = input.slice(start, start + lm[1]!.length);
    const items = origItems
      .split(/\s*,\s*|\s+y\s+|\s+e\s+/i)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((raw) => {
        const qm = /^(\d+(?:[.,]\d+)?|un|una|dos|tres|cuatro)\s+(?:(kg|kilos?|g|gramos?|l|litros?|paquetes?|cajas?|bolsas?|docenas?|unidades?)\s+(?:de\s+)?)?(.+)$/i.exec(raw);
        if (qm) {
          const q = NUM_WORDS[normalize(qm[1]!)] ?? Number(qm[1]!.replace(',', '.'));
          return { name: qm[3]!.trim(), quantity: q, unit: qm[2] ? qm[2].toLowerCase() : null };
        }
        return { name: raw, quantity: null, unit: null };
      })
      .map((it) => ({ ...it, name: it.name[0]!.toUpperCase() + it.name.slice(1) }));
    if (items.length) {
      return {
        summary: `Agregar ${items.length} ${items.length === 1 ? 'producto' : 'productos'} a la lista${lm[2] ? ` "${lm[2].trim()}"` : ''}.`,
        actions: [{ type: 'add_list_items', listName: lm[2]?.trim() ?? null, items }],
        warnings, provider: 'local-rules',
      };
    }
  }

  // ---------------------------------------------------------------- Comidas
  const mealRe = new RegExp(`^(?:para\\s+)?(?:el\\s+)?(desayuno|almuerzo|once|cena)\\s+(?:del?\\s+)?(?:(hoy|manana|${WD}))?\\s*(?::|hay|habra|comemos|sera|es)\\s+(.+)$`);
  const mm = mealRe.exec(n);
  if (mm) {
    const dayWord = mm[2];
    let date = today;
    if (dayWord === 'manana') date = addDays(today, 1);
    else if (dayWord && dayWord !== 'hoy') date = nextWeekday(today, WEEKDAY_WORDS.indexOf(dayWord), 'this');
    const start = n.lastIndexOf(mm[3]!);
    const title = cleanupTitle(input.slice(start));
    return {
      summary: `Planificar ${mm[1]} del ${date.split('-').reverse().join('/')}: ${title}.`,
      actions: [{ type: 'set_meal', date, slot: mm[1] as MealSlot, title }],
      warnings, provider: 'local-rules',
    };
  }

  // ---------------------------------------------------------------- Eventos
  const c = new Cursor(input);
  let date: DateKey | null = null;
  let rule: RRule | null = null;
  let hour: number | null = null;
  let minute = 0;
  let endHour: number | null = null;
  let endMinute = 0;
  let durationMin: number | null = null;

  // Recurrencia
  const recWd = c.take(new RegExp(`\\b(?:todos\\s+los|todas\\s+las|cada)\\s+((?:${WD})s?(?:(?:\\s*,\\s*|\\s+y\\s+)(?:${WD})s?)*)\\b`));
  if (recWd) {
    const days = recWd[1]!.split(/\s*,\s*|\s+y\s+/).map((w) => WEEKDAY_WORDS.indexOf(w.replace(/(sabado|domingo)s$/, '$1'))).filter((d) => d >= 0);
    rule = { freq: 'WEEKLY', interval: 1, byDay: days.map<ByDay>((d) => ({ weekday: d })) };
    date = days.map((d) => nextWeekday(today, d, 'this')).sort()[0]!;
  } else if (c.take(/\b(?:todos\s+los\s+dias|cada\s+dia|diariamente)\b/)) {
    rule = { freq: 'DAILY', interval: 1 };
  } else if (c.take(/\b(?:cada\s+semana|semanalmente|todas\s+las\s+semanas)\b/)) {
    rule = { freq: 'WEEKLY', interval: 1 };
  } else if (c.take(/\b(?:cada\s+mes|mensualmente|todos\s+los\s+meses)\b/)) {
    rule = { freq: 'MONTHLY', interval: 1 };
  } else if (c.take(/\b(?:cada\s+ano|todos\s+los\s+anos|anualmente)\b/)) {
    rule = { freq: 'YEARLY', interval: 1 };
  }

  // Calificador de parte del día (antes que "mañana" como día)
  const qual = c.take(/\b(?:de|en|por)\s+la\s+(manana|tarde|noche)\b/);
  const qualifier = qual?.[1];

  // Fecha
  let m: RegExpExecArray | null;
  if (!date) {
    if (c.take(/\bpasado\s+manana\b/)) date = addDays(today, 2);
    else if (c.take(/\bmanana\b/)) date = addDays(today, 1);
    else if (c.take(/\bhoy\b/)) date = today;
    else if ((m = c.take(/\b(?:el\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/))) {
      const d = +m[1]!, mo = +m[2]!;
      let y = m[3] ? +m[3] : parseDateKey(today).year;
      if (y < 100) y += 2000;
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)) {
        date = dateKeyFromParts(y, mo, d);
        if (!m[3] && date < today) date = dateKeyFromParts(y + 1, mo, d);
      } else warnings.push(`La fecha ${m[0].trim()} no es válida.`);
    } else if ((m = c.take(new RegExp(`\\b(?:el\\s+)?(\\d{1,2})\\s+de\\s+(${MONTH_WORDS.join('|')})(?:\\s+(?:de|del)\\s+(\\d{4}))?\\b`)))) {
      const d = +m[1]!, mo = MONTH_WORDS.indexOf(m[2]!) + 1;
      let y = m[3] ? +m[3] : parseDateKey(today).year;
      if (d <= daysInMonth(y, mo)) {
        date = dateKeyFromParts(y, mo, d);
        if (!m[3] && date < today) { y += 1; date = dateKeyFromParts(y, mo, d); }
      }
    } else if ((m = c.take(new RegExp(`\\b(?:el\\s+|este\\s+|el\\s+proximo\\s+|proximo\\s+)?(${WD})(\\s+proximo)?\\b`)))) {
      const mode = /proximo/.test(m[0]) ? 'next' : /este/.test(m[0]) ? 'this' : 'plain';
      date = nextWeekday(today, WEEKDAY_WORDS.indexOf(m[1]!), mode === 'plain' ? 'this' : mode);
    }
  }

  // Hora: rango "de 10 a 12", "de 10:30 a 12"
  if ((m = c.take(/\b(?:de|desde)\s+(?:las\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:hrs?|h)?\s+(?:a|hasta)\s+(?:las\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:hrs?|h)?\b/))) {
    hour = to24(+m[1]!, qualifier, warnings, m[1]!);
    minute = m[2] ? +m[2] : 0;
    endHour = +m[3]!;
    if (endHour < hour && endHour + 12 <= 23) endHour += 12;
    endMinute = m[4] ? +m[4] : 0;
  } else if (c.take(/\b(?:al|a\s+el)?\s*mediodia\b/)) {
    hour = 12;
  } else if ((m = c.take(/\b(?:a\s+las?|a\s+la|desde\s+las?)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:hrs?|horas|h)?\b/))
          || (m = c.take(/\b(\d{1,2})[:.](\d{2})\s*(?:hrs?|h)?\b/))
          || (m = c.take(/\b(\d{1,2})\s*(?:hrs|h)\b/))) {
    const h = +m[1]!;
    if (h <= 23) {
      hour = m[2] || h >= 13 || h === 0 ? h : to24(h, qualifier, warnings, m[0]);
      if (m[2] && qualifier && h < 12 && qualifier !== 'manana') hour = h + 12;
      minute = m[2] ? +m[2] : 0;
      if (minute > 59) { warnings.push('Minutos inválidos.'); minute = 0; }
    }
  }
  if (hour !== null && endHour === null && (m = c.take(/\b(?:hasta|a)\s+las\s+(\d{1,2})(?:[:.](\d{2}))?\b/))) {
    endHour = +m[1]!;
    if (endHour < hour && endHour + 12 <= 23) endHour += 12;
    endMinute = m[2] ? +m[2] : 0;
  }
  if ((m = c.take(/\b(?:por|durante)\s+(\d+|una?|dos|tres|cuatro|media)\s+(horas?|minutos?|mins?)(\s+y\s+media)?\b/))) {
    const q = NUM_WORDS[m[1]!] ?? Number(m[1]);
    durationMin = /^h/.test(m[2]!) ? q * 60 : q;
    if (m[3]) durationMin += 30;
  } else if (c.take(/\b(?:por|durante)\s+(?:una\s+)?hora\s+y\s+media\b/)) durationMin = 90;

  // Integrantes
  const memberIds: string[] = [];
  if (c.take(/\b(?:toda\s+la\s+familia|todos\s+nosotros|en\s+familia)\b/)) memberIds.push(...ctx.members.map((x) => x.id));
  for (const mem of ctx.members) {
    const nm = normalize(mem.displayName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (c.take(new RegExp(`\\b(?:de|del|con|para|a)?\\s*${nm}\\b`)) && !memberIds.includes(mem.id)) memberIds.push(mem.id);
  }

  // Lugar: "en el colegio", "en la clínica Alemana" (al final de la frase)
  let location: string | null = null;
  const lm2 = /\s+en\s+((?:el|la|los|las|casa\s+de)\s+[^,.]+?)\s*[.]?\s*$/i.exec(normalize(c.orig.replace(/\s+$/, '')));
  if (lm2) {
    const idx = normalize(c.orig).lastIndexOf(lm2[1]!);
    if (idx >= 0) {
      location = c.orig.slice(idx, idx + lm2[1]!.length).trim();
      c.orig = c.orig.slice(0, idx) + ' '.repeat(lm2[1]!.length) + c.orig.slice(idx + lm2[1]!.length);
      c.orig = c.orig.replace(/\s+en\s*$/i, ' ');
      location = location[0]!.toUpperCase() + location.slice(1);
    }
  }

  const title = cleanupTitle(c.orig);
  if (!date && hour === null && !rule) {
    return {
      summary: 'No pude identificar una fecha u hora.',
      actions: [], provider: 'local-rules',
      warnings: ['Prueba con algo como: "Dentista de Sofía el martes a las 16:30" o "Agrega leche y pan a la lista".'],
    };
  }
  if (!title) warnings.push('No identifiqué un título; usa "Evento" o edítalo.');
  date ??= today;

  const { year, month, day } = parseDateKey(date);
  let startsAt: Date, endsAt: Date;
  const allDay = hour === null;
  if (allDay) {
    startsAt = zonedToUtc(year, month, day, 0, 0, ctx.tz);
    const nk = parseDateKey(addDays(date, 1));
    endsAt = zonedToUtc(nk.year, nk.month, nk.day, 0, 0, ctx.tz);
  } else {
    startsAt = zonedToUtc(year, month, day, hour!, minute, ctx.tz);
    if (endHour !== null) endsAt = zonedToUtc(year, month, day, endHour, endMinute, ctx.tz);
    else endsAt = new Date(startsAt.getTime() + (durationMin ?? 60) * 60000);
    if (endsAt <= startsAt) endsAt = new Date(startsAt.getTime() + 60 * 60000);
    if (!rule && startsAt < ctx.now) warnings.push('La fecha y hora indicadas ya pasaron.');
  }

  const event: ProposedEvent = {
    title: title || 'Evento',
    startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay,
    rrule: rule ? formatRRule(rule) : null, memberIds, location,
  };
  const who = memberIds.length ? ` para ${memberIds.map((id) => ctx.members.find((x) => x.id === id)?.displayName).join(', ')}` : '';
  return {
    summary: `Crear "${event.title}"${who}.`,
    actions: [{ type: 'create_event', event }],
    warnings, provider: 'local-rules',
  };
}

// --------------------------------------------------------------------------------------
// Saneamiento de propuestas provenientes de un modelo de IA (entrada no confiable).

const isoOk = (s: unknown): s is string => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /\d{4}-\d{2}-\d{2}T/.test(s);
const dateKeyOk = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (s: unknown, max: number): string | null =>
  typeof s === 'string' && s.trim() ? s.trim().slice(0, max) : null;

export function sanitizeProposal(raw: unknown, ctx: { memberIds: string[] }, provider: AssistantProvider): AssistantProposal {
  const r = (raw ?? {}) as Record<string, unknown>;
  const warnings: string[] = Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === 'string').slice(0, 10).map((w) => w.slice(0, 300)) : [];
  const actions: ProposedAction[] = [];
  const validMembers = (ids: unknown) => (Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string' && ctx.memberIds.includes(x)) : []);
  for (const a of Array.isArray(r.actions) ? r.actions.slice(0, 30) : []) {
    const act = a as Record<string, unknown>;
    if (act.type === 'create_event') {
      const e = (act.event ?? {}) as Record<string, unknown>;
      const title = str(e.title, 200);
      if (!title || !isoOk(e.startsAt) || !isoOk(e.endsAt) || Date.parse(e.endsAt) < Date.parse(e.startsAt)) {
        warnings.push('Se descartó un evento con datos incompletos o inválidos.');
        continue;
      }
      let rrule: string | null = null;
      if (typeof e.rrule === 'string' && e.rrule) {
        try { rrule = formatRRule(parseRRule(e.rrule)); } catch { warnings.push(`Se ignoró una repetición inválida (${e.rrule.slice(0, 40)}).`); }
      }
      actions.push({ type: 'create_event', event: {
        title, startsAt: new Date(e.startsAt).toISOString(), endsAt: new Date(e.endsAt).toISOString(),
        allDay: e.allDay === true, rrule, memberIds: validMembers(e.memberIds),
        location: str(e.location, 300), description: str(e.description, 2000),
      } });
    } else if (act.type === 'add_list_items') {
      const items = (Array.isArray(act.items) ? act.items : []).slice(0, 100).flatMap((it) => {
        const o = it as Record<string, unknown>;
        const name = str(o.name, 120);
        if (!name) return [];
        const q = typeof o.quantity === 'number' && o.quantity > 0 && o.quantity < 100000 ? o.quantity : null;
        return [{ name, quantity: q, unit: str(o.unit, 20) }];
      });
      if (items.length) actions.push({ type: 'add_list_items', listName: str(act.listName, 60), items });
    } else if (act.type === 'set_meal') {
      const slot = act.slot as MealSlot;
      const title = str(act.title, 120);
      if (dateKeyOk(act.date) && ['desayuno', 'almuerzo', 'once', 'cena'].includes(slot) && title) {
        actions.push({ type: 'set_meal', date: act.date, slot, title });
      }
    } else if (act.type === 'create_chore') {
      const title = str(act.title, 120);
      if (!title) continue;
      let rrule: string | null = null;
      if (typeof act.rrule === 'string' && act.rrule) { try { rrule = formatRRule(parseRRule(act.rrule)); } catch { /* ignorar */ } }
      const assignee = typeof act.assigneeMemberId === 'string' && ctx.memberIds.includes(act.assigneeMemberId) ? act.assigneeMemberId : null;
      actions.push({ type: 'create_chore', title, rrule, assigneeMemberId: assignee, dueDate: dateKeyOk(act.dueDate) ? act.dueDate : null });
    }
  }
  return { summary: str(r.summary, 1000) ?? 'Propuesta del asistente', actions, warnings, provider };
}
