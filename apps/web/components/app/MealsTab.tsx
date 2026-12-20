'use client';
import { useState } from 'react';
import { addDays, formatDateKey, MEAL_SLOTS, startOfWeek, toDateKey, WEEKDAYS_SHORT_ES, weekday } from '@familyhub/core';
import { useApp } from './AppRoot';

export default function MealsTab() {
  const { snapshot, actions, run, canWrite } = useApp();
  const today = toDateKey(new Date(), snapshot.family.timezone);
  const [start, setStart] = useState(startOfWeek(today));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <section className="panel">
      <div className="row">
        <button className="btn small" onClick={() => setStart(addDays(start, -7))} aria-label="Semana anterior">◀</button>
        <h2 className="grow" style={{ justifyContent: 'center' }}>Semana del {formatDateKey(start)}</h2>
        <button className="btn small" onClick={() => setStart(addDays(start, 7))} aria-label="Semana siguiente">▶</button>
      </div>
      <div className="meal-grid">
        <span />
        {MEAL_SLOTS.map((s) => <span key={s.id} className="h">{s.label}</span>)}
        {days.map((d) => (
          <Row key={d} day={d} label={`${WEEKDAYS_SHORT_ES[weekday(d)]} ${d.slice(8)}`} isToday={d === today}
            values={MEAL_SLOTS.map((s) => snapshot.meals.find((m) => m.date === d && m.slot === s.id)?.title ?? '')}
            disabled={!canWrite}
            onSave={(i, v) => void run(() => actions.setMeal(d, MEAL_SLOTS[i]!.id, v))} />
        ))}
      </div>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Toca una celda para escribir. Para sugerencias de menú usa el Asistente.</p>
    </section>
  );
}

function Row({ day, label, values, onSave, disabled, isToday }: { day: string; label: string; values: string[]; onSave: (i: number, v: string) => void; disabled: boolean; isToday: boolean }) {
  return (
    <>
      <span className="day" style={isToday ? { color: 'var(--accent)' } : undefined}>{label}</span>
      {values.map((v, i) => (
        <input key={`${day}-${i}-${v}`} defaultValue={v} disabled={disabled} maxLength={120} aria-label={`${label} ${MEAL_SLOTS[i]!.label}`}
          onBlur={(e) => { if (e.target.value.trim() !== v) onSave(i, e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      ))}
    </>
  );
}
