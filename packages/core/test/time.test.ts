import { describe, expect, it } from 'vitest';
import { addDays, formatDate, formatMoney, formatTime, parseDisplayDate, startOfWeek, toDateKey, weekday, zonedToUtc } from '../src';

const TZ = 'America/Santiago';

describe('zona horaria America/Santiago', () => {
  it('convierte hora local de verano (UTC-3) e invierno (UTC-4)', () => {
    expect(zonedToUtc(2026, 1, 15, 18, 0, TZ).toISOString()).toBe('2026-01-15T21:00:00.000Z');
    expect(zonedToUtc(2026, 7, 15, 18, 0, TZ).toISOString()).toBe('2026-07-15T22:00:00.000Z');
  });
  it('hora inexistente al iniciar horario de verano avanza (06/09/2026 00:00 → 01:00)', () => {
    const d = zonedToUtc(2026, 9, 6, 0, 0, TZ);
    expect(formatTime(d, TZ)).toBe('01:00');
    expect(toDateKey(d, TZ)).toBe('2026-09-06');
  });
  it('formatea DD/MM/AAAA y 24 horas', () => {
    const d = new Date('2026-12-24T23:30:00Z');
    expect(formatDate(d, TZ)).toBe('24/12/2026');
    expect(formatTime(d, TZ)).toBe('20:30');
  });
  it('aritmética de días y semana que comienza el lunes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-12-20')).toBe(0);
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14');
  });
  it('moneda CLP sin decimales', () => {
    expect(formatMoney(12990).replace(/\s/g, '')).toBe('$12.990');
  });
  it('parsea fechas DD/MM/AAAA', () => {
    expect(parseDisplayDate('05/03/2027')).toBe('2027-03-05');
    expect(parseDisplayDate('31/02/2027')).toBeNull();
  });
});
