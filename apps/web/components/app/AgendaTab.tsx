'use client';
import { useMemo, useState } from 'react';
import {
  addDays, capitalize, daysInMonth, describeRRule, detectConflicts, expandEvents, formatDateKey, formatLongDate, formatRRule, formatTime,
  MONTHS_ES, parseDateKey, parseRRule, startOfDayUtc, startOfWeek, toDateKey, toLocalParts, type CalendarEvent, type Occurrence, type RRule,
} from '@familyhub/core';
import { defaultTimes, eventTimes, validateEventInput, type EventInput } from '@/lib/data/actions';
import { DateField, TimeField } from '../shared/fields';
import { useHolidays } from '../shared/hooks';
import { Avatar, Avatars } from '../shared/ui';
import { useApp } from './AppRoot';

type Mode = 'day' | 'week' | 'month';

export default function AgendaTab() {
  const { snapshot, canWrite } = useApp();
  const tz = snapshot.family.timezone;
  const today = toDateKey(new Date(), tz);
  const [mode, setMode] = useState<Mode>('week');
  const [selected, setSelected] = useState(today);
  const [editing, setEditing] = useState<{ occ?: Occurrence; date: string } | null>(null);
  const holidays = useHolidays(parseDateKey(selected).year, snapshot.family.country);
  const sel = parseDateKey(selected);

  const range = mode === 'day' ? { from: selected, days: 1 }
    : mode === 'week' ? { from: startOfWeek(selected), days: 7 }
    : { from: startOfWeek(`${sel.year}-${String(sel.month).padStart(2, '0')}-01`), days: 42 };
  const occ = useMemo(() => expandEvents(snapshot.events, startOfDayUtc(range.from, tz), startOfDayUtc(addDays(range.from, range.days), tz)),
    [snapshot.events, range.from, range.days, tz]);
  const byDay = (k: string) => occ.filter((o) => toDateKey(o.start, tz) === k || (o.allDay && toDateKey(o.start, tz) < k && toDateKey(new Date(Date.parse(o.end) - 1), tz) >= k));
  const conflicts = useMemo(() => detectConflicts(occ), [occ]);

  const move = (dir: number) => {
    if (mode === 'day') setSelected(addDays(selected, dir));
    else if (mode === 'week') setSelected(addDays(selected, 7 * dir));
    else {
      const m = sel.month - 1 + dir; const y = sel.year + Math.floor(m / 12); const mm = ((m % 12) + 12) % 12 + 1;
      setSelected(`${y}-${String(mm).padStart(2, '0')}-${String(Math.min(sel.day, daysInMonth(y, mm))).padStart(2, '0')}`);
    }
  };
  const listDays = mode === 'month' ? [selected] : Array.from({ length: range.days }, (_, i) => addDays(range.from, i));

  return (
    <>
      <section className="panel">
        <div className="row">
          <div className="seg" role="group" aria-label="Vista">
            {(['day', 'week', 'month'] as const).map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'day' ? 'Día' : m === 'week' ? 'Semana' : 'Mes'}</button>
            ))}
          </div>
          <span className="grow" />
          <button className="btn small" onClick={() => move(-1)} aria-label="Anterior">◀</button>
          <button className="btn small" onClick={() => setSelected(today)}>Hoy</button>
          <button className="btn small" onClick={() => move(1)} aria-label="Siguiente">▶</button>
        </div>
        <h2>
          {mode === 'month' ? capitalize(`${MONTHS_ES[sel.month - 1]} ${sel.year}`) : mode === 'week' ? `Semana del ${formatDateKey(range.from)}` : capitalize(formatLongDate(selected))}
        </h2>
        {mode === 'month' && (
          <div className="mini-month">
            {['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map((d) => <span key={d} className="dow">{d}</span>)}
            {Array.from({ length: 42 }, (_, i) => addDays(range.from, i)).map((k) => {
              const p = parseDateKey(k);
              const dayOcc = byDay(k);
              return (
                <button key={k} onClick={() => setSelected(k)}
                  className={[p.month !== sel.month && 'other', k === selected && 'sel', k === today && 'today', holidays.get(k) && 'hol'].filter(Boolean).join(' ')}>
                  {p.day}
                  <span className="dots">{dayOcc.slice(0, 3).map((o) => <i key={o.key} style={{ background: colorOf(snapshot, o) }} />)}</span>
                </button>
              );
            })}
          </div>
        )}
        {conflicts.length > 0 && (
          <div className="alert warn" data-testid="conflicts">
            ⚠ {conflicts.length === 1 ? 'Hay un conflicto de horario' : `Hay ${conflicts.length} conflictos de horario`}: {conflicts.slice(0, 3).map((c) => `“${c.a.event.title}” y “${c.b.event.title}”`).join('; ')}.
          </div>
        )}
        {listDays.map((k) => {
          const items = byDay(k);
          if (mode === 'week' && !items.length && !holidays.get(k)) return null;
          return (
            <div className="daygroup" key={k}>
              <h3>{capitalize(formatLongDate(k))} {holidays.get(k)?.map((h) => <span key={h.name} className="hol">· {h.name}</span>)}</h3>
              {!items.length && <p className="muted" style={{ margin: 0 }}>Sin actividades.</p>}
              {items.map((o) => (
                <button key={o.key} className="ev-row" onClick={() => setEditing({ occ: o, date: toDateKey(o.start, tz) })} data-testid="app-event">
                  <span className="bar" style={{ background: colorOf(snapshot, o) }} />
                  <span className="time">{o.allDay ? 'Día' : formatTime(o.start, tz)}</span>
                  <span>
                    <div className="title" style={{ fontWeight: 600 }}>{o.event.title}{o.isRecurring && <span className="muted" title={describeRRule(o.event.rrule)}> ↻</span>}</div>
                    <div className="muted" style={{ fontSize: '0.85rem' }}>
                      {o.allDay ? 'Todo el día' : `${formatTime(o.start, tz)}–${formatTime(o.end, tz)}`}
                      {o.event.location ? ` · ${o.event.location}` : ''}
                      {snapshot.calendars.find((c) => c.id === o.event.calendarId)?.visibility === 'private' ? ' · 🔒 privado' : ''}
                    </div>
                  </span>
                  <Avatars ids={o.event.memberIds} members={snapshot.members} />
                </button>
              ))}
            </div>
          );
        })}
        {mode === 'week' && listDays.every((k) => !byDay(k).length) && <p className="muted">Sin actividades esta semana.</p>}
      </section>
      {canWrite && <button className="fab" aria-label="Nuevo evento" data-testid="new-event" onClick={() => setEditing({ date: selected })}>＋</button>}
      {editing && <EventEditor occ={editing.occ} date={editing.date} onClose={() => setEditing(null)} />}
    </>
  );
}

function colorOf(snapshot: ReturnType<typeof useApp>['snapshot'], o: Occurrence) {
  return snapshot.members.find((m) => m.id === o.event.memberIds[0])?.color
    ?? snapshot.calendars.find((c) => c.id === o.event.calendarId)?.color ?? 'var(--accent)';
}

const WD = [{ v: 1, l: 'L' }, { v: 2, l: 'M' }, { v: 3, l: 'X' }, { v: 4, l: 'J' }, { v: 5, l: 'V' }, { v: 6, l: 'S' }, { v: 0, l: 'D' }];

function inputFromEvent(ev: CalendarEvent, occ: Occurrence, tz: string): EventInput {
  const s = toLocalParts(occ.start, tz), e = toLocalParts(occ.end, tz);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const endKey = ev.allDay ? toDateKey(new Date(Date.parse(occ.end) - 1), tz) : toDateKey(occ.end, tz);
  return {
    title: ev.title, calendarId: ev.calendarId, date: toDateKey(occ.start, tz), endDate: endKey, allDay: ev.allDay,
    startTime: `${p2(s.hour)}:${p2(s.minute)}`, endTime: `${p2(e.hour)}:${p2(e.minute)}`, rrule: ev.rrule ?? null,
    memberIds: ev.memberIds, location: ev.location ?? '', description: ev.description ?? '',
  };
}

export function EventEditor({ occ, date, onClose }: { occ?: Occurrence; date: string; onClose: () => void }) {
  const { snapshot, actions, run, canWrite, me } = useApp();
  const tz = snapshot.family.timezone;
  const ev = occ ? snapshot.events.find((e) => e.id === occ.eventId) : undefined;
  const writableCalendars = snapshot.calendars.filter((c) => c.visibility === 'family' || c.ownerMemberId === me?.id);
  const [form, setForm] = useState<EventInput>(() => {
    if (ev && occ) return inputFromEvent(ev, occ, tz);
    const t = defaultTimes(new Date(), tz);
    return { title: '', calendarId: writableCalendars[0]?.id ?? '', date, endDate: date, allDay: false, startTime: t.start, endTime: t.end, rrule: null, memberIds: me ? [me.id] : [], location: '', description: '' };
  });
  const initialRule: RRule | null = form.rrule ? (() => { try { return parseRRule(form.rrule!); } catch { return null; } })() : null;
  const [rule, setRule] = useState<RRule | null>(initialRule);
  const [endMode, setEndMode] = useState<'never' | 'count' | 'until'>(initialRule?.count ? 'count' : initialRule?.until ? 'until' : 'never');
  const [scopeFor, setScopeFor] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const readOnly = !canWrite;

  const finalInput = (): EventInput => ({ ...form, rrule: rule ? formatRRule(rule) : null });

  // Conflictos con el horario propuesto (primera ocurrencia)
  const conflicts = useMemo(() => {
    if (form.allDay || !form.memberIds.length || validateEventInput(form)) return [];
    const { startsAt, endsAt } = eventTimes(form, tz);
    const temp: CalendarEvent = { id: '__nuevo', familyId: '', calendarId: form.calendarId, title: form.title || 'Este evento', startsAt, endsAt, allDay: false, timezone: tz, exdates: [], memberIds: form.memberIds, reminderMinutes: [], source: 'manual', updatedAt: '' };
    const others = snapshot.events.filter((e) => e.id !== ev?.id);
    const day = startOfDayUtc(form.date, tz);
    const all = expandEvents([...others, temp], day, startOfDayUtc(addDays(form.date, 1), tz));
    return detectConflicts(all).filter((c) => c.a.eventId === '__nuevo' || c.b.eventId === '__nuevo')
      .map((c) => (c.a.eventId === '__nuevo' ? c.b : c.a).event.title);
  }, [form, tz, snapshot.events, ev?.id]);

  const save = async (scope?: 'one' | 'all') => {
    const input = finalInput();
    const v = validateEventInput(input);
    if (v) { setError(v); return; }
    if (ev?.rrule && occ && !scope) { setScopeFor('save'); return; }
    const ok = await run(async () => {
      if (!ev) await actions.createEvent(input);
      else if (scope === 'one' && occ) await actions.updateOccurrence(occ, input);
      else await actions.updateEvent(ev.id, input);
    }, ev ? 'Evento actualizado' : 'Evento creado');
    if (ok) onClose();
  };
  const del = async (scope?: 'one' | 'all') => {
    if (!ev || !occ) return;
    if (ev.rrule && !scope) { setScopeFor('delete'); return; }
    if (!ev.rrule && !confirm(`¿Eliminar “${ev.title}”?`)) return;
    const ok = await run(() => (scope === 'one' ? actions.deleteOccurrence(occ) : actions.deleteEvent(ev.id)), 'Evento eliminado');
    if (ok) onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void save(); }} data-testid="event-editor">
        <div className="row"><h2 className="grow">{readOnly ? 'Evento' : ev ? 'Editar evento' : 'Nuevo evento'}</h2><button type="button" className="btn ghost small" onClick={onClose}>Cerrar</button></div>
        <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <label className="field">Título<input className="input" name="title" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={200} autoFocus={!ev} placeholder="Ej.: Dentista de Sofía" /></label>
          <label className="check"><input type="checkbox" checked={form.allDay} onChange={(e) => set('allDay', e.target.checked)} /> Todo el día</label>
          <div className="grid-2">
            <DateField label="Fecha" name="date" testId="event-date" value={form.date} onChange={(k) => { set('date', k); if (!form.endDate || form.endDate < k) set('endDate', k); }} />
            {form.allDay
              ? <DateField label="Hasta" value={form.endDate ?? form.date} min={form.date} onChange={(k) => set('endDate', k)} />
              : <span />}
          </div>
          {!form.allDay && (
            <div className="grid-2">
              <TimeField label="Inicio" testId="event-start" value={form.startTime} onChange={(v) => set('startTime', v)} />
              <TimeField label="Término" testId="event-end" value={form.endTime} onChange={(v) => set('endTime', v)} />
            </div>
          )}
          <p className="muted" style={{ margin: '-0.4rem 0 0', fontSize: '0.82rem' }}>{formatDateKey(form.date)}{!form.allDay ? ` · ${form.startTime}–${form.endTime}` : ''} · {tz}</p>
          <label className="field">Calendario
            <select className="input" value={form.calendarId} onChange={(e) => set('calendarId', e.target.value)}>
              {writableCalendars.map((c) => <option key={c.id} value={c.id}>{c.visibility === 'private' ? '🔒 ' : ''}{c.name}</option>)}
            </select>
          </label>
          <div className="field">Integrantes
            <div className="row">
              {snapshot.members.map((m) => (
                <button type="button" key={m.id} className="member-chip" style={{ ['--c' as string]: m.color }} aria-pressed={form.memberIds.includes(m.id)}
                  onClick={() => set('memberIds', form.memberIds.includes(m.id) ? form.memberIds.filter((x) => x !== m.id) : [...form.memberIds, m.id])}>
                  <Avatar member={m} /> {m.displayName}
                </button>
              ))}
            </div>
          </div>
          {conflicts.length > 0 && <div className="alert warn" data-testid="editor-conflict">⚠ Conflicto de horario con: {conflicts.join(', ')}.</div>}
          <div className="field">Repetición
            <select className="input" value={rule?.freq ?? 'NONE'} onChange={(e) => {
              const f = e.target.value;
              setRule(f === 'NONE' ? null : { freq: f as RRule['freq'], interval: 1, ...(f === 'WEEKLY' ? { byDay: [{ weekday: new Date(Date.UTC(parseDateKey(form.date).year, parseDateKey(form.date).month - 1, parseDateKey(form.date).day)).getUTCDay() }] } : {}) });
            }} data-testid="repeat">
              <option value="NONE">No se repite</option><option value="DAILY">Diariamente</option><option value="WEEKLY">Semanalmente</option>
              <option value="MONTHLY">Mensualmente</option><option value="YEARLY">Anualmente</option>
            </select>
          </div>
          {rule && (
            <div className="stack" style={{ background: 'var(--surface-2)', padding: '0.7rem', borderRadius: '0.7rem' }}>
              <div className="row">
                <span>Cada</span>
                <input className="input" type="number" min={1} max={99} value={rule.interval} style={{ width: '4.5rem' }} onChange={(e) => setRule({ ...rule, interval: Math.max(1, Number(e.target.value) || 1) })} />
                <span>{({ DAILY: 'día(s)', WEEKLY: 'semana(s)', MONTHLY: 'mes(es)', YEARLY: 'año(s)' })[rule.freq]}</span>
              </div>
              {rule.freq === 'WEEKLY' && (
                <div className="row" role="group" aria-label="Días">
                  {WD.map((d) => {
                    const on = rule.byDay?.some((b) => b.weekday === d.v) ?? false;
                    return <button type="button" key={d.v} className="btn small" aria-pressed={on} style={on ? { background: 'var(--accent)', color: '#fff' } : undefined}
                      onClick={() => { const days = on ? (rule.byDay ?? []).filter((b) => b.weekday !== d.v) : [...(rule.byDay ?? []), { weekday: d.v }]; setRule({ ...rule, byDay: days.length ? days : rule.byDay }); }}>{d.l}</button>;
                  })}
                </div>
              )}
              <div className="row">
                <select className="input" style={{ width: 'auto' }} value={endMode} onChange={(e) => {
                  const m = e.target.value as typeof endMode; setEndMode(m);
                  const { count: _c, until: _u, ...r } = rule;
                  setRule(m === 'count' ? { ...r, count: 10 } : m === 'until' ? { ...r, until: new Date(Date.parse(startOfDayUtc(addDays(form.date, 90), tz).toISOString())) } : r);
                }}>
                  <option value="never">Sin fecha de término</option><option value="count">Después de N veces</option><option value="until">Hasta una fecha</option>
                </select>
                {endMode === 'count' && <input className="input" type="number" min={1} max={500} style={{ width: '5rem' }} value={rule.count ?? 10} onChange={(e) => setRule({ ...rule, count: Math.max(1, Number(e.target.value) || 1) })} />}
                {endMode === 'until' && rule.until && <DateField label="Hasta" value={rule.until.toISOString().slice(0, 10)} min={form.date} onChange={(k) => { const p = parseDateKey(k); setRule({ ...rule, until: new Date(Date.UTC(p.year, p.month - 1, p.day, 23, 59, 59)) }); }} />}
              </div>
              <span className="muted" style={{ fontSize: '0.85rem' }}>{describeRRule(formatRRule(rule))}</span>
            </div>
          )}
          <label className="field">Lugar<input className="input" value={form.location ?? ''} onChange={(e) => set('location', e.target.value)} maxLength={300} /></label>
          <label className="field">Notas<textarea className="input" rows={2} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} maxLength={4000} /></label>
        </fieldset>
        {error && <div className="alert danger">{error}</div>}
        {scopeFor && (
          <div className="alert" role="dialog" aria-label="Alcance del cambio">
            <p style={{ marginTop: 0 }}>Este evento se repite. ¿A qué quieres aplicar {scopeFor === 'save' ? 'los cambios' : 'la eliminación'}?</p>
            <div className="row">
              <button type="button" className="btn" onClick={() => void (scopeFor === 'save' ? save('one') : del('one'))}>Sólo a este evento</button>
              <button type="button" className={`btn ${scopeFor === 'delete' ? 'danger' : 'primary'}`} onClick={() => void (scopeFor === 'save' ? save('all') : del('all'))}>A toda la serie</button>
              <button type="button" className="btn ghost" onClick={() => setScopeFor(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {!readOnly && !scopeFor && (
          <div className="row">
            {ev && <button type="button" className="btn danger" onClick={() => void del()} data-testid="delete-event">Eliminar</button>}
            <span className="grow" />
            <button className="btn primary" data-testid="save-event">Guardar</button>
          </div>
        )}
        {readOnly && <p className="muted">Tu perfil puede ver la agenda pero no modificarla.</p>}
      </form>
    </div>
  );
}
