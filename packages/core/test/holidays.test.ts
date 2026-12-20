import { describe, expect, it } from 'vitest';
import { chileHolidays, easterSunday } from '../src';

const dates = (y: number) => chileHolidays(y).map((h) => h.date);

describe('feriados de Chile', () => {
  it('Pascua', () => {
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });
  it('2026 completo (leyes permanentes)', () => {
    expect(dates(2026)).toEqual([
      '2026-01-01', '2026-04-03', '2026-04-04', '2026-05-01', '2026-05-21', '2026-06-21',
      '2026-06-29', '2026-07-16', '2026-08-15', '2026-09-18', '2026-09-19', '2026-10-12',
      '2026-10-31', '2026-11-01', '2026-12-08', '2026-12-25',
    ]);
  });
  it('traslados de la Ley 19.668 (2023: jueves → lunes)', () => {
    expect(dates(2023)).toContain('2023-06-26');
    expect(dates(2023)).toContain('2023-10-09');
    expect(dates(2023)).not.toContain('2023-06-29');
  });
  it('Iglesias Evangélicas: martes → viernes anterior (2023)', () => {
    expect(dates(2023)).toContain('2023-10-27');
  });
  it('Pueblos Indígenas = solsticio de invierno en hora de Chile', () => {
    expect(dates(2023)).toContain('2023-06-21');
    expect(dates(2024)).toContain('2024-06-20');
    expect(dates(2025)).toContain('2025-06-20');
  });
  it('feriados adicionales de Fiestas Patrias', () => {
    expect(dates(2018)).toContain('2018-09-17');
    expect(dates(2024)).toContain('2024-09-20');
  });
  it('irrenunciables', () => {
    expect(chileHolidays(2026).filter((h) => h.irrenunciable).map((h) => h.date))
      .toEqual(['2026-01-01', '2026-05-01', '2026-09-18', '2026-09-19', '2026-12-25']);
  });
});
