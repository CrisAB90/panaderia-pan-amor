import { describe, expect, it } from 'vitest';
import { detectConflicts, expandEvents, formatTime, parseSpanishCommand, sanitizeProposal, toDateKey, type CalendarEvent } from '../src';

const TZ = 'America/Santiago';
// Domingo 20/12/2026 10:00 en Santiago
const ctx = {
  now: new Date('2026-12-20T13:00:00Z'), tz: TZ,
  members: [{ id: 'm-sofia', displayName: 'Sofía' }, { id: 'm-beto', displayName: 'Beto' }],
};
const ev = (p: ReturnType<typeof parseSpanishCommand>) => {
  const a = p.actions[0];
  if (!a || a.type !== 'create_event') throw new Error('se esperaba create_event: ' + JSON.stringify(p));
  return a.event;
};

describe('intérprete local en español', () => {
  it('evento con integrante, día de la semana y hora', () => {
    const e = ev(parseSpanishCommand('Dentista de Sofía el martes a las 16:30', ctx));
    expect(e.title).toBe('Dentista');
    expect(e.memberIds).toEqual(['m-sofia']);
    expect(toDateKey(e.startsAt, TZ)).toBe('2026-12-22');
    expect(formatTime(e.startsAt, TZ)).toBe('16:30');
    expect(formatTime(e.endsAt, TZ)).toBe('17:30');
  });
  it('"mañana" como día y "de la tarde"', () => {
    const e = ev(parseSpanishCommand('Reunión de apoderados mañana a las 7 de la tarde', ctx));
    expect(toDateKey(e.startsAt, TZ)).toBe('2026-12-21');
    expect(formatTime(e.startsAt, TZ)).toBe('19:00');
    expect(e.title).toBe('Reunión de apoderados');
  });
  it('fecha explícita, rango horario y lugar', () => {
    const p = parseSpanishCommand('Cena de Navidad el 24/12 de 20:00 a 23:30 en casa de la abuela', ctx);
    const e = ev(p);
    expect(e.title).toBe('Cena de Navidad');
    expect(toDateKey(e.startsAt, TZ)).toBe('2026-12-24');
    expect(formatTime(e.endsAt, TZ)).toBe('23:30');
    expect(e.location).toBe('Casa de la abuela');
  });
  it('recurrencia semanal con varios días', () => {
    const e = ev(parseSpanishCommand('Fútbol de Beto todos los martes y jueves a las 18:00 por 2 horas', ctx));
    expect(e.rrule).toBe('FREQ=WEEKLY;BYDAY=TU,TH');
    expect(e.memberIds).toEqual(['m-beto']);
    expect(toDateKey(e.startsAt, TZ)).toBe('2026-12-22');
    expect(formatTime(e.endsAt, TZ)).toBe('20:00');
    expect(e.title).toBe('Fútbol');
  });
  it('fecha textual sin hora → todo el día; fecha pasada se mueve al año siguiente', () => {
    const e = ev(parseSpanishCommand('Cumpleaños de Beto el 3 de marzo', ctx));
    expect(e.allDay).toBe(true);
    expect(toDateKey(e.startsAt, TZ)).toBe('2027-03-03');
  });
  it('hora ambigua sin calificador asume la tarde y avisa', () => {
    const p = parseSpanishCommand('Once con los primos el sábado a las 5', ctx);
    expect(formatTime(ev(p).startsAt, TZ)).toBe('17:00');
    expect(p.warnings.join(' ')).toMatch(/17:00/);
  });
  it('lista de supermercado con cantidades', () => {
    const p = parseSpanishCommand('Agrega 2 litros de leche, pan y huevos a la lista', ctx);
    const a = p.actions[0]!;
    expect(a.type).toBe('add_list_items');
    if (a.type === 'add_list_items') {
      expect(a.items).toEqual([
        { name: 'Leche', quantity: 2, unit: 'litros' },
        { name: 'Pan', quantity: null, unit: null },
        { name: 'Huevos', quantity: null, unit: null },
      ]);
    }
  });
  it('planificación de comida', () => {
    const a = parseSpanishCommand('Almuerzo del lunes: cazuela de vacuno', ctx).actions[0]!;
    expect(a).toEqual({ type: 'set_meal', date: '2026-12-21', slot: 'almuerzo', title: 'Cazuela de vacuno' });
  });
  it('sin fecha ni hora no propone acciones', () => {
    expect(parseSpanishCommand('hola', ctx).actions).toHaveLength(0);
  });
});

describe('saneamiento de respuestas de IA', () => {
  it('descarta datos inválidos, integrantes ajenos y reglas incorrectas', () => {
    const p = sanitizeProposal({
      summary: 'x',
      actions: [
        { type: 'create_event', event: { title: 'Ok', startsAt: '2026-12-22T19:00:00Z', endsAt: '2026-12-22T20:00:00Z', memberIds: ['m-sofia', 'intruso'], rrule: 'FREQ=HOURLY' } },
        { type: 'create_event', event: { title: 'Sin fecha' } },
        { type: 'drop_database' },
        { type: 'add_list_items', items: [{ name: 'Pan', quantity: -3 }, { name: '' }] },
      ],
    }, { memberIds: ['m-sofia'] }, 'openai');
    expect(p.actions).toHaveLength(2);
    const e = p.actions[0]!;
    if (e.type === 'create_event') { expect(e.event.memberIds).toEqual(['m-sofia']); expect(e.event.rrule).toBeNull(); }
    expect(p.actions[1]).toEqual({ type: 'add_list_items', listName: null, items: [{ name: 'Pan', quantity: null, unit: null }] });
    expect(p.warnings.length).toBeGreaterThanOrEqual(2);
  });
});

describe('conflictos de horario', () => {
  it('detecta solapamiento sólo si comparten integrante', () => {
    const mk = (id: string, s: string, e: string, m: string[]): CalendarEvent => ({
      id, familyId: 'f', calendarId: 'c', title: id, startsAt: s, endsAt: e, allDay: false, timezone: TZ,
      exdates: [], memberIds: m, reminderMinutes: [], source: 'manual', updatedAt: s,
    });
    const occ = expandEvents([
      mk('a', '2026-12-22T19:00:00Z', '2026-12-22T20:00:00Z', ['s']),
      mk('b', '2026-12-22T19:30:00Z', '2026-12-22T21:00:00Z', ['s', 'b']),
      mk('c', '2026-12-22T19:30:00Z', '2026-12-22T21:00:00Z', ['x']),
      mk('d', '2026-12-22T20:00:00Z', '2026-12-22T21:00:00Z', ['s']),
    ], new Date('2026-12-01'), new Date('2027-01-01'));
    const c = detectConflicts(occ);
    expect(c.map((x) => `${x.a.eventId}-${x.b.eventId}`)).toEqual(['a-b', 'b-d']);
  });
});
