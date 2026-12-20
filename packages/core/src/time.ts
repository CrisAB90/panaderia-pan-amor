/**
 * Utilidades de zona horaria sin dependencias, basadas en Intl.
 * Necesarias porque America/Santiago tiene horario de verano (cambios en abril y septiembre):
 * una clase "todos los lunes 18:00" debe mantenerse a las 18:00 locales todo el año.
 */
import type { DateKey } from './types';

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Componentes de fecha/hora locales de un instante en la zona dada. */
export function toLocalParts(instant: Date | string | number, tz: string): LocalParts {
  const d = instant instanceof Date ? instant : new Date(instant);
  const out: Record<string, number> = {};
  for (const p of partsFormatter(tz).formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year!, month: out.month!, day: out.day!,
    hour: out.hour === 24 ? 0 : out.hour!, minute: out.minute!, second: out.second!,
  };
}

/** Desfase (ms) de la zona respecto de UTC en un instante. */
export function tzOffsetMs(utcMs: number, tz: string): number {
  const p = toLocalParts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Convierte una fecha-hora "de pared" en la zona dada a un instante UTC.
 * Horas inexistentes (salto de horario de verano) se desplazan hacia adelante;
 * horas ambiguas (fin del horario de verano) toman la primera ocurrencia.
 */
export function zonedToUtc(
  year: number, month: number, day: number, hour = 0, minute = 0, tz: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const off1 = tzOffsetMs(guess, tz);
  let result = guess - off1;
  const off2 = tzOffsetMs(result, tz);
  if (off2 !== off1) {
    const alt = guess - off2;
    // Si con el segundo desfase la hora local coincide, es la buena; si no, hora inexistente.
    const p = toLocalParts(alt, tz);
    if (p.hour === hour && p.minute === minute) result = alt;
    else result = Math.max(guess - off1, guess - off2);
  }
  return new Date(result);
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function dateKeyFromParts(y: number, m: number, d: number): DateKey {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** 'YYYY-MM-DD' local de un instante. */
export function toDateKey(instant: Date | string | number, tz: string): DateKey {
  const p = toLocalParts(instant, tz);
  return dateKeyFromParts(p.year, p.month, p.day);
}

export function parseDateKey(key: DateKey): { year: number; month: number; day: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { year: y!, month: m!, day: d! };
}

export function addDays(key: DateKey, n: number): DateKey {
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return dateKeyFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function diffDays(a: DateKey, b: DateKey): number {
  const pa = parseDateKey(a), pb = parseDateKey(b);
  return Math.round((Date.UTC(pa.year, pa.month - 1, pa.day) - Date.UTC(pb.year, pb.month - 1, pb.day)) / 86400000);
}

/** 0 = domingo … 6 = sábado. */
export function weekday(key: DateKey): number {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Inicio de semana (por defecto lunes, como en Chile). */
export function startOfWeek(key: DateKey, weekStart = 1): DateKey {
  const wd = weekday(key);
  return addDays(key, -((wd - weekStart + 7) % 7));
}

/** Instante UTC de la medianoche local de un día. */
export function startOfDayUtc(key: DateKey, tz: string): Date {
  const { year, month, day } = parseDateKey(key);
  return zonedToUtc(year, month, day, 0, 0, tz);
}

// ------------------------------------------------------------------ Formato regional

export const WEEKDAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const WEEKDAYS_SHORT_ES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** DD/MM/AAAA */
export function formatDateKey(key: DateKey): string {
  const { year, month, day } = parseDateKey(key);
  return `${pad2(day)}/${pad2(month)}/${year}`;
}

export function formatDate(instant: Date | string, tz: string): string {
  return formatDateKey(toDateKey(instant, tz));
}

/** HH:mm en 24 horas. */
export function formatTime(instant: Date | string, tz: string): string {
  const p = toLocalParts(instant, tz);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Mayúscula sólo en la primera letra ("Sábado 20 de diciembre"). */
export function capitalize(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** "sábado 20 de diciembre" */
export function formatLongDate(key: DateKey): string {
  const { month, day } = parseDateKey(key);
  return `${WEEKDAYS_ES[weekday(key)]} ${day} de ${MONTHS_ES[month - 1]}`;
}

/** Moneda: CLP no usa decimales. "$12.990" */
export function formatMoney(amount: number, currency = 'CLP', locale = 'es-CL'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency, maximumFractionDigits: currency === 'CLP' ? 0 : 2,
  }).format(amount);
}

/** Parsea 'DD/MM/AAAA' → DateKey (o null). */
export function parseDisplayDate(text: string): DateKey | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return dateKeyFromParts(y, mo, d);
}
