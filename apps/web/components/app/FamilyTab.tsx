'use client';
import { useEffect, useRef, useState } from 'react';
import { ALL_WIDGETS, formatPairingCode, formatDate, formatTime, MEMBER_COLORS, normalizePairingCode, type Member, type MemberRole, type WidgetId } from '@familyhub/core';
import type { PairingPreview } from '@/lib/data/provider';
import { useNow } from '../shared/hooks';
import type { LocalDemoProvider } from '@/lib/data/local-provider';
import { Avatar } from '../shared/ui';
import { MemberStyleFields, ROLE_LABEL, useApp } from './AppRoot';

const CITIES: { name: string; lat: number; lon: number }[] = [
  { name: 'Santiago', lat: -33.4489, lon: -70.6693 }, { name: 'Valparaíso', lat: -33.0472, lon: -71.6127 },
  { name: 'Viña del Mar', lat: -33.0245, lon: -71.5518 }, { name: 'Concepción', lat: -36.827, lon: -73.0503 },
  { name: 'La Serena', lat: -29.9027, lon: -71.2519 }, { name: 'Antofagasta', lat: -23.6509, lon: -70.3975 },
  { name: 'Temuco', lat: -38.7359, lon: -72.5904 }, { name: 'Puerto Montt', lat: -41.4689, lon: -72.9411 },
  { name: 'Punta Arenas', lat: -53.1638, lon: -70.9171 }, { name: 'Arica', lat: -18.4783, lon: -70.3126 },
];

export default function FamilyTab() {
  const { snapshot, provider, isAdmin, session, me } = useApp();
  return (
    <>
      <TvSection key={`${session.userId ?? session.memberId}:${session.familyId}:${session.role}`} />
      <MembersSection />
      {isAdmin && <InviteSection />}
      {isAdmin && <DashboardSection />}
      <PhotosSection />
      {isAdmin && <FamilySettings />}
      <section className="panel">
        <h2>Mi cuenta</h2>
        <div className="row"><Avatar member={me} /><b>{me?.displayName}</b><span className="muted">· {ROLE_LABEL[session.role]}{session.email ? ` · ${session.email}` : ''}</span></div>
        <div className="row">
          <button className="btn" onClick={() => void provider.signOut()} data-testid="sign-out">Cerrar sesión</button>
          {provider.mode === 'demo-local' && <button className="btn ghost" onClick={() => { if (confirm('¿Reiniciar la demo? Se borran los datos de ejemplo de este navegador.')) (provider as LocalDemoProvider).resetDemo(); }}>Reiniciar demo</button>}
        </div>
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
          {snapshot.family.country} · {snapshot.family.locale} · {snapshot.family.timezone} · {snapshot.family.currency} · {snapshot.family.dateFormat.replace('YYYY', 'AAAA')} · {snapshot.family.hourCycle} h
        </p>
      </section>
    </>
  );
}

// ------------------------------------------------------------------------------ Televisores
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }

function TvSection() {
  const { snapshot, provider, run, isAdmin, pairCode, setPairCode, toast } = useApp();
  const [code, setCode] = useState(pairCode ?? '');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'danger'; text: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [preview, setPreview] = useState<PairingPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const pending = useRef<PairingPreview | null>(null);
  const active = useRef(true);
  const confirmationRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hadPreview = useRef(false);
  const now = useNow(1000);
  const expired = !!preview && Date.parse(preview.expiresAt) <= now.getTime();

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (pending.current) void provider.cancelPairing(pending.current.confirmationId).catch(() => {});
    };
  }, [provider]);

  useEffect(() => {
    if (busy) return; // Esperar a que el campo deje de estar deshabilitado.
    if (preview) confirmationRef.current?.focus();
    else if (hadPreview.current) inputRef.current?.focus();
    hadPreview.current = !!preview;
  }, [preview, busy]);

  useEffect(() => { if (pairCode) setCode(pairCode); }, [pairCode]);

  useEffect(() => {
    if (!scanning) return;
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike };
    if (!W.BarcodeDetector) { setMsg({ kind: 'danger', text: 'Este navegador no puede leer QR. Escanéalo con la cámara del teléfono o escribe el código.' }); setScanning(false); return; }
    let disposed = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const det = new W.BarcodeDetector({ formats: ['qr_code'] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      if (disposed) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      if (videoRef.current) { videoRef.current.srcObject = s; void videoRef.current.play(); }
      timer = setInterval(async () => {
        if (!videoRef.current) return;
        const r = await det.detect(videoRef.current).catch(() => []);
        const raw = r[0]?.rawValue;
        if (raw && !disposed) {
          const m = /[?&]pair=([A-Za-z0-9-]+)/.exec(raw);
          setCode(normalizePairingCode(m ? m[1]! : raw));
          setScanning(false);
        }
      }, 400);
    }).catch(() => { setMsg({ kind: 'danger', text: 'No se pudo acceder a la cámara.' }); setScanning(false); });
    return () => { disposed = true; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [scanning]);

  const invalidMessage = () => setMsg({ kind: 'danger', text: 'Código inválido o expirado. Revisa el código que aparece en el televisor.' });
  const perform = async (action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMsg(null);
    try { await run(action); }
    finally { locked.current = false; if (active.current) setBusy(false); }
  };
  const identify = () => perform(async () => {
    setScanning(false);
    const result = await provider.previewPairing(code);
    if (!active.current) {
      if (result) await provider.cancelPairing(result.confirmationId);
      return;
    }
    pending.current = result;
    setPreview(result);
    if (!result) invalidMessage();
  });
  const claim = () => perform(async () => {
    if (!preview) return;
    const result = await provider.claimPairing(preview.confirmationId);
    pending.current = null;
    if (!active.current) return;
    setPreview(null);
    if (result === 'ok') {
      setMsg({ kind: 'ok', text: '¡Televisor vinculado! Ya muestra la información de la familia.' });
      setCode(''); setPairCode(null); toast('Televisor vinculado');
    } else invalidMessage();
  });
  const cancel = () => perform(async () => {
    if (preview) await provider.cancelPairing(preview.confirmationId);
    pending.current = null;
    if (!active.current) return;
    setPreview(null); setCode(''); setPairCode(null);
    setMsg({ kind: 'ok', text: 'Vinculación cancelada. No se autorizó el televisor.' });
  });
  const online = (iso?: string | null) => !!iso && Date.now() - Date.parse(iso) < 2 * 60_000;
  const tz = snapshot.family.timezone;

  return (
    <section className="panel" data-testid="tv-section">
      <h2>📺 Televisores</h2>
      {isAdmin ? (
        <>
          <p className="muted" style={{ margin: 0 }}>Abre FamilyHub en el televisor y escanea el QR o ingresa el código que aparece en pantalla.</p>
          <div className="row nowrap">
            <input ref={inputRef} className="input grow" value={code} disabled={busy || !!preview} aria-label="Código del televisor" onChange={(e) => setCode(normalizePairingCode(e.target.value))} placeholder="Código de 8 caracteres" maxLength={9} data-testid="pair-code-input" autoCapitalize="characters" />
            <button className="btn primary" onClick={() => void identify()} disabled={busy || !!preview || normalizePairingCode(code).length !== 8} data-testid="pair-submit">Identificar televisor</button>
          </div>
          <button className="btn small" disabled={busy || !!preview} onClick={() => setScanning(!scanning)}>{scanning ? 'Cancelar escaneo' : '📷 Escanear QR'}</button>
          {scanning && <video ref={videoRef} muted playsInline style={{ width: '100%', borderRadius: '0.8rem', background: '#000' }} />}
          {preview && (
            <section ref={confirmationRef} tabIndex={-1} role="dialog" onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); void cancel(); }
            }} aria-labelledby="pair-confirm-title" data-testid="pair-confirmation" className="panel">
              <h3 id="pair-confirm-title">¿Vincular este televisor?</h3>
              <dl>
                <dt>Televisor</dt><dd data-testid="pair-device-name">{preview.deviceName}</dd>
                <dt>Plataforma</dt><dd>{{ android_tv: 'Android TV', google_tv: 'Google TV', web_tv: 'Navegador web', other: 'Otra' }[preview.platform]}</dd>
                <dt>Código en pantalla</dt><dd>{formatPairingCode(preview.code)}</dd>
                <dt>Familia</dt><dd>{snapshot.family.name}</dd>
                <dt>Vence</dt><dd>{formatDate(preview.expiresAt, tz)} {formatTime(preview.expiresAt, tz)}</dd>
              </dl>
              <p>Comprueba que el nombre y el código coincidan con tu televisor. Al confirmar podrá mostrar la información compartida de esta familia.</p>
              {expired && <p role="alert">La solicitud expiró. Cancela e ingresa el nuevo código del televisor.</p>}
              <div className="row">
                <button className="btn" data-testid="pair-cancel" disabled={busy} onClick={() => void cancel()}>Cancelar</button>
                <button className="btn primary" data-testid="pair-confirm" disabled={busy || expired} onClick={() => void claim()}>Confirmar vinculación</button>
              </div>
            </section>
          )}
          {msg && <div role="status" className={`alert ${msg.kind}`} data-testid="pair-msg">{msg.text}</div>}
        </>
      ) : <p className="muted" style={{ margin: 0 }}>Sólo un administrador puede vincular o revocar televisores.</p>}
      <ul className="list">
        {snapshot.devices.length === 0 && <li className="muted">Ningún televisor vinculado.</li>}
        {snapshot.devices.map((d) => (
          <li key={d.id} data-testid="device-row">
            <span style={{ fontSize: '1.4rem' }}>📺</span>
            <div className="grow">
              <div className="title">{d.name}</div>
              <div className="sub">
                {d.revokedAt ? `Revocado el ${formatDate(d.revokedAt, tz)}` : online(d.lastSeenAt) ? '🟢 En línea' : d.lastSeenAt ? `Visto por última vez ${formatDate(d.lastSeenAt, tz)} ${formatTime(d.lastSeenAt, tz)}` : 'Sin conexión reciente'}
                {' · '}vinculado {formatDate(d.pairedAt, tz)}
              </div>
            </div>
            {isAdmin && !d.revokedAt && (
              <button className="btn danger small" data-testid="revoke-device" onClick={() => { if (confirm(`¿Revocar “${d.name}”? Dejará de mostrar información de inmediato.`)) void run(() => provider.revokeDevice(d.id), 'Televisor revocado'); }}>Revocar</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------------------ Integrantes
function MembersSection() {
  const { snapshot, actions, run, isAdmin, me } = useApp();
  const [edit, setEdit] = useState<Partial<Member> | null>(null);
  return (
    <section className="panel">
      <h2>👨‍👩‍👧 Integrantes {isAdmin && <button className="right btn small" onClick={() => setEdit({ displayName: '', color: MEMBER_COLORS[snapshot.members.length % MEMBER_COLORS.length], avatar: '🙂', role: 'child' })}>＋ Agregar</button>}</h2>
      <ul className="list">
        {snapshot.members.map((m) => (
          <li key={m.id}>
            <Avatar member={m} />
            <div className="grow"><div className="title">{m.displayName}</div><div className="sub">{ROLE_LABEL[m.role]}{m.userId ? ' · con cuenta' : ' · sin cuenta'}</div></div>
            {(isAdmin || m.id === me?.id) && <button className="btn ghost small" onClick={() => setEdit(m)}>Editar</button>}
          </li>
        ))}
      </ul>
      {isAdmin && <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Los integrantes sin cuenta (p. ej. niños pequeños) aparecen en la agenda y tareas, pero no inician sesión.</p>}
      {edit && (
        <div className="sheet-backdrop" onClick={() => setEdit(null)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            if (!edit.displayName?.trim()) return;
            if (await run(() => actions.saveMember({ ...edit, displayName: edit.displayName!.trim() } as Member), 'Integrante guardado')) setEdit(null);
          }}>
            <h2>{edit.id ? 'Editar integrante' : 'Nuevo integrante'}</h2>
            <label className="field">Nombre<input className="input" value={edit.displayName ?? ''} onChange={(e) => setEdit({ ...edit, displayName: e.target.value })} maxLength={40} autoFocus /></label>
            <MemberStyleFields color={edit.color ?? MEMBER_COLORS[0]!} setColor={(c) => setEdit({ ...edit, color: c })} avatar={edit.avatar ?? '🙂'} setAvatar={(a) => setEdit({ ...edit, avatar: a })} />
            {isAdmin && edit.role !== 'owner' && (
              <label className="field">Rol
                <select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as MemberRole })}>
                  <option value="admin">Administrador</option><option value="adult">Adulto</option><option value="child">Niño/a</option>
                </select>
              </label>
            )}
            <div className="row">
              {isAdmin && edit.id && edit.role !== 'owner' && edit.id !== me?.id && (
                <button type="button" className="btn danger" onClick={async () => { if (confirm('¿Quitar este integrante de la familia?') && await run(() => actions.saveMember({ ...(edit as Member), deletedAt: new Date().toISOString() }), 'Integrante quitado')) setEdit(null); }}>Quitar</button>
              )}
              <span className="grow" />
              <button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="btn primary">Guardar</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function InviteSection() {
  const { provider, run } = useApp();
  const [role, setRole] = useState<MemberRole>('adult');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState<string | null>(null);
  return (
    <section className="panel">
      <h2>✉️ Invitar a la familia</h2>
      <div className="grid-2">
        <label className="field">Rol<select className="input" value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
          <option value="adult">Adulto</option><option value="admin">Administrador</option><option value="child">Niño/a (con cuenta)</option></select></label>
        <label className="field">Correo (opcional)<input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      </div>
      <button className="btn" onClick={() => void run(async () => { const t = await provider.createInvitation(role, email || undefined); setLink(`${location.origin}/app?invite=${t}`); })}>Generar enlace de invitación</button>
      {link && (
        <div className="alert ok">
          <p style={{ marginTop: 0 }}>Comparte este enlace (válido 7 días, un solo uso). No se envía ningún correo automáticamente.</p>
          <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button className="btn small" style={{ marginTop: '0.4rem' }} onClick={() => void navigator.clipboard?.writeText(link)}>Copiar</button>
        </div>
      )}
    </section>
  );
}

function DashboardSection() {
  const { snapshot, provider, run } = useApp();
  const d = snapshot.dashboard;
  const save = (patch: Partial<typeof d>) => run(() => provider.upsert('dashboard', { ...d, ...patch }));
  const toggle = (w: WidgetId) => save({ widgets: d.widgets.includes(w) ? d.widgets.filter((x) => x !== w) : ALL_WIDGETS.map((x) => x.id).filter((x) => x === w || d.widgets.includes(x)) });
  return (
    <section className="panel">
      <h2>🖥️ Pantalla del televisor</h2>
      <label className="field">Tema
        <select className="input" value={d.theme} onChange={(e) => void save({ theme: e.target.value as typeof d.theme })} data-testid="dashboard-theme">
          <option value="auto">Automático (oscuro de 20:00 a 07:00)</option><option value="light">Claro</option><option value="dark">Oscuro</option>
        </select>
      </label>
      <div className="field">Módulos visibles
        <div className="row">{ALL_WIDGETS.filter((w) => w.id !== 'clock').map((w) => (
          <label key={w.id} className="check"><input type="checkbox" checked={d.widgets.includes(w.id)} onChange={() => void toggle(w.id)} /> {w.label}</label>
        ))}</div>
      </div>
      <label className="field">Marco fotográfico tras inactividad
        <select className="input" value={d.photoFrameIdleMinutes} onChange={(e) => void save({ photoFrameIdleMinutes: Number(e.target.value) })}>
          <option value={0}>Nunca</option><option value={5}>5 minutos</option><option value={10}>10 minutos</option><option value={30}>30 minutos</option><option value={60}>1 hora</option>
        </select>
      </label>
    </section>
  );
}

function PhotosSection() {
  const { snapshot, provider, run, canWrite } = useApp();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <section className="panel">
      <h2>🖼️ Fotos del marco {canWrite && <button className="right btn small" onClick={() => ref.current?.click()}>＋ Subir</button>}</h2>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" hidden multiple onChange={async (e) => {
        for (const f of Array.from(e.target.files ?? [])) { if (f.size > 10 * 1024 * 1024) continue; await run(() => provider.uploadPhoto(f, null)); }
        e.target.value = '';
      }} />
      {snapshot.photos.length === 0 && <p className="muted" style={{ margin: 0 }}>Aún no hay fotos. Se mostrarán en el televisor en modo marco fotográfico.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: '0.4rem' }}>
        {snapshot.photos.map((p) => (
          <div key={p.id} style={{ position: 'relative' }}>
            <img src={p.url} alt={p.caption ?? 'Foto'} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: '0.5rem' }} />
            {canWrite && <button className="btn small" style={{ position: 'absolute', top: 4, right: 4, minHeight: 0, padding: '0.1rem 0.4rem' }} aria-label="Eliminar foto" onClick={() => void run(() => provider.remove('photos', p.id))}>✕</button>}
          </div>
        ))}
      </div>
    </section>
  );
}

function FamilySettings() {
  const { snapshot, provider, run } = useApp();
  const f = snapshot.family;
  const [name, setName] = useState(f.name);
  const [city, setCity] = useState(f.city ?? '');
  return (
    <section className="panel">
      <h2>🏠 Datos de la familia</h2>
      <label className="field">Nombre<input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
      <label className="field">Ciudad (para el clima)
        <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>
          <option value="">Sin ubicación</option>
          {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
      </label>
      <button className="btn primary" onClick={() => {
        const c = CITIES.find((x) => x.name === city);
        void run(() => provider.upsert('family', { ...f, name: name.trim() || f.name, city: c?.name ?? null, latitude: c?.lat ?? null, longitude: c?.lon ?? null }), 'Datos guardados');
      }}>Guardar</button>
    </section>
  );
}
