'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDays, describeRRule, detectConflicts, expandEvents, formatDateKey, formatTime, parseSpanishCommand, startOfDayUtc,
  startOfWeek, summarizeWeek, toDateKey, type AssistantProposal, type CalendarEvent, type ProposedAction,
} from '@familyhub/core';
import { useApp } from './AppRoot';

type AiStatus = { configured: boolean; model: string | null } | null;

interface SpeechRec { lang: string; interimResults: boolean; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start(): void; stop(): void }

export default function AssistantTab() {
  const { snapshot, provider, actions, run, canWrite } = useApp();
  const tz = snapshot.family.timezone;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<AiStatus>(null);
  const [proposal, setProposal] = useState<AssistantProposal | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [info, setInfo] = useState<{ kind: 'ok' | 'warn' | 'danger' | ''; text: string } | null>(null);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { fetch('/api/assistant').then((r) => r.json()).then(setAi).catch(() => setAi({ configured: false, model: null })); }, []);

  const now = new Date();
  const today = toDateKey(now, tz);
  const upcoming = useMemo(() => expandEvents(snapshot.events, startOfDayUtc(today, tz), startOfDayUtc(addDays(today, 14), tz)), [snapshot.events, today, tz]);
  const context = () => ({
    now: now.toISOString(), timezone: tz,
    members: snapshot.members.map((m) => ({ id: m.id, name: m.displayName, role: m.role })),
    upcoming: upcoming.slice(0, 80).map((o) => ({ title: o.event.title, start: o.start, end: o.end, members: o.event.memberIds })),
    meals: snapshot.meals.filter((m) => m.date >= startOfWeek(today)).map((m) => ({ date: m.date, slot: m.slot, title: m.title })),
  });

  const show = (p: AssistantProposal) => {
    setProposal(p);
    setSelected(p.actions.map(() => true));
    void provider.logAiRequest(p.provider === 'openai' ? 'proposal' : 'local', text || p.summary, p, 'proposed').catch(() => {});
  };

  const callAI = async (task: 'parse' | 'image' | 'menu' | 'organize' | 'shopping', extra: { text?: string; imageDataUrl?: string } = {}): Promise<AssistantProposal | { error: string; message: string }> => {
    const token = await provider.getAccessToken();
    const res = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ task, ...extra, context: context() }),
    });
    const j = await res.json();
    if (!res.ok) return j as { error: string; message: string };
    return j as AssistantProposal;
  };

  const interpret = async () => {
    if (!text.trim()) return;
    setBusy(true); setInfo(null); setProposal(null);
    try {
      if (ai?.configured) {
        const r = await callAI('parse', { text });
        if ('error' in r) { setInfo({ kind: 'warn', text: `${r.message} Se usó el intérprete local.` }); show(local()); }
        else show(r);
      } else show(local());
    } catch (e) {
      setInfo({ kind: 'warn', text: `No se pudo contactar al asistente (${(e as Error).message}). Se usó el intérprete local.` });
      show(local());
    } finally { setBusy(false); }
  };
  const local = () => parseSpanishCommand(text, { now: new Date(), tz, members: snapshot.members });

  const aiTask = async (task: 'menu' | 'organize' | 'shopping' | 'image', extra: { text?: string; imageDataUrl?: string } = {}) => {
    setBusy(true); setInfo(null); setProposal(null);
    try {
      const r = await callAI(task, extra);
      if ('error' in r) setInfo({ kind: 'danger', text: r.message });
      else show(r);
    } catch (e) { setInfo({ kind: 'danger', text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const summary = () => {
    const ws = startOfWeek(today);
    const occ = expandEvents(snapshot.events, startOfDayUtc(ws, tz), startOfDayUtc(addDays(ws, 7), tz));
    setProposal(null);
    setInfo({ kind: '', text: summarizeWeek({ startKey: ws, tz, occurrences: occ, chores: snapshot.chores, completions: snapshot.choreCompletions, meals: snapshot.meals, members: snapshot.members }) });
  };
  const conflicts = () => {
    const c = detectConflicts(upcoming);
    setProposal(null);
    const name = (id: string) => snapshot.members.find((m) => m.id === id)?.displayName ?? '';
    setInfo(c.length
      ? { kind: 'warn', text: c.map((x) => `⚠ ${formatDateKey(toDateKey(x.a.start, tz))}: “${x.a.event.title}” (${formatTime(x.a.start, tz)}) y “${x.b.event.title}” (${formatTime(x.b.start, tz)}) — ${x.memberIds.map(name).join(', ')}`).join('\n') }
      : { kind: 'ok', text: 'No hay conflictos de horario en los próximos 14 días.' });
  };

  const voice = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) { setInfo({ kind: 'warn', text: 'Este navegador no ofrece dictado por voz. Prueba con Chrome o usa el teclado del celular.' }); return; }
    if (listening) { recRef.current?.stop(); return; }
    const rec = new Ctor();
    rec.lang = 'es-CL';
    rec.interimResults = false;
    rec.onresult = (e) => setText((t) => (t ? `${t} ` : '') + e.results[0]![0].transcript);
    rec.onerror = (e) => setInfo({ kind: 'warn', text: `Dictado no disponible: ${e.error}` });
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const onImage = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setInfo({ kind: 'danger', text: 'La imagen supera 5 MB.' }); return; }
    const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
    await aiTask('image', { imageDataUrl: dataUrl, text });
  };

  const confirm = async () => {
    if (!proposal) return;
    const ok = await run(() => actions.applyProposal(proposal, selected), 'Cambios aplicados');
    if (ok) {
      void provider.logAiRequest('proposal', text || proposal.summary, proposal, 'confirmed').catch(() => {});
      setProposal(null); setText('');
    }
  };
  const reject = () => {
    if (proposal) void provider.logAiRequest('proposal', text || proposal.summary, proposal, 'rejected').catch(() => {});
    setProposal(null);
  };

  return (
    <>
      <section className="panel">
        <h2>✨ Asistente familiar
          <span className="right badge" data-testid="ai-provider">{ai === null ? '…' : ai.configured ? `IA: OpenAI (${ai.model})` : 'Intérprete local (sin IA)'}</span>
        </h2>
        {ai && !ai.configured && (
          <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
            La IA no está configurada. Los comandos se interpretan con reglas locales (fechas, horas, integrantes, listas).
            Fotos, menús y recomendaciones requieren configurar <code>OPENAI_API_KEY</code> en el servidor.
          </p>
        )}
        <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} data-testid="assistant-input"
          placeholder={'Ej.: "Dentista de Sofía el martes a las 16:30"\n"Agrega leche, pan y huevos a la lista"'} disabled={!canWrite} />
        <div className="row">
          <button className="btn primary" onClick={() => void interpret()} disabled={busy || !text.trim() || !canWrite} data-testid="assistant-run">{busy ? 'Pensando…' : 'Interpretar'}</button>
          <button className="btn" onClick={voice} aria-pressed={listening} disabled={!canWrite} title="Usa el reconocimiento de voz del navegador; el audio lo procesa el proveedor del navegador.">{listening ? '⏹ Detener' : '🎙️ Dictar'}</button>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy || !ai?.configured || !canWrite} title={ai?.configured ? '' : 'Requiere IA configurada'}>📷 Foto de invitación</button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => void onImage(e.target.files?.[0])} />
        </div>
      </section>

      <section className="panel">
        <h2>Acciones rápidas</h2>
        <div className="row">
          <button className="btn" onClick={summary}>📋 Resumen de la semana</button>
          <button className="btn" onClick={conflicts} data-testid="check-conflicts">⚠ Detectar conflictos</button>
          <button className="btn" onClick={() => void aiTask('menu')} disabled={busy || !ai?.configured || !canWrite}>🍲 Sugerir menú semanal</button>
          <button className="btn" onClick={() => void aiTask('shopping')} disabled={busy || !ai?.configured || !canWrite}>🛒 Compras desde el menú</button>
          <button className="btn" onClick={() => void aiTask('organize')} disabled={busy || !ai?.configured}>🧭 Recomendar organización</button>
        </div>
        {!ai?.configured && <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Resumen y conflictos funcionan sin IA. Las demás requieren OpenAI.</p>}
      </section>

      {info && <div className={`alert ${info.kind}`} style={{ whiteSpace: 'pre-line' }} data-testid="assistant-info">{info.text}</div>}

      {proposal && (
        <section className="panel" data-testid="proposal">
          <h2>Propuesta <span className="right badge">{proposal.provider === 'openai' ? 'Generada por IA' : 'Intérprete local'}</span></h2>
          <p style={{ margin: 0 }}>{proposal.summary}</p>
          {proposal.warnings.map((w, i) => <div key={i} className="alert warn">{w}</div>)}
          {proposal.actions.length > 0 && (
            <>
              <p className="muted" style={{ margin: 0 }}>Revisa y confirma. Nada se guarda sin tu confirmación.</p>
              <ul className="list">
                {proposal.actions.map((a, i) => (
                  <li key={i}>
                    <input type="checkbox" checked={selected[i] ?? false} onChange={(e) => setSelected(selected.map((s, j) => (j === i ? e.target.checked : s)))} style={{ width: '1.3rem', height: '1.3rem' }} aria-label="Incluir acción" />
                    <ActionView a={a} conflictsWith={a.type === 'create_event' ? conflictTitles(a.event, snapshot.events, tz) : []} />
                  </li>
                ))}
              </ul>
              <div className="row">
                <button className="btn ghost" onClick={reject}>Descartar</button>
                <span className="grow" />
                <button className="btn primary" onClick={() => void confirm()} disabled={!selected.some(Boolean) || !canWrite} data-testid="proposal-confirm">Confirmar y guardar</button>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );

  function ActionView({ a, conflictsWith }: { a: ProposedAction; conflictsWith: string[] }) {
    const name = (id: string) => snapshot.members.find((m) => m.id === id)?.displayName ?? '?';
    if (a.type === 'create_event') {
      const e = a.event;
      return (
        <div className="grow">
          <div className="title">📅 {e.title}</div>
          <div className="sub">
            {formatDateKey(toDateKey(e.startsAt, tz))}{e.allDay ? ' · todo el día' : ` · ${formatTime(e.startsAt, tz)}–${formatTime(e.endsAt, tz)}`}
            {e.rrule ? ` · ${describeRRule(e.rrule)}` : ''}{e.memberIds.length ? ` · ${e.memberIds.map(name).join(', ')}` : ''}{e.location ? ` · ${e.location}` : ''}
          </div>
          {conflictsWith.length > 0 && <div className="sub" style={{ color: 'var(--warn)' }}>⚠ Se cruza con: {conflictsWith.join(', ')}</div>}
        </div>
      );
    }
    if (a.type === 'add_list_items') return <div className="grow"><div className="title">🛒 Agregar a {a.listName ?? 'la lista'}</div><div className="sub">{a.items.map((i) => [i.quantity, i.unit, i.name].filter(Boolean).join(' ')).join(', ')}</div></div>;
    if (a.type === 'set_meal') return <div className="grow"><div className="title">🍲 {a.title}</div><div className="sub">{a.slot} del {formatDateKey(a.date)}</div></div>;
    return <div className="grow"><div className="title">✅ {a.title}</div><div className="sub">{a.assigneeMemberId ? name(a.assigneeMemberId) : 'Sin responsable'}{a.rrule ? ` · ${describeRRule(a.rrule)}` : a.dueDate ? ` · ${formatDateKey(a.dueDate)}` : ''}</div></div>;
  }
}

function conflictTitles(e: { startsAt: string; endsAt: string; allDay: boolean; memberIds: string[]; title: string; rrule?: string | null }, events: CalendarEvent[], tz: string): string[] {
  if (e.allDay || !e.memberIds.length) return [];
  const temp: CalendarEvent = { id: '__p', familyId: '', calendarId: '', title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, allDay: false, timezone: tz, rrule: null, exdates: [], memberIds: e.memberIds, reminderMinutes: [], source: 'ai', updatedAt: '' };
  const day = toDateKey(e.startsAt, tz);
  const occ = expandEvents([...events, temp], startOfDayUtc(day, tz), startOfDayUtc(addDays(day, 1), tz));
  return detectConflicts(occ).filter((c) => c.a.eventId === '__p' || c.b.eventId === '__p').map((c) => (c.a.eventId === '__p' ? c.b : c.a).event.title);
}
