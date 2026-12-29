'use client';
/**
 * Interfaz de televisor (simulador web y referencia funcional para la app nativa Android TV).
 * Navegable sólo con control remoto: flechas, OK y Atrás.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  addDays, capitalize, choresForDay, daysInMonth, expandEvents, formatDateKey, formatLongDate, formatPairingCode, formatTime,
  isChoreDone, MEAL_SLOTS, MONTHS_ES, parseDateKey, startOfDayUtc, startOfWeek, toDateKey, toLocalParts, weekday, WEEKDAYS_SHORT_ES,
  type FamilySnapshot, type Occurrence,
} from '@familyhub/core';
import { useFamilyData, type DataProvider, type ProviderState } from '@/lib/data';
import { useSpatialNavigation } from '@/lib/spatial-nav';
import { describeWeather, useWeather } from '@/lib/weather';
import { useHolidays, useNow } from '../shared/hooks';
import { Avatar, Avatars, DemoBanner, SyncBadge } from '../shared/ui';
import { useServiceWorker } from '../shared/useServiceWorker';

type View = 'home' | 'calendar' | 'lists' | 'chores' | 'meals' | 'settings';
const NAV: { id: View | 'photos'; label: string; icon: string }[] = [
  { id: 'home', label: 'Inicio', icon: '🏠' }, { id: 'calendar', label: 'Calendario', icon: '📅' },
  { id: 'lists', label: 'Listas', icon: '🛒' }, { id: 'chores', label: 'Tareas', icon: '✅' },
  { id: 'meals', label: 'Comidas', icon: '🍲' }, { id: 'photos', label: 'Fotos', icon: '🖼️' },
  { id: 'settings', label: 'Ajustes', icon: '⚙️' },
];

export default function TvApp() {
  const data = useFamilyData('tv');
  useServiceWorker();
  const { session, provider } = data;
  const [themeOverride, setThemeOverride] = useState<'auto' | 'light' | 'dark' | null>(null);
  const now = useNow(1000);

  useEffect(() => { setThemeOverride((localStorage.getItem('familyhub.tv.theme') as 'auto' | 'light' | 'dark' | null) ?? null); }, []);

  // Sin sesión de dispositivo: pedir automáticamente un código de vinculación (y reintentar si falla).
  const inFlight = useRef(false);
  const offline = data.status.state === 'offline';
  useEffect(() => {
    if (session.kind !== 'signed-out' || offline) return;
    const attempt = () => {
      if (inFlight.current) return;
      inFlight.current = true;
      provider.startPairing('Televisor de la cocina').catch(() => {}).finally(() => { inFlight.current = false; });
    };
    attempt();
    const t = setInterval(attempt, 5000);
    return () => clearInterval(t);
  }, [session.kind, provider, offline]);

  const theme = themeOverride && themeOverride !== 'auto' ? themeOverride
    : (data.snapshot?.dashboard.theme ?? 'auto') !== 'auto' ? data.snapshot!.dashboard.theme
    : (() => { const h = toLocalParts(now, data.snapshot?.family.timezone ?? 'America/Santiago').hour; return h >= 20 || h < 7 ? 'dark' : 'light'; })();

  return (
    <div className={`theme-${theme}`} style={{ background: 'var(--bg)' }}>
      <DemoBanner mode={provider?.mode ?? 'demo-local'} />
      <div className="tv-root" data-testid="tv-root">
        {session.kind === 'loading' && <Centered text="Conectando…" />}
        {session.kind === 'pairing' && <PairingScreen data={data} />}
        {(session.kind === 'signed-out' || session.kind === 'no-family' || session.kind === 'member') && (
          <Centered text={data.status.message ?? 'Preparando código de vinculación…'} />
        )}
        {session.kind === 'device' && data.snapshot && (
          <Shell data={data} snapshot={data.snapshot} now={now}
            themeOverride={themeOverride ?? 'auto'}
            setThemeOverride={(t) => { localStorage.setItem('familyhub.tv.theme', t); setThemeOverride(t); }} />
        )}
      </div>
    </div>
  );
}

function Centered({ text }: { text: string }) {
  return <div style={{ flex: 1, display: 'grid', placeItems: 'center', fontSize: '2.4em', color: 'var(--muted)' }}>{text}</div>;
}

// ------------------------------------------------------------------------------ Vinculación
function PairingScreen({ data }: { data: ProviderState & { provider: DataProvider } }) {
  const s = data.session as Extract<ProviderState['session'], { kind: 'pairing' }>;
  const [qr, setQr] = useState('');
  const now = useNow(1000);
  const url = typeof window !== 'undefined' ? `${window.location.origin}/app?pair=${s.code}` : '';
  useEffect(() => { void QRCode.toDataURL(url, { margin: 1, width: 480, errorCorrectionLevel: 'M' }).then(setQr); }, [url]);
  const remaining = Math.max(0, Math.floor((Date.parse(s.expiresAt) - now.getTime()) / 1000));
  useEffect(() => {
    if (remaining === 0) void data.provider.startPairing(s.deviceName);
  }, [remaining, data.provider, s.deviceName]);
  return (
    <div className="pair" data-testid="pairing-screen">
      <div>
        <h1>Vincula este televisor</h1>
        <ol>
          <li>Abre FamilyHub en tu celular (administrador de la familia).</li>
          <li>Escanea el código QR o entra a <b>Familia → Vincular televisor</b>.</li>
          <li>Ingresa el código:</li>
        </ol>
        <p data-testid="pairing-device-name">{s.deviceName} · Navegador web</p>
        <p>En el teléfono, comprueba este nombre y código antes de confirmar la vinculación.</p>
        <div className="code" data-testid="pairing-code" data-code={s.code}>{formatPairingCode(s.code)}</div>
        <p className="muted" style={{ fontSize: '1.3em' }}>
          El código vence en {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} y sólo puede usarse una vez.
        </p>
      </div>
      <div className="qr">{qr && <img src={qr} alt={`Código QR para vincular: ${s.code}`} />}</div>
    </div>
  );
}

// ------------------------------------------------------------------------------ Shell
interface ShellProps {
  data: ProviderState & { provider: DataProvider };
  snapshot: FamilySnapshot;
  now: Date;
  themeOverride: 'auto' | 'light' | 'dark';
  setThemeOverride: (t: 'auto' | 'light' | 'dark') => void;
}

function Shell({ data, snapshot, now, themeOverride, setThemeOverride }: ShellProps) {
  const [view, setView] = useState<View>('home');
  const [frame, setFrame] = useState(false);
  const [simOffline, setSimOffline] = useState(false);
  const lastInput = useRef(Date.now());
  const tz = snapshot.family.timezone;
  const today = toDateKey(now, tz);
  const holidays = useHolidays(parseDateKey(today).year, snapshot.family.country);
  const idleMin = snapshot.dashboard.photoFrameIdleMinutes;

  const onAnyKey = useCallback(() => { lastInput.current = Date.now(); if (frame) setFrame(false); }, [frame]);
  const onBack = useCallback(() => { setView('home'); }, []);
  useSpatialNavigation({ onBack, onAnyKey, enabled: !frame });
  useEffect(() => {
    if (!frame) return;
    const exit = () => { lastInput.current = Date.now(); setFrame(false); };
    window.addEventListener('keydown', exit);
    window.addEventListener('pointerdown', exit);
    return () => { window.removeEventListener('keydown', exit); window.removeEventListener('pointerdown', exit); };
  }, [frame]);
  useEffect(() => {
    if (!idleMin || frame) return;
    if (Date.now() - lastInput.current > idleMin * 60_000) setFrame(true);
  }, [now, idleMin, frame]);
  useEffect(() => {
    // Foco inicial para que el control remoto funcione desde el primer toque.
    const first = document.querySelector<HTMLElement>('.tv-nav [aria-current="page"]');
    if (!document.activeElement || document.activeElement === document.body) first?.focus();
  }, [view]);

  const todayHolidays = holidays.get(today) ?? [];
  return (
    <>
      <header className="tv-header">
        <div className="tv-clock" data-testid="tv-clock">{formatTime(now, tz)}</div>
        <div className="tv-date">
          <span className="long">{capitalize(formatLongDate(today))}</span>
          <span className="muted" style={{ fontSize: '1.15em' }}>{formatDateKey(today)} · {snapshot.family.name}</span>
          {todayHolidays.map((h) => <span key={h.name} className="holiday">🇨🇱 Feriado: {h.name}{h.irrenunciable ? ' (irrenunciable)' : ''}</span>)}
        </div>
        {snapshot.dashboard.widgets.includes('weather') && <WeatherWidget snapshot={snapshot} />}
        <div className="tv-status"><SyncBadge status={data.status} tz={tz} mode={data.provider.mode} /></div>
      </header>

      <main className="tv-main" style={{ display: 'flex', flexDirection: 'column' }}>
        {view === 'home' && <Home snapshot={snapshot} now={now} today={today} holidays={holidays} provider={data.provider} />}
        {view === 'calendar' && <CalendarView snapshot={snapshot} today={today} holidays={holidays} />}
        {view === 'lists' && <ListsView snapshot={snapshot} provider={data.provider} />}
        {view === 'chores' && <ChoresView snapshot={snapshot} today={today} provider={data.provider} />}
        {view === 'meals' && <MealsView snapshot={snapshot} today={today} />}
        {view === 'settings' && <SettingsView data={data} snapshot={snapshot} themeOverride={themeOverride} setThemeOverride={setThemeOverride} offline={simOffline} setOffline={setSimOffline} />}
      </main>

      <footer className="row" style={{ justifyContent: 'space-between' }}>
        <div className="tv-legend">
          {snapshot.members.map((m) => <span key={m.id}><Avatar member={m} /> {m.displayName}</span>)}
        </div>
        <nav className="tv-nav" aria-label="Secciones">
          {NAV.map((n) => (
            <button key={n.id} data-nav data-testid={`tv-nav-${n.id}`} aria-current={view === n.id ? 'page' : undefined}
              onClick={() => (n.id === 'photos' ? setFrame(true) : setView(n.id))}>
              <span aria-hidden>{n.icon}</span>{n.label}
            </button>
          ))}
        </nav>
      </footer>

      {frame && <PhotoFrame snapshot={snapshot} now={now} />}
    </>
  );
}

function WeatherWidget({ snapshot }: { snapshot: FamilySnapshot }) {
  const w = useWeather(snapshot.family.latitude, snapshot.family.longitude, snapshot.family.timezone);
  if (w.status === 'disabled') return <div className="tv-weather" />;
  if (w.status === 'no-location') return <div className="tv-weather muted" style={{ fontSize: '1.1em' }}>Configura la ciudad para ver el clima</div>;
  if (w.status === 'loading') return <div className="tv-weather muted">Clima…</div>;
  if (w.status === 'error') return <div className="tv-weather muted" style={{ fontSize: '1.1em' }} title={w.message}>Clima no disponible</div>;
  const [label, icon] = describeWeather(w.data.code);
  return (
    <div className="tv-weather" data-testid="tv-weather">
      <span className="icon" aria-hidden>{icon}</span>
      <span className="temp">{w.data.temperature}°</span>
      <span className="meta">{label}<br />Máx {w.data.max}° · Mín {w.data.min}°{w.data.stale ? ' · sin actualizar' : ''}<br />{snapshot.family.city}</span>
    </div>
  );
}

// ------------------------------------------------------------------------------ Inicio
interface HomeProps { snapshot: FamilySnapshot; now: Date; today: string; holidays: Map<string, { name: string }[]>; provider: DataProvider }

function useOccurrences(snapshot: FamilySnapshot, fromKey: string, days: number): Occurrence[] {
  return useMemo(() => {
    const tz = snapshot.family.timezone;
    return expandEvents(snapshot.events, startOfDayUtc(fromKey, tz), startOfDayUtc(addDays(fromKey, days), tz));
  }, [snapshot.events, snapshot.family.timezone, fromKey, days]);
}

function memberColor(snapshot: FamilySnapshot, o: Occurrence): string {
  const m = snapshot.members.find((x) => x.id === o.event.memberIds[0]);
  return m?.color ?? snapshot.calendars.find((c) => c.id === o.event.calendarId)?.color ?? 'var(--accent)';
}

function Home({ snapshot, now, today, holidays, provider }: HomeProps) {
  const tz = snapshot.family.timezone;
  const w = snapshot.dashboard.widgets;
  const todayOcc = useOccurrences(snapshot, today, 1);
  const weekOcc = useOccurrences(snapshot, today, 7);
  const tomorrowOcc = useOccurrences(snapshot, addDays(today, 1), 1);
  const grocery = snapshot.lists.find((l) => l.kind === 'grocery');
  const items = snapshot.listItems.filter((i) => i.listId === grocery?.id).sort((a, b) => Number(a.checked) - Number(b.checked) || a.position - b.position);
  const chores = choresForDay(snapshot.chores, today);
  const meals = snapshot.meals.filter((m) => m.date === today);

  return (
    <div className="tv-main tv-grid" style={{ flex: 1 }}>
      {w.includes('today') && (
        <section className="card span-rows" data-testid="tv-today">
          <h2>📅 Hoy <span className="count">{todayOcc.length} {todayOcc.length === 1 ? 'actividad' : 'actividades'}</span></h2>
          <div className="agenda">
            {todayOcc.length === 0 && <div className="empty">No hay actividades para hoy.</div>}
            {todayOcc.slice(0, 7).map((o) => {
              const past = !o.allDay && Date.parse(o.end) < now.getTime();
              const current = !o.allDay && Date.parse(o.start) <= now.getTime() && Date.parse(o.end) > now.getTime();
              return (
                <div key={o.key} className={`agenda-item${past ? ' past' : ''}${current ? ' now' : ''}`} data-testid="tv-event">
                  <span className="bar" style={{ background: memberColor(snapshot, o) }} />
                  <span className="time">{o.allDay ? 'Todo el día' : formatTime(o.start, tz)}{!o.allDay && <small>hasta {formatTime(o.end, tz)}</small>}</span>
                  <span>
                    <div className="title">{o.event.title}</div>
                    {(o.event.location || current) && <div className="sub">{current ? '● Ahora · ' : ''}{o.event.location ?? ''}</div>}
                  </span>
                  <Avatars ids={o.event.memberIds} members={snapshot.members} />
                </div>
              );
            })}
            {todayOcc.length > 7 && <div className="muted" style={{ fontSize: '1.1em' }}>+{todayOcc.length - 7} más…</div>}
            {todayOcc.length < 5 && tomorrowOcc.length > 0 && (
              <>
                <h3 style={{ margin: '0.6em 0 0', fontSize: '1.25em', color: 'var(--muted)' }}>Mañana</h3>
                {tomorrowOcc.slice(0, 5 - todayOcc.length).map((o) => (
                  <div key={o.key} className="agenda-item" style={{ background: 'transparent' }}>
                    <span className="bar" style={{ background: memberColor(snapshot, o) }} />
                    <span className="time" style={{ fontSize: '1.2em' }}>{o.allDay ? 'Día' : formatTime(o.start, tz)}</span>
                    <span className="title" style={{ fontSize: '1.25em' }}>{o.event.title}</span>
                    <Avatars ids={o.event.memberIds} members={snapshot.members} />
                  </div>
                ))}
              </>
            )}
          </div>
          {w.includes('meals') && meals.length > 0 && (
            <div className="meals" style={{ marginTop: 'auto', borderTop: '1px solid var(--border)', paddingTop: '0.8em' }} data-testid="tv-meals">
              {MEAL_SLOTS.filter((s) => meals.some((m) => m.slot === s.id)).map((s) => (
                <div className="meal-row" key={s.id}><span className="slot">🍲 {s.label}</span><span>{meals.find((m) => m.slot === s.id)!.title}</span></div>
              ))}
            </div>
          )}
        </section>
      )}

      {w.includes('grocery') && (
        <section className="card" data-testid="tv-grocery">
          <h2>🛒 {grocery?.name ?? 'Supermercado'} <span className="count">{items.filter((i) => !i.checked).length} por comprar</span></h2>
          <ul className="checklist">
            {items.length === 0 && <li className="empty">La lista está vacía.</li>}
            {items.slice(0, 8).map((i) => (
              <li key={i.id}>
                <button data-nav className={i.checked ? 'done' : ''} onClick={() => void provider.toggleListItem(i.id, !i.checked)} data-testid="tv-grocery-item">
                  <span className="box">{i.checked ? '✓' : ''}</span>{i.name}
                  {(i.quantity || i.unit) && <span className="qty">{i.quantity ?? ''} {i.unit ?? ''}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {w.includes('chores') && (
        <section className="card" data-testid="tv-chores">
          <h2>✅ Tareas de hoy <span className="count">{chores.filter((c) => isChoreDone(snapshot.choreCompletions, c.id, today)).length}/{chores.length}</span></h2>
          <ul className="checklist">
            {chores.length === 0 && <li className="empty">Sin tareas para hoy.</li>}
            {chores.slice(0, 7).map((c) => {
              const done = isChoreDone(snapshot.choreCompletions, c.id, today);
              const m = snapshot.members.find((x) => x.id === c.assigneeMemberId);
              return (
                <li key={c.id}>
                  <button data-nav className={done ? 'done' : ''} onClick={() => void provider.setChoreDone(c.id, today, !done, c.assigneeMemberId)}>
                    <span className="box">{done ? '✓' : ''}</span><span aria-hidden>{c.icon}</span>{c.title}
                    <span className="qty"><Avatar member={m} /></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {w.includes('week') && (
        <section className="card" style={{ gridColumn: 'span 2' }} data-testid="tv-week">
          <h2>🗓️ Próximos 7 días</h2>
          <div className="week">
            {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((k) => {
              const occ = weekOcc.filter((o) => toDateKey(o.start, tz) === k || (o.allDay && toDateKey(o.start, tz) <= k && toDateKey(new Date(Date.parse(o.end) - 1), tz) >= k));
              const hol = holidays.get(k);
              return (
                <div key={k} className={`week-day${k === today ? ' today' : ''}${hol ? ' holiday' : ''}`}>
                  <div className="head"><span>{WEEKDAYS_SHORT_ES[weekday(k)]}</span><span>{parseDateKey(k).day}</span></div>
                  {hol?.map((h) => <div key={h.name} className="chip" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>{h.name}</div>)}
                  {occ.slice(0, 4).map((o) => (
                    <div key={o.key} className="chip" style={{ borderColor: memberColor(snapshot, o) }}>{!o.allDay && <b>{formatTime(o.start, tz)} </b>}{o.event.title}</div>
                  ))}
                  {occ.length > 4 && <div className="muted">+{occ.length - 4}</div>}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------ Calendario
function CalendarView({ snapshot, today, holidays }: { snapshot: FamilySnapshot; today: string; holidays: Map<string, { name: string }[]> }) {
  const [mode, setMode] = useState<'day' | 'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(today);
  const tz = snapshot.family.timezone;
  const a = parseDateKey(anchor);
  const range = mode === 'day' ? { from: anchor, days: 1 }
    : mode === 'week' ? { from: startOfWeek(anchor), days: 7 }
    : (() => { const first = `${a.year}-${String(a.month).padStart(2, '0')}-01`; const from = startOfWeek(first); return { from, days: 42 }; })();
  const occ = useOccurrences(snapshot, range.from, range.days);
  const move = (dir: number) => {
    if (mode === 'day') setAnchor(addDays(anchor, dir));
    else if (mode === 'week') setAnchor(addDays(anchor, 7 * dir));
    else { const m = a.month - 1 + dir; const y = a.year + Math.floor(m / 12); const mm = ((m % 12) + 12) % 12 + 1; setAnchor(`${y}-${String(mm).padStart(2, '0')}-${String(Math.min(a.day, daysInMonth(y, mm))).padStart(2, '0')}`); }
  };
  const title = mode === 'month' ? capitalize(`${MONTHS_ES[a.month - 1]} ${a.year}`)
    : mode === 'week' ? `Semana del ${formatDateKey(range.from)}` : capitalize(formatLongDate(anchor));
  const onDay = (k: string) => occ.filter((o) => toDateKey(o.start, tz) === k);

  return (
    <div className="tv-cal" data-testid="tv-calendar">
      <div className="tv-cal-toolbar">
        <h2>{title}</h2>
        <button className="tv-btn" data-nav onClick={() => move(-1)}>◀ Anterior</button>
        <button className="tv-btn" data-nav onClick={() => setAnchor(today)}>Hoy</button>
        <button className="tv-btn" data-nav onClick={() => move(1)}>Siguiente ▶</button>
        {(['day', 'week', 'month'] as const).map((m) => (
          <button key={m} className="tv-btn" data-nav aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'day' ? 'Día' : m === 'week' ? 'Semana' : 'Mes'}</button>
        ))}
      </div>
      {mode === 'day' && (
        <div className="card dayview" style={{ flex: 1 }}>
          {holidays.get(anchor)?.map((h) => <div key={h.name} className="holiday" style={{ color: 'var(--danger)', fontSize: '1.3em' }}>🇨🇱 {h.name}</div>)}
          {onDay(anchor).length === 0 && <div className="empty">Sin actividades.</div>}
          {onDay(anchor).map((o) => (
            <div key={o.key} className="agenda-item">
              <span className="bar" style={{ background: memberColor(snapshot, o) }} />
              <span className="time">{o.allDay ? 'Todo el día' : formatTime(o.start, tz)}{!o.allDay && <small>hasta {formatTime(o.end, tz)}</small>}</span>
              <span><div className="title">{o.event.title}</div>{o.event.location && <div className="sub">{o.event.location}</div>}</span>
              <Avatars ids={o.event.memberIds} members={snapshot.members} />
            </div>
          ))}
        </div>
      )}
      {mode === 'week' && (
        <div className="week" style={{ flex: 1 }}>
          {Array.from({ length: 7 }, (_, i) => addDays(range.from, i)).map((k) => (
            <div key={k} className={`week-day${k === today ? ' today' : ''}${holidays.get(k) ? ' holiday' : ''}`} style={{ background: 'var(--surface)' }}>
              <div className="head"><span>{WEEKDAYS_SHORT_ES[weekday(k)]}</span><span>{parseDateKey(k).day}</span></div>
              {holidays.get(k)?.map((h) => <div key={h.name} className="chip" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>{h.name}</div>)}
              {onDay(k).map((o) => (
                <div key={o.key} className="chip" style={{ borderColor: memberColor(snapshot, o), whiteSpace: 'normal' }}>
                  {!o.allDay && <b>{formatTime(o.start, tz)} </b>}{o.event.title}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {mode === 'month' && (
        <div className="month">
          {['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => <div key={d} className="dow">{d}</div>)}
          {Array.from({ length: 42 }, (_, i) => addDays(range.from, i)).map((k) => {
            const p = parseDateKey(k);
            return (
              <div key={k} className={`cell${p.month !== a.month ? ' other' : ''}${k === today ? ' today' : ''}${holidays.get(k) ? ' holiday' : ''}`}>
                <span className="n">{p.day}</span>
                {onDay(k).slice(0, 2).map((o) => <div key={o.key} className="chip" style={{ borderColor: memberColor(snapshot, o) }}>{o.event.title}</div>)}
                {onDay(k).length > 2 && <span className="muted" style={{ fontSize: '0.8em' }}>+{onDay(k).length - 2}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------ Listas, tareas, comidas
function ListsView({ snapshot, provider }: { snapshot: FamilySnapshot; provider: DataProvider }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, snapshot.lists.length))}, 1fr)`, gap: '1.4em', flex: 1, minHeight: 0 }}>
      {snapshot.lists.map((l) => {
        const items = snapshot.listItems.filter((i) => i.listId === l.id).sort((a, b) => Number(a.checked) - Number(b.checked) || a.position - b.position);
        return (
          <section className="card" key={l.id}>
            <h2>{l.kind === 'grocery' ? '🛒' : '📝'} {l.name}<span className="count">{items.filter((i) => !i.checked).length} pendientes</span></h2>
            <ul className="checklist" style={{ overflow: 'auto' }}>
              {items.length === 0 && <li className="empty">Vacía</li>}
              {items.map((i) => (
                <li key={i.id}><button data-nav className={i.checked ? 'done' : ''} onClick={() => void provider.toggleListItem(i.id, !i.checked)}>
                  <span className="box">{i.checked ? '✓' : ''}</span>{i.name}{(i.quantity || i.unit) && <span className="qty">{i.quantity ?? ''} {i.unit ?? ''}</span>}
                </button></li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ChoresView({ snapshot, today, provider }: { snapshot: FamilySnapshot; today: string; provider: DataProvider }) {
  const chores = choresForDay(snapshot.chores, today);
  const weekStart = startOfWeek(today);
  const points = (memberId: string) => snapshot.choreCompletions
    .filter((c) => c.completedByMemberId === memberId && c.occurrenceDate >= weekStart && c.occurrenceDate <= addDays(weekStart, 6))
    .reduce((s, c) => s + (snapshot.chores.find((x) => x.id === c.choreId)?.points ?? 0), 0);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, snapshot.members.length)}, 1fr)`, gap: '1.2em', flex: 1, minHeight: 0 }}>
      {snapshot.members.map((m) => (
        <section className="card" key={m.id} style={{ borderTop: `0.4em solid ${m.color}` }}>
          <h2><Avatar member={m} /> {m.displayName}<span className="count">⭐ {points(m.id)} esta semana</span></h2>
          <ul className="checklist">
            {chores.filter((c) => c.assigneeMemberId === m.id).map((c) => {
              const done = isChoreDone(snapshot.choreCompletions, c.id, today);
              return <li key={c.id}><button data-nav className={done ? 'done' : ''} onClick={() => void provider.setChoreDone(c.id, today, !done, m.id)}>
                <span className="box">{done ? '✓' : ''}</span><span aria-hidden>{c.icon}</span>{c.title}</button></li>;
            })}
            {!chores.some((c) => c.assigneeMemberId === m.id) && <li className="empty">Libre hoy 🎉</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MealsView({ snapshot, today }: { snapshot: FamilySnapshot; today: string }) {
  const start = startOfWeek(today);
  return (
    <section className="card" style={{ flex: 1 }}>
      <h2>🍲 Menú de la semana</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '9em repeat(7, 1fr)', gap: '0.6em', fontSize: '1.15em', flex: 1 }}>
        <span />
        {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((k) => <b key={k} style={{ color: k === today ? 'var(--accent)' : undefined }}>{capitalize(formatLongDate(k).split(' ').slice(0, 2).join(' '))}</b>)}
        {MEAL_SLOTS.map((s) => (
          <FragmentRow key={s.id} label={s.label} cells={Array.from({ length: 7 }, (_, i) => snapshot.meals.find((m) => m.date === addDays(start, i) && m.slot === s.id)?.title ?? '—')} />
        ))}
      </div>
    </section>
  );
}
function FragmentRow({ label, cells }: { label: string; cells: string[] }) {
  return <>{[<span key="l" className="muted" style={{ fontWeight: 700 }}>{label}</span>, ...cells.map((c, i) => <span key={i} style={{ background: 'var(--surface-2)', borderRadius: '0.4em', padding: '0.4em 0.5em' }}>{c}</span>)]}</>;
}

// ------------------------------------------------------------------------------ Ajustes
function SettingsView({ data, snapshot, themeOverride, setThemeOverride, offline, setOffline }: { data: ProviderState & { provider: DataProvider }; snapshot: FamilySnapshot; themeOverride: 'auto' | 'light' | 'dark'; setThemeOverride: (t: 'auto' | 'light' | 'dark') => void; offline: boolean; setOffline: (b: boolean) => void }) {
  const s = data.session as Extract<ProviderState['session'], { kind: 'device' }>;
  const next = { auto: 'light', light: 'dark', dark: 'auto' } as const;
  return (
    <div className="tv-settings">
      <section className="card">
        <h2>📺 Este televisor</h2>
        <p>{s.deviceName}</p>
        <p className="muted">Familia: {snapshot.family.name}</p>
        <p className="muted">Modo: {data.provider.mode === 'demo-local' ? 'Demo local (sin nube)' : 'Supabase (nube)'}</p>
        <button className="tv-btn" data-nav onClick={() => { if (confirm('¿Desvincular este televisor? Deberás vincularlo de nuevo con un código.')) void data.provider.unpairThisDevice(); }}>Desvincular este televisor</button>
      </section>
      <section className="card">
        <h2>🎨 Apariencia</h2>
        <p>Tema en este televisor: <b>{themeOverride === 'auto' ? 'Automático (oscuro de 20:00 a 07:00)' : themeOverride === 'light' ? 'Claro' : 'Oscuro'}</b></p>
        <button className="tv-btn" data-nav data-testid="tv-theme" onClick={() => setThemeOverride(next[themeOverride])}>Cambiar tema</button>
        <p className="muted">Los módulos visibles y el marco fotográfico se configuran desde la app.</p>
      </section>
      <section className="card">
        <h2>🛠️ Pruebas de conexión</h2>
        <p className="muted">Simula un corte de red en esta pantalla para comprobar la consulta sin internet y la reconexión automática.</p>
        <button className="tv-btn" data-nav data-testid="tv-simulate-offline" aria-pressed={offline}
          onClick={() => { data.provider.setSimulatedOffline(!offline); setOffline(!offline); }}>
          {offline ? 'Restablecer conexión' : 'Simular corte de red'}
        </button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------------------ Marco de fotos
function PhotoFrame({ snapshot, now }: { snapshot: FamilySnapshot; now: Date }) {
  const [i, setI] = useState(0);
  const tz = snapshot.family.timezone;
  useEffect(() => { const t = setInterval(() => setI((x) => x + 1), 12_000); return () => clearInterval(t); }, []);
  const photos = snapshot.photos;
  const p = photos.length ? photos[i % photos.length] : null;
  const next = expandEvents(snapshot.events, now, new Date(now.getTime() + 7 * 86400000)).find((o) => !o.allDay);
  return (
    <div className="frame tv-root" data-testid="photo-frame" style={{ padding: 0 }}>
      {p ? <img key={p.id} src={p.url} alt={p.caption ?? 'Foto familiar'} /> : <div className="bg" />}
      <div className="hint">Presiona cualquier botón para volver</div>
      {!p && <div style={{ position: 'absolute', top: '40%', width: '100%', textAlign: 'center', fontSize: '1.8em', opacity: 0.8 }}>Sube fotos desde la app (Familia → Fotos) para verlas aquí.</div>}
      <div className="overlay">
        <div><div className="clock">{formatTime(now, tz)}</div><div style={{ fontSize: '1.6em' }}>{capitalize(formatLongDate(toDateKey(now, tz)))}</div></div>
        {p?.caption && <div style={{ fontSize: '1.4em' }}>{p.caption}</div>}
        {next && <div className="next">Próximo: <b>{next.event.title}</b><br />{capitalize(formatLongDate(toDateKey(next.start, tz)))}, {formatTime(next.start, tz)}</div>}
      </div>
    </div>
  );
}
