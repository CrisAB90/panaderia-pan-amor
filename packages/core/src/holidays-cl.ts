/**
 * Feriados nacionales de Chile calculados a partir de las leyes permanentes vigentes.
 *
 * IMPORTANTE: los feriados extraordinarios (p. ej. días de elecciones, leyes especiales de
 * un año puntual) y los regionales NO se pueden calcular: deben cargarse en la tabla
 * `holidays` con kind = 'ad_hoc' o 'regional' a partir de una fuente oficial
 * (Diario Oficial / www.feriados.cl / Ministerio del Interior). Revisar cada año.
 *
 * Fuentes legales consideradas:
 *  - Código del Trabajo y Ley 19.973 (feriados generales).
 *  - Ley 2.977 y Ley 19.668: traslado a lunes de San Pedro y San Pablo y Encuentro de Dos Mundos.
 *  - Ley 20.299: Día de las Iglesias Evangélicas y Protestantes (con traslado a viernes).
 *  - Ley 20.215: 17 de septiembre cuando cae lunes. Ley 20.983: 20 de septiembre cuando cae viernes.
 *  - Ley 21.357: Día Nacional de los Pueblos Indígenas (solsticio de invierno, desde 2021).
 *  - Ley 19.973 / 18.432: irrenunciables (1/1, 1/5, 18/9, 19/9, 25/12).
 */
import type { DateKey, Holiday } from './types';
import { addDays, dateKeyFromParts, toDateKey, weekday } from './time';

/** Domingo de Pascua (algoritmo anónimo gregoriano / Meeus-Jones-Butcher). */
export function easterSunday(year: number): DateKey {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return dateKeyFromParts(year, month, day);
}

// Términos periódicos de Meeus (Astronomical Algorithms, cap. 27).
const SOLSTICE_TERMS: [number, number, number][] = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
  [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
  [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
  [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
  [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
  [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
];

/** Instante (UTC) del solsticio de junio, precisión de ~1 minuto para 2000-3000. */
export function juneSolstice(year: number): Date {
  const Y = (year - 2000) / 1000;
  const jde0 = 2451716.56767 + 365241.62603 * Y + 0.00325 * Y ** 2 + 0.00888 * Y ** 3 - 0.0003 * Y ** 4;
  const T = (jde0 - 2451545.0) / 36525;
  const rad = Math.PI / 180;
  const W = (35999.373 * T - 2.47) * rad;
  const dl = 1 + 0.0334 * Math.cos(W) + 0.0007 * Math.cos(2 * W);
  const S = SOLSTICE_TERMS.reduce((acc, [A, B, C]) => acc + A * Math.cos((B + C * T) * rad), 0);
  const jde = jde0 + (0.00001 * S) / dl;
  const deltaTSeconds = 69; // TT − UTC aproximado
  return new Date((jde - 2440587.5) * 86400000 - deltaTSeconds * 1000);
}

/** Ley 19.668: martes/miércoles/jueves → lunes anterior; viernes → lunes siguiente. */
function movedToMonday(key: DateKey): DateKey {
  const wd = weekday(key);
  if (wd === 2 || wd === 3 || wd === 4) return addDays(key, -(wd - 1));
  if (wd === 5) return addDays(key, 3);
  return key;
}

/** Ley 20.299: si el 31/10 es martes → viernes 27; si es miércoles → viernes 2/11. */
function evangelicalDay(year: number): DateKey {
  const key = dateKeyFromParts(year, 10, 31);
  const wd = weekday(key);
  if (wd === 2) return addDays(key, -4);
  if (wd === 3) return addDays(key, 2);
  return key;
}

export function chileHolidays(year: number): Holiday[] {
  const k = (m: number, d: number) => dateKeyFromParts(year, m, d);
  const easter = easterSunday(year);
  const list: Holiday[] = [
    { date: k(1, 1), name: 'Año Nuevo', irrenunciable: true, kind: 'national' },
    { date: addDays(easter, -2), name: 'Viernes Santo', irrenunciable: false, kind: 'national' },
    { date: addDays(easter, -1), name: 'Sábado Santo', irrenunciable: false, kind: 'national' },
    { date: k(5, 1), name: 'Día Nacional del Trabajo', irrenunciable: true, kind: 'national' },
    { date: k(5, 21), name: 'Día de las Glorias Navales', irrenunciable: false, kind: 'national' },
    { date: movedToMonday(k(6, 29)), name: 'San Pedro y San Pablo', irrenunciable: false, kind: 'national' },
    { date: k(7, 16), name: 'Día de la Virgen del Carmen', irrenunciable: false, kind: 'national' },
    { date: k(8, 15), name: 'Asunción de la Virgen', irrenunciable: false, kind: 'national' },
    { date: k(9, 18), name: 'Independencia Nacional', irrenunciable: true, kind: 'national' },
    { date: k(9, 19), name: 'Día de las Glorias del Ejército', irrenunciable: true, kind: 'national' },
    { date: movedToMonday(k(10, 12)), name: 'Encuentro de Dos Mundos', irrenunciable: false, kind: 'national' },
    { date: evangelicalDay(year), name: 'Día de las Iglesias Evangélicas y Protestantes', irrenunciable: false, kind: 'national' },
    { date: k(11, 1), name: 'Día de Todos los Santos', irrenunciable: false, kind: 'national' },
    { date: k(12, 8), name: 'Inmaculada Concepción', irrenunciable: false, kind: 'national' },
    { date: k(12, 25), name: 'Navidad', irrenunciable: true, kind: 'national' },
  ];
  if (year >= 2021) {
    list.push({
      date: toDateKey(juneSolstice(year), 'America/Santiago'),
      name: 'Día Nacional de los Pueblos Indígenas', irrenunciable: false, kind: 'national',
    });
  }
  if (weekday(k(9, 17)) === 1) list.push({ date: k(9, 17), name: 'Fiestas Patrias (feriado adicional)', irrenunciable: false, kind: 'national' });
  if (year >= 2017 && weekday(k(9, 20)) === 5) list.push({ date: k(9, 20), name: 'Fiestas Patrias (feriado adicional)', irrenunciable: false, kind: 'national' });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** Feriados de un rango de años indexados por fecha. */
export function holidayMap(years: number[], extra: Holiday[] = []): Map<DateKey, Holiday[]> {
  const map = new Map<DateKey, Holiday[]>();
  for (const h of [...years.flatMap(chileHolidays), ...extra]) {
    const arr = map.get(h.date) ?? [];
    if (!arr.some((x) => x.name === h.name)) arr.push(h);
    map.set(h.date, arr);
  }
  return map;
}
