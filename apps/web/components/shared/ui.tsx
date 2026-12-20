'use client';
import type { Member } from '@familyhub/core';
import { formatTime } from '@familyhub/core';
import type { ProviderMode, SyncStatus } from '@/lib/data/provider';

export function Avatar({ member, size }: { member?: Pick<Member, 'avatar' | 'color' | 'displayName'>; size?: string }) {
  if (!member) return null;
  return (
    <span className="avatar" title={member.displayName} style={{ background: member.color, fontSize: size }} aria-label={member.displayName}>
      {member.avatar}
    </span>
  );
}

export function Avatars({ ids, members }: { ids: string[]; members: Member[] }) {
  return (
    <span className="avatars">
      {ids.map((id) => <Avatar key={id} member={members.find((m) => m.id === id)} />)}
    </span>
  );
}

export function SyncBadge({ status, tz, mode }: { status: SyncStatus; tz: string; mode: ProviderMode }) {
  const when = status.lastSyncedAt ? formatTime(status.lastSyncedAt, tz) : '—';
  if (status.state === 'online') {
    return <span className="badge ok" data-testid="sync-status" data-state="online"><span className="dot" /> {mode === 'demo-local' ? 'Demo local' : 'Sincronizado'} · {when}{status.pendingWrites ? ` · ${status.pendingWrites} pendientes` : ''}</span>;
  }
  if (status.state === 'connecting') return <span className="badge" data-testid="sync-status" data-state="connecting"><span className="dot" /> Conectando…</span>;
  return (
    <span className="badge warn" data-testid="sync-status" data-state={status.state}>
      <span className="dot" /> Sin conexión · datos de las {when}{status.pendingWrites ? ` · ${status.pendingWrites} cambios por enviar` : ''}
    </span>
  );
}

export function DemoBanner({ mode }: { mode: ProviderMode }) {
  if (mode !== 'demo-local') return null;
  return (
    <div className="demo-banner" role="note">
      MODO DEMO LOCAL — datos ficticios guardados sólo en este navegador. Sincroniza ventanas del mismo navegador; para
      dispositivos reales configura Supabase.
    </div>
  );
}
