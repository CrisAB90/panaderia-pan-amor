'use client';
import { useEffect, useMemo, useState } from 'react';
import { chileHolidays, holidayMap, type Holiday } from '@familyhub/core';

/** Hora actual que se actualiza cada `ms`. */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Feriados nacionales (Chile) del año anterior, actual y siguiente. */
export function useHolidays(year: number, country = 'CL'): Map<string, Holiday[]> {
  return useMemo(() => (country === 'CL' ? holidayMap([year - 1, year, year + 1]) : new Map()), [year, country]);
}

export { chileHolidays };
