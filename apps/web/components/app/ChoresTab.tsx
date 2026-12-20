'use client';
import { useState } from 'react';
import { addDays, capitalize, choresForDay, describeRRule, formatLongDate, isChoreDone, startOfWeek, toDateKey, type Chore } from '@familyhub/core';
import { DateField } from '../shared/fields';
import { Avatar } from '../shared/ui';
import { useApp } from './AppRoot';

const ICONS = ['🧹', '🛏️', '🗑️', '🪴', '🍽️', '🧺', '🐶', '🚗', '📚', '🧽', '✅'];
const REPEATS = [
  { v: '', l: 'Una vez' }, { v: 'FREQ=DAILY', l: 'Todos los días' }, { v: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', l: 'Días hábiles' },
  { v: 'FREQ=WEEKLY;BYDAY=SA,SU', l: 'Fines de semana' }, { v: 'WEEKLY', l: 'Cada semana (este día)' },
];

export default function ChoresTab() {
  const { snapshot, provider, actions, run, canWrite } = useApp();
  const tz = snapshot.family.timezone;
  const today = toDateKey(new Date(), tz);
  const [day, setDay] = useState(today);
  const [editing, setEditing] = useState<Partial<Chore> | null>(null);
  const chores = choresForDay(snapshot.chores, day);
  const ws = startOfWeek(today);
  const points = (id: string) => snapshot.choreCompletions
    .filter((c) => c.completedByMemberId === id && c.occurrenceDate >= ws && c.occurrenceDate <= addDays(ws, 6))
    .reduce((s, c) => s + (snapshot.chores.find((x) => x.id === c.choreId)?.points ?? 0), 0);

  return (
    <>
      <section className="panel">
        <div className="row">
          <button className="btn small" onClick={() => setDay(addDays(day, -1))} aria-label="Día anterior">◀</button>
          <h2 className="grow" style={{ justifyContent: 'center' }}>{day === today ? 'Hoy' : capitalize(formatLongDate(day))}</h2>
          <button className="btn small" onClick={() => setDay(addDays(day, 1))} aria-label="Día siguiente">▶</button>
        </div>
        {snapshot.members.map((m) => {
          const mine = chores.filter((c) => c.assigneeMemberId === m.id);
          if (!mine.length) return null;
          return (
            <div key={m.id} className="stack">
              <div className="row"><Avatar member={m} /><b>{m.displayName}</b><span className="muted" style={{ marginLeft: 'auto' }}>⭐ {points(m.id)} esta semana</span></div>
              <ul className="list">
                {mine.map((c) => {
                  const done = isChoreDone(snapshot.choreCompletions, c.id, day);
                  return (
                    <li key={c.id} className={done ? 'done' : ''}>
                      <input type="checkbox" checked={done} style={{ width: '1.3rem', height: '1.3rem' }} aria-label={`Completar ${c.title}`}
                        onChange={() => void run(() => provider.setChoreDone(c.id, day, !done, m.id))} />
                      <span aria-hidden>{c.icon}</span>
                      <div className="grow"><div className="title">{c.title}</div><div className="sub">{c.rrule ? describeRRule(c.rrule) : 'Una vez'} · {c.points} pt</div></div>
                      {canWrite && <button className="btn ghost small" onClick={() => setEditing(c)}>Editar</button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {!chores.length && <p className="muted">No hay tareas para este día.</p>}
      </section>
      {canWrite && <button className="fab" aria-label="Nueva tarea" onClick={() => setEditing({ dueDate: day, startDate: day, points: 1, icon: '🧹', assigneeMemberId: snapshot.members[0]?.id })}>＋</button>}
      {editing && (
        <div className="sheet-backdrop" onClick={() => setEditing(null)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            if (!editing.title?.trim()) return;
            let rrule = editing.rrule ?? null;
            if (rrule === 'WEEKLY') rrule = `FREQ=WEEKLY;BYDAY=${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(`${editing.startDate ?? day}T12:00:00Z`).getUTCDay()]}`;
            const ok = await run(() => actions.saveChore({
              id: editing.id, title: editing.title!.trim(), icon: editing.icon ?? '🧹', assigneeMemberId: editing.assigneeMemberId ?? null,
              rrule: rrule || null, dueDate: rrule ? null : editing.dueDate ?? day, startDate: editing.startDate ?? day, points: editing.points ?? 1,
            }), 'Tarea guardada');
            if (ok) setEditing(null);
          }}>
            <h2>{editing.id ? 'Editar tarea' : 'Nueva tarea'}</h2>
            <label className="field">Tarea<input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} maxLength={120} autoFocus /></label>
            <div className="field">Ícono<div className="row">{ICONS.map((i) => <button type="button" key={i} className="btn small" aria-pressed={editing.icon === i} style={editing.icon === i ? { outline: '2px solid var(--accent)' } : undefined} onClick={() => setEditing({ ...editing, icon: i })}>{i}</button>)}</div></div>
            <label className="field">Responsable
              <select className="input" value={editing.assigneeMemberId ?? ''} onChange={(e) => setEditing({ ...editing, assigneeMemberId: e.target.value || null })}>
                {snapshot.members.map((m) => <option key={m.id} value={m.id}>{m.avatar} {m.displayName}</option>)}
              </select>
            </label>
            <div className="grid-2">
              <label className="field">Repetición
                <select className="input" value={REPEATS.some((r) => r.v === (editing.rrule ?? '')) ? editing.rrule ?? '' : editing.rrule ?? ''} onChange={(e) => setEditing({ ...editing, rrule: e.target.value || null })}>
                  {REPEATS.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}
                  {editing.rrule && !REPEATS.some((r) => r.v === editing.rrule) && <option value={editing.rrule}>{describeRRule(editing.rrule)}</option>}
                </select>
              </label>
              <label className="field">Puntos<input className="input" type="number" min={0} max={100} value={editing.points ?? 1} onChange={(e) => setEditing({ ...editing, points: Number(e.target.value) })} /></label>
            </div>
            <DateField label={editing.rrule ? 'Desde' : 'Fecha'} value={(editing.rrule ? editing.startDate : editing.dueDate) ?? day} onChange={(k) => setEditing(editing.rrule ? { ...editing, startDate: k } : { ...editing, dueDate: k, startDate: k })} />
            <div className="row">
              {editing.id && <button type="button" className="btn danger" onClick={async () => { if (await run(() => provider.remove('chores', editing.id!), 'Tarea eliminada')) setEditing(null); }}>Eliminar</button>}
              <span className="grow" />
              <button type="button" className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
              <button className="btn primary">Guardar</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
