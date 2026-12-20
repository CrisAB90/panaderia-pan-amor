import { describe, expect, it } from 'vitest';
import { describeRRule, expandEvent, formatRRule, parseRRule, ruleOccursOn, formatTime, toDateKey, type CalendarEvent } from '../src';

const TZ = 'America/Santiago';
const base = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'e1', familyId: 'f', calendarId: 'c', title: 'Fútbol', startsAt: '', endsAt: '', allDay: false,
  timezone: TZ, rrule: null, exdates: [], memberIds: [], reminderMinutes: [], source: 'manual',
  updatedAt: '2026-01-01T00:00:00Z', ...over,
});

describe('RRULE', () => {
  it('parsea y serializa ida y vuelta', () => {
    const r = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10';
    expect(formatRRule(parseRRule(r))).toBe(r);
    expect(() => parseRRule('FREQ=HOURLY')).toThrow();
    expect(() => parseRRule('FREQ=DAILY;COUNT=2;UNTIL=20270101')).toThrow();
  });
  it('describe en español', () => {
    expect(describeRRule('FREQ=WEEKLY;BYDAY=TU,TH')).toBe('Cada semana: martes y jueves');
    expect(describeRRule('FREQ=MONTHLY;BYDAY=-1FR')).toBe('Cada mes: último viernes');
    expect(describeRRule(null)).toBe('No se repite');
  });

  it('mantiene 18:00 local a través del cambio de horario de abril', () => {
    const ev = base({ startsAt: '2026-03-30T21:00:00Z', endsAt: '2026-03-30T22:30:00Z', rrule: 'FREQ=WEEKLY' });
    const occ = expandEvent(ev, new Date('2026-03-29T00:00:00Z'), new Date('2026-04-14T00:00:00Z'));
    expect(occ.map((o) => o.start)).toEqual(['2026-03-30T21:00:00.000Z', '2026-04-06T22:00:00.000Z', '2026-04-13T22:00:00.000Z']);
    expect(occ.every((o) => formatTime(o.start, TZ) === '18:00' && formatTime(o.end, TZ) === '19:30')).toBe(true);
  });

  it('semanal con varios días, COUNT y excepciones', () => {
    const ev = base({
      startsAt: '2026-12-01T12:00:00Z', endsAt: '2026-12-01T13:00:00Z', // martes 09:00
      rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;COUNT=4', exdates: ['2026-12-03T12:00:00.000Z'],
    });
    const occ = expandEvent(ev, new Date('2026-11-01T00:00:00Z'), new Date('2027-01-31T00:00:00Z'));
    expect(occ.map((o) => toDateKey(o.start, TZ))).toEqual(['2026-12-01', '2026-12-08', '2026-12-10']);
  });

  it('mensual: último viernes y día 31 omitido en meses cortos', () => {
    const lastFri = base({ startsAt: '2026-01-30T23:00:00Z', endsAt: '2026-01-31T00:00:00Z', rrule: 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=3' });
    expect(expandEvent(lastFri, new Date('2026-01-01'), new Date('2026-12-31')).map((o) => toDateKey(o.start, TZ)))
      .toEqual(['2026-01-30', '2026-02-27', '2026-03-27']);
    const d31 = base({ startsAt: '2027-01-31T13:00:00Z', endsAt: '2027-01-31T14:00:00Z', rrule: 'FREQ=MONTHLY;COUNT=3' });
    expect(expandEvent(d31, new Date('2027-01-01'), new Date('2027-12-31')).map((o) => toDateKey(o.start, TZ)))
      .toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
  });

  it('anual (cumpleaños) de todo el día y UNTIL', () => {
    const bday = base({ allDay: true, startsAt: '2026-05-10T04:00:00Z', endsAt: '2026-05-11T04:00:00Z', rrule: 'FREQ=YEARLY;UNTIL=20281231' });
    const occ = expandEvent(bday, new Date('2026-01-01'), new Date('2035-01-01'));
    expect(occ.map((o) => toDateKey(o.start, TZ))).toEqual(['2026-05-10', '2027-05-10', '2028-05-10']);
    expect(occ.every((o) => o.allDay)).toBe(true);
  });

  it('eventos eliminados no se expanden y los no recurrentes respetan el rango', () => {
    expect(expandEvent(base({ startsAt: '2026-12-01T12:00:00Z', endsAt: '2026-12-01T13:00:00Z', deletedAt: '2026-12-02T00:00:00Z' }),
      new Date('2026-11-01'), new Date('2027-01-01'))).toHaveLength(0);
    expect(expandEvent(base({ startsAt: '2026-12-01T12:00:00Z', endsAt: '2026-12-01T13:00:00Z' }),
      new Date('2026-12-02'), new Date('2027-01-01'))).toHaveLength(0);
  });

  it('tareas recurrentes', () => {
    expect(ruleOccursOn('FREQ=WEEKLY;BYDAY=SA', '2026-12-01', '2026-12-19')).toBe(true);
    expect(ruleOccursOn('FREQ=WEEKLY;BYDAY=SA', '2026-12-01', '2026-12-20')).toBe(false);
    expect(ruleOccursOn('FREQ=DAILY;INTERVAL=2', '2026-12-01', '2026-12-03')).toBe(true);
    expect(ruleOccursOn('FREQ=DAILY;INTERVAL=2', '2026-12-01', '2026-12-04')).toBe(false);
  });
});
