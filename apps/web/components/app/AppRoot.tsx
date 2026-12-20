'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MEMBER_COLORS, type FamilySnapshot, type Member } from '@familyhub/core';
import { useFamilyData, type DataProvider, type ProviderState, type Session } from '@/lib/data';
import { Actions } from '@/lib/data/actions';
import { LocalDemoProvider } from '@/lib/data/local-provider';
import { Avatar, DemoBanner, SyncBadge } from '../shared/ui';
import { useServiceWorker } from '../shared/useServiceWorker';
import AgendaTab from './AgendaTab';
import ListsTab from './ListsTab';
import ChoresTab from './ChoresTab';
import MealsTab from './MealsTab';
import AssistantTab from './AssistantTab';
import FamilyTab from './FamilyTab';

export type Tab = 'agenda' | 'lists' | 'chores' | 'meals' | 'assistant' | 'family';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'agenda', label: 'Agenda', icon: '📅' }, { id: 'lists', label: 'Listas', icon: '🛒' },
  { id: 'chores', label: 'Tareas', icon: '✅' }, { id: 'meals', label: 'Comidas', icon: '🍲' },
  { id: 'assistant', label: 'Asistente', icon: '✨' }, { id: 'family', label: 'Familia', icon: '👨‍👩‍👧' },
];

export interface AppContextValue {
  snapshot: FamilySnapshot;
  provider: DataProvider;
  actions: Actions;
  me: Member | undefined;
  session: Extract<Session, { kind: 'member' }>;
  canWrite: boolean;
  isAdmin: boolean;
  toast: (msg: string) => void;
  /** Ejecuta una acción y muestra el error de forma amigable. */
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  pairCode: string | null;
  setPairCode: (c: string | null) => void;
}
const Ctx = createContext<AppContextValue | null>(null);
export const useApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp fuera de AppRoot');
  return v;
};

export default function AppRoot() {
  const data = useFamilyData('app');
  useServiceWorker();
  const [tab, setTab] = useState<Tab>('agenda');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const pair = q.get('pair');
    const inv = q.get('invite');
    if (pair) { setPairCode(pair); setTab('family'); }
    if (inv) setInviteToken(inv);
    if (pair || inv) window.history.replaceState(null, '', '/app');
  }, []);

  const toast = useCallback((m: string) => { setToastMsg(m); setTimeout(() => setToastMsg(null), 3500); }, []);

  const s = data.session;
  return (
    <div className="app-root" data-testid="app-root">
      <DemoBanner mode={data.provider?.mode ?? 'demo-local'} />
      {s.kind === 'loading' && <div className="app-main"><p className="muted">Cargando…</p></div>}
      {s.kind === 'signed-out' && <Login data={data} />}
      {s.kind === 'no-family' && <Onboarding data={data} inviteToken={inviteToken} />}
      {s.kind === 'member' && data.snapshot && (
        <Signed data={data} snapshot={data.snapshot} session={s} tab={tab} setTab={setTab} toast={toast} pairCode={pairCode} setPairCode={setPairCode} />
      )}
      {s.kind === 'member' && !data.snapshot && <div className="app-main"><p className="muted">{data.status.message ?? 'Sincronizando…'}</p></div>}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}

function Signed({ data, snapshot, session, tab, setTab, toast, pairCode, setPairCode }: {
  data: ProviderState & { provider: DataProvider }; snapshot: FamilySnapshot; session: Extract<Session, { kind: 'member' }>;
  tab: Tab; setTab: (t: Tab) => void; toast: (m: string) => void; pairCode: string | null; setPairCode: (c: string | null) => void;
}) {
  const { provider } = data;
  const actions = useMemo(() => new Actions(provider, () => provider.getState().snapshot, () => {
    const st = provider.getState().session; return st.kind === 'member' ? st.memberId : null;
  }), [provider]);
  const me = snapshot.members.find((m) => m.id === session.memberId);
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok); return true; }
    catch (e) { toast(`⚠ ${(e as Error).message}`); return false; }
  }, [toast]);
  const value: AppContextValue = {
    snapshot, provider, actions, me, session, toast, run, pairCode, setPairCode,
    canWrite: ['owner', 'admin', 'adult'].includes(session.role),
    isAdmin: ['owner', 'admin'].includes(session.role),
  };
  return (
    <Ctx.Provider value={value}>
      <header className="app-header">
        <Avatar member={me} />
        <h1>{snapshot.family.name}</h1>
        <SyncBadge status={data.status} tz={snapshot.family.timezone} mode={provider.mode} />
      </header>
      <nav className="app-tabs" aria-label="Secciones">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
            <span className="i" aria-hidden>{t.icon}</span>{t.label}
          </button>
        ))}
      </nav>
      <main className="app-main">
        {data.status.message && data.status.state !== 'online' && <div className="alert warn">{data.status.message}</div>}
        {tab === 'agenda' && <AgendaTab />}
        {tab === 'lists' && <ListsTab />}
        {tab === 'chores' && <ChoresTab />}
        {tab === 'meals' && <MealsTab />}
        {tab === 'assistant' && <AssistantTab />}
        {tab === 'family' && <FamilyTab />}
      </main>
    </Ctx.Provider>
  );
}

// ------------------------------------------------------------------------------ Acceso
function Login({ data }: { data: ProviderState & { provider: DataProvider } }) {
  const { provider } = data;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [msg, setMsg] = useState<{ kind: 'danger' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (provider.mode === 'demo-local') {
    const members = provider.listDemoMembers?.() ?? [];
    return (
      <main className="app-main">
        <section className="panel">
          <h2>¿Quién eres?</h2>
          <p className="muted" style={{ margin: 0 }}>Modo demo: elige un integrante de ejemplo. En producción cada persona inicia sesión con su cuenta.</p>
          <div className="stack">
            {members.map((m) => (
              <button key={m.id} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => void provider.signInDemo!(m.id)} data-testid={`demo-login-${m.displayName}`}>
                <Avatar member={m} /> {m.displayName} <span className="muted" style={{ marginLeft: 'auto', fontWeight: 500 }}>{ROLE_LABEL[m.role]}</span>
              </button>
            ))}
          </div>
          <button className="btn ghost small" onClick={() => { if (confirm('¿Borrar los datos de la demo y empezar de nuevo?')) (provider as LocalDemoProvider).resetDemo(); }}>Reiniciar demo</button>
        </section>
      </main>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === 'in') await provider.signInWithPassword!(email, password);
      else {
        const r = await provider.signUp!(email, password);
        if (r.needsConfirmation) setMsg({ kind: 'ok', text: 'Te enviamos un correo para confirmar tu cuenta.' });
      }
    } catch (err) { setMsg({ kind: 'danger', text: (err as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <main className="app-main">
      <section className="panel">
        <h2>FamilyHub</h2>
        <form className="stack" onSubmit={submit}>
          <label className="field">Correo<input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field">Contraseña<input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {msg && <div className={`alert ${msg.kind}`}>{msg.text}</div>}
          <button className="btn primary" disabled={busy}>{mode === 'in' ? 'Ingresar' : 'Crear cuenta'}</button>
          <button type="button" className="btn ghost" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
            {mode === 'in' ? '¿No tienes cuenta? Crear una' : 'Ya tengo cuenta'}
          </button>
        </form>
      </section>
    </main>
  );
}

export const ROLE_LABEL = { owner: 'Propietario', admin: 'Administrador', adult: 'Adulto', child: 'Niño/a' } as const;
const AVATARS = ['🙂', '👩', '👨', '👧', '👦', '👵', '👴', '🧑', '🐶', '🐱', '🦊', '🐼'];

export function MemberStyleFields({ color, setColor, avatar, setAvatar }: { color: string; setColor: (c: string) => void; avatar: string; setAvatar: (a: string) => void }) {
  return (
    <>
      <div className="field">Color
        <div className="swatches">{MEMBER_COLORS.map((c) => <button type="button" key={c} style={{ background: c }} aria-pressed={c === color} aria-label={`Color ${c}`} onClick={() => setColor(c)} />)}</div>
      </div>
      <div className="field">Avatar
        <div className="row">{AVATARS.map((a) => <button type="button" key={a} className="btn small" aria-pressed={a === avatar} style={a === avatar ? { outline: '2px solid var(--accent)' } : undefined} onClick={() => setAvatar(a)}>{a}</button>)}</div>
      </div>
    </>
  );
}

function Onboarding({ data, inviteToken }: { data: ProviderState & { provider: DataProvider }; inviteToken: string | null }) {
  const { provider } = data;
  const [familyName, setFamilyName] = useState('');
  const [name, setName] = useState('');
  const [token, setToken] = useState(inviteToken ?? '');
  const [typedToken, setTypedToken] = useState('');
  const [color, setColor] = useState(MEMBER_COLORS[0]!);
  const [avatar, setAvatar] = useState('🙂');
  const [err, setErr] = useState<string | null>(null);
  const go = async (fn: () => Promise<void>) => { setErr(null); try { await fn(); } catch (e) { setErr((e as Error).message); } };
  return (
    <main className="app-main">
      <section className="panel">
        <h2>Tu perfil</h2>
        <label className="field">Tu nombre<input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <MemberStyleFields color={color} setColor={setColor} avatar={avatar} setAvatar={setAvatar} />
      </section>
      {token ? (
        <section className="panel">
          <h2>Unirme a una familia</h2>
          <p className="muted" style={{ margin: 0 }}>Recibiste una invitación.</p>
          <button className="btn primary" disabled={!name.trim()} onClick={() => go(() => provider.acceptInvitation(token, name.trim(), color, avatar))}>Aceptar invitación</button>
          <button className="btn ghost small" onClick={() => setToken('')}>Prefiero crear una familia</button>
        </section>
      ) : (
        <section className="panel">
          <h2>Crear familia</h2>
          <label className="field">Nombre de la familia<input className="input" value={familyName} onChange={(e) => setFamilyName(e.target.value)} placeholder="Familia Pérez" maxLength={80} /></label>
          <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>Configuración inicial: Chile · español · America/Santiago · CLP · DD/MM/AAAA · 24 horas.</p>
          <button className="btn primary" disabled={!name.trim() || !familyName.trim()} onClick={() => go(() => provider.createFamily(familyName.trim(), name.trim(), color, avatar))}>Crear familia</button>
          <label className="field">¿Tienes un código de invitación?<input className="input" placeholder="Pega aquí el código" value={typedToken} onChange={(e) => setTypedToken(e.target.value.trim())} /></label>
          <button className="btn" disabled={!typedToken} onClick={() => setToken(typedToken.replace(/^.*invite=/, ''))}>Usar invitación</button>
        </section>
      )}
      {err && <div className="alert danger">{err}</div>}
      <button className="btn ghost" onClick={() => void provider.signOut()}>Cerrar sesión</button>
    </main>
  );
}
