// Genera supabase/seed/holidays_cl.sql a partir de las reglas de packages/core.
import { chileHolidays } from '../src/holidays-cl';

const years = Array.from({ length: 6 }, (_, i) => 2025 + i);
const esc = (s: string) => s.replace(/'/g, "''");
const rows = years.flatMap(chileHolidays).map((h) =>
  `  ('CL', '${h.date}', '${esc(h.name)}', '${h.kind}', ${h.irrenunciable}, 'computed:packages/core')`);
console.log(`-- Generado por "npm run gen:holidays". No editar a mano.
-- Feriados calculados por ley permanente (${years[0]}-${years[years.length - 1]}).
-- Los feriados extraordinarios (elecciones, leyes puntuales) deben agregarse con kind = 'ad_hoc'
-- desde una fuente oficial.
insert into public.holidays (country, date, name, kind, irrenunciable, source) values
${rows.join(',\n')}
on conflict (country, date, name) do nothing;`);
