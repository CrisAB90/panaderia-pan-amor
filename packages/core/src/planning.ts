/**
 * Lógica de planificación determinista (sin IA): conflictos de horario, resumen semanal,
 * tareas del día. Útil por sí sola y como "verdad" contra la que validar respuestas de IA.
 */
import type { Chore, ChoreCompletion, DateKey, MealPlan, Member, Occurrence } from './types';
import { ruleOccursOn } from './recurrence';
import { addDays, formatLongDate, formatTime, toDateKey } from './time';

export interface Conflict {
  a: Occurrence;
  b: Occurrence;
  memberIds: string[];
}

/** Dos ocurrencias con horario (no "todo el día") que se solapan y comparten integrantes. */
export function detectConflicts(occurrences: Occurrence[]): Conflict[] {
  const timed = occurrences
    .filter((o) => !o.allDay && o.event.memberIds.length > 0)
    .sort((x, y) => x.start.localeCompare(y.start));
  const out: Conflict[] = [];
  for (let i = 0; i < timed.length; i++) {
    const a = timed[i]!;
    for (let j = i + 1; j < timed.length; j++) {
      const b = timed[j]!;
      if (b.start >= a.end) break;
      const shared = a.event.memberIds.filter((m) => b.event.memberIds.includes(m));
      if (shared.length) out.push({ a, b, memberIds: shared });
    }
  }
  return out;
}

export function choresForDay(chores: Chore[], key: DateKey): Chore[] {
  return chores.filter((c) => {
    if (c.deletedAt) return false;
    if (c.rrule) return ruleOccursOn(c.rrule, c.startDate, key);
    return c.dueDate === key;
  });
}

export function isChoreDone(completions: ChoreCompletion[], choreId: string, key: DateKey): boolean {
  return completions.some((c) => c.choreId === choreId && c.occurrenceDate === key && !c.deletedAt);
}

export interface WeekSummaryInput {
  startKey: DateKey;
  tz: string;
  occurrences: Occurrence[];
  chores: Chore[];
  completions: ChoreCompletion[];
  meals: MealPlan[];
  members: Member[];
}

/** Resumen en español de la semana, generado sin IA. */
export function summarizeWeek(input: WeekSummaryInput): string {
  const { startKey, tz, occurrences, members } = input;
  const name = (id: string) => members.find((m) => m.id === id)?.displayName ?? '—';
  const lines: string[] = [];
  const endKey = addDays(startKey, 6);
  lines.push(`Semana del ${formatLongDate(startKey)} al ${formatLongDate(endKey)}.`);
  lines.push(`${occurrences.length} ${occurrences.length === 1 ? 'actividad' : 'actividades'} en el calendario.`);

  const byDay = new Map<DateKey, Occurrence[]>();
  for (const o of occurrences) {
    const k = toDateKey(o.start, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), o]);
  }
  const busiest = [...byDay.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (busiest && busiest[1].length > 1) {
    lines.push(`El día más ocupado es el ${formatLongDate(busiest[0])} (${busiest[1].length} actividades).`);
  }
  const perMember = new Map<string, number>();
  for (const o of occurrences) for (const m of o.event.memberIds) perMember.set(m, (perMember.get(m) ?? 0) + 1);
  if (perMember.size) {
    lines.push('Por integrante: ' + [...perMember.entries()].map(([id, n]) => `${name(id)} ${n}`).join(', ') + '.');
  }
  const conflicts = detectConflicts(occurrences);
  for (const c of conflicts) {
    lines.push(`⚠ Conflicto: "${c.a.event.title}" y "${c.b.event.title}" se cruzan el ${formatLongDate(toDateKey(c.b.start, tz))} a las ${formatTime(c.b.start, tz)} (${c.memberIds.map(name).join(', ')}).`);
  }
  let pending = 0;
  for (let i = 0; i < 7; i++) {
    const k = addDays(startKey, i);
    for (const ch of choresForDay(input.chores, k)) if (!isChoreDone(input.completions, ch.id, k)) pending++;
  }
  lines.push(`${pending} ${pending === 1 ? 'tarea pendiente' : 'tareas pendientes'}.`);
  const plannedMeals = input.meals.filter((m) => !m.deletedAt && m.date >= startKey && m.date <= endKey).length;
  lines.push(plannedMeals ? `${plannedMeals} comidas planificadas.` : 'Aún no hay comidas planificadas para esta semana.');
  return lines.join('\n');
}
