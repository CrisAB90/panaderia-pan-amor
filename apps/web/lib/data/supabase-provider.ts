/**
 * Proveedor real: Supabase (PostgreSQL + Auth + Realtime + Storage).
 *
 * - Personas: correo y contraseña (Supabase Auth).
 * - Televisores: sesión ANÓNIMA de Supabase Auth (habilitar "Anonymous sign-ins" en el proyecto)
 *   vinculada a una familia con un código temporal reclamado por un administrador.
 * - Sincronización: postgres_changes filtrado por family_id; RLS decide qué recibe cada cliente.
 * - Reconexión: reintentos con espera exponencial; al reconectar se recarga todo (resync)
 *   y se envían los cambios pendientes del outbox.
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { normalizePairingCode, uuid, type Device, type FamilySnapshot, type MemberRole, type Photo } from '@familyhub/core';
import { BaseProvider, type OutboxOp } from './base-provider';
import { ProviderError, type ClientRole, type Collection, type DataProvider, type PairingPreview, type Session } from './provider';
import { applyUpsert } from './snapshot-ops';
import { readJSON, type KV } from './storage';

const TABLES: Record<Collection, string> = {
  family: 'families', members: 'family_members', calendars: 'calendars', events: 'events', lists: 'lists',
  listItems: 'list_items', chores: 'chores', choreCompletions: 'chore_completions', meals: 'meal_plans',
  dashboard: 'dashboard_configs', photos: 'photos',
};
const BY_TABLE = Object.fromEntries(Object.entries(TABLES).map(([k, v]) => [v, k as Collection]));
const READ_ONLY_FIELDS = new Set(['updatedAt', 'createdAt', 'url']);

const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function rowToRecord<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [toCamel(k), v])) as T;
}
export function recordToRow(rec: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(rec).filter(([k, v]) => !READ_ONLY_FIELDS.has(k) && v !== undefined).map(([k, v]) => [toSnake(k), v]));
}

export interface SupabaseProviderOptions { url: string; anonKey: string; kv: KV; role: ClientRole }

export class SupabaseProvider extends BaseProvider implements DataProvider {
  readonly mode = 'supabase' as const;
  readonly client: SupabaseClient;
  private channel: RealtimeChannel | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private familyId: string | null = null;
  private wasDisconnected = false;
  private stopped = false;
  private dashboardPersisted = false;

  constructor(opts: SupabaseProviderOptions) {
    super(opts.kv);
    this.client = createClient(opts.url, opts.anonKey, {
      // Sesión separada para TV y app: en un mismo navegador no deben compartir identidad.
      auth: { persistSession: true, autoRefreshToken: true, storageKey: `familyhub.auth.${opts.role}` },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }

  private get sessionCacheKey() { return `familyhub.session.supabase.${this.role}`; }

  async start(role: ClientRole) {
    this.role = role;
    this.stopped = false;
    this.loadOutbox();
    this.watchNetwork((online) => (online ? void this.reconnect() : this.goOffline()));
    this.client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void this.resolveSession();
    });
    if (role === 'tv') {
      this.timers.push(setInterval(() => void this.tvTick(), 3_000));
      this.timers.push(setInterval(() => void this.client.rpc('device_heartbeat'), 60_000));
    }
    // Las URL firmadas de fotos vencen en 1 h: refrescar antes.
    this.timers.push(setInterval(() => void this.reload(), 50 * 60_000));
    await this.resolveSession();
  }

  stop() {
    this.stopped = true;
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.retryTimer) clearTimeout(this.retryTimer);
    void this.channel?.unsubscribe();
    this.channel = null;
    this.unwatchNetwork();
  }

  setSimulatedOffline(offline: boolean) {
    this.simulatedOffline = offline;
    if (offline) { void this.channel?.unsubscribe(); this.channel = null; this.goOffline(); }
    else void this.reconnect();
  }

  // ------------------------------------------------------------------ sesión
  private async resolveSession() {
    if (!this.isOnline) { this.bootFromCache(); return; }
    try {
      const { data } = await this.client.auth.getSession();
      let user = data.session?.user ?? null;
      if (this.role === 'tv' && !user) {
        const res = await this.client.auth.signInAnonymously();
        if (res.error) throw new ProviderError(`No se pudo iniciar la sesión del televisor: ${res.error.message}. ¿Están habilitados los inicios de sesión anónimos en Supabase?`);
        user = res.data.user;
      }
      if (!user) { this.familyId = null; this.setSession({ kind: 'signed-out' }, null); return; }

      if (this.role === 'tv') { await this.resolveDevice(); return; }

      const { data: mem, error } = await this.client.from('family_members')
        .select('id, family_id, role').eq('user_id', user.id).is('deleted_at', null).order('created_at');
      if (error) throw error;
      const preferred = this.kv.get('familyhub.familyId');
      const m = mem?.find((x) => x.family_id === preferred) ?? mem?.[0];
      if (!m) { this.setSession({ kind: 'no-family', userId: user.id, email: user.email ?? null }, null); return; }
      this.kv.set('familyhub.familyId', m.family_id);
      await this.openFamily({ kind: 'member', familyId: m.family_id, memberId: m.id, role: m.role as MemberRole, userId: user.id, email: user.email ?? null });
    } catch (e) {
      if (this.bootFromCache()) return;
      this.setState({ session: { kind: 'signed-out' } }, { state: 'error', message: (e as Error).message });
    }
  }

  private async resolveDevice() {
    const { data: dev, error } = await this.client.from('devices').select('id, family_id, name, revoked_at').maybeSingle();
    if (error) throw error;
    if (dev && !dev.revoked_at) {
      if (this.familyId !== dev.family_id || this.state.session.kind !== 'device') {
        await this.openFamily({ kind: 'device', familyId: dev.family_id, deviceId: dev.id, deviceName: dev.name });
      }
      return;
    }
    if (this.state.session.kind === 'device') { this.clearCache(); this.closeFamily(); }
    const { data: p } = await this.client.from('device_pairings').select('code, expires_at, device_name')
      .is('claimed_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (p) this.setSession({ kind: 'pairing', code: p.code, expiresAt: p.expires_at, deviceName: p.device_name }, null);
    else this.setSession({ kind: 'signed-out' }, null);
  }

  /** TV: detecta la vinculación (o la revocación) aunque Realtime no esté disponible. */
  private async tvTick() {
    if (!this.isOnline || this.stopped) return;
    const k = this.state.session.kind;
    if (k === 'pairing' || k === 'signed-out' || (k === 'device' && Date.now() % 30_000 < 3_000)) {
      try { await this.resolveDevice(); } catch { /* se reintenta en el siguiente ciclo */ }
    }
  }

  private setSession(session: Session, snapshot: FamilySnapshot | null) {
    this.kv.set(this.sessionCacheKey, JSON.stringify(session));
    this.setState({ session, snapshot }, { state: 'online', fromCache: false, lastSyncedAt: new Date().toISOString() });
  }

  private bootFromCache(): boolean {
    const session = readJSON<Session>(this.kv, this.sessionCacheKey);
    const snapshot = this.loadCache();
    if (session && snapshot && (session.kind === 'member' || session.kind === 'device')) {
      this.familyId = session.familyId;
      this.setState({ session, snapshot }, { state: 'offline', fromCache: true, lastSyncedAt: snapshot.syncedAt, message: 'Sin conexión: mostrando la última información sincronizada.' });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ familia y realtime
  private async openFamily(session: Extract<Session, { kind: 'member' | 'device' }>) {
    this.familyId = session.familyId;
    const snapshot = await this.loadSnapshot(session.familyId, session.kind === 'member');
    this.kv.set(this.sessionCacheKey, JSON.stringify(session));
    this.setState({ session, snapshot }, { state: 'online', fromCache: false, lastSyncedAt: snapshot.syncedAt, message: undefined });
    this.subscribeRealtime(session.familyId);
    await this.flushOutbox();
  }

  private closeFamily() {
    void this.channel?.unsubscribe();
    this.channel = null;
    this.familyId = null;
  }

  private async loadSnapshot(familyId: string, isMember: boolean): Promise<FamilySnapshot> {
    const c = this.client;
    const q = (t: string) => c.from(t).select('*').eq('family_id', familyId).is('deleted_at', null);
    const [fam, members, calendars, events, lists, items, chores, comps, meals, dash, photos, devices] = await Promise.all([
      c.from('families').select('*').eq('id', familyId).single(),
      q('family_members').order('position'),
      q('calendars'),
      q('events'),
      q('lists').order('position'),
      q('list_items').order('position'),
      q('chores'),
      q('chore_completions'),
      q('meal_plans'),
      c.from('dashboard_configs').select('*').eq('family_id', familyId).is('device_id', null).maybeSingle(),
      q('photos').order('created_at', { ascending: false }).limit(100),
      isMember ? c.from('devices').select('id, family_id, name, platform, paired_at, last_seen_at, revoked_at').eq('family_id', familyId) : Promise.resolve({ data: [], error: null }),
    ]);
    for (const r of [fam, members, calendars, events, lists, items, chores, comps, meals, dash, photos, devices]) {
      if (r.error) throw new ProviderError(r.error.message, r.error.code);
    }
    this.dashboardPersisted = !!dash.data;
    const map = <T>(rows: unknown[] | null) => (rows ?? []).map((r) => rowToRecord<T>(r as Record<string, unknown>));
    return {
      family: rowToRecord(fam.data!),
      members: map(members.data), calendars: map(calendars.data), events: map(events.data),
      lists: map(lists.data), listItems: map(items.data), chores: map(chores.data),
      choreCompletions: map(comps.data), meals: map(meals.data),
      dashboard: dash.data ? rowToRecord(dash.data) : { id: uuid(), familyId, theme: 'auto', widgets: ['clock', 'weather', 'today', 'week', 'grocery', 'chores', 'meals'], photoFrameIdleMinutes: 10 },
      devices: map<Device>(devices.data),
      photos: await this.signPhotos(map<Photo & { storagePath: string }>(photos.data)),
      syncedAt: new Date().toISOString(),
    };
  }

  private async signPhotos(rows: (Photo & { storagePath: string })[]): Promise<Photo[]> {
    if (!rows.length) return [];
    const { data } = await this.client.storage.from('family-photos').createSignedUrls(rows.map((r) => r.storagePath), 3600);
    return rows.map((r, i) => ({ id: r.id, familyId: r.familyId, caption: r.caption, url: data?.[i]?.signedUrl ?? '' })).filter((p) => p.url);
  }

  private subscribeRealtime(familyId: string) {
    void this.channel?.unsubscribe();
    let ch = this.client.channel(`family:${familyId}`);
    for (const table of Object.values(TABLES)) {
      const filter = table === 'families' ? `id=eq.${familyId}` : `family_id=eq.${familyId}`;
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table, filter }, (payload) => {
        void this.applyRemote(table, payload.new as Record<string, unknown>);
      });
    }
    if (this.state.session.kind === 'member') {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: 'devices', filter: `family_id=eq.${familyId}` }, () => void this.reload());
    } else {
      ch = ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'devices' }, () => void this.resolveDevice());
    }
    this.channel = ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        this.retry = 0;
        if (this.wasDisconnected) { this.wasDisconnected = false; void this.reload(); }
        this.setState({}, { state: 'online', fromCache: false, message: undefined });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (this.stopped || this.simulatedOffline) return;
        this.wasDisconnected = true;
        this.setState({}, { state: 'offline', fromCache: true, message: 'Conexión en tiempo real interrumpida. Reintentando…' });
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect() {
    if (this.retryTimer) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.retry++) + Math.random() * 500;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.reconnect(); }, delay);
  }

  private async applyRemote(table: string, row: Record<string, unknown>) {
    const s = this.state.snapshot;
    const collection = BY_TABLE[table];
    if (!s || !collection || !row || !row.id) return;
    if (collection === 'dashboard' && row.device_id) return;
    let rec = rowToRecord<{ id: string } & Record<string, unknown>>(row);
    if (collection === 'photos' && !rec.deletedAt) {
      const [signed] = await this.signPhotos([rec as unknown as Photo & { storagePath: string }]);
      if (!signed) return;
      rec = signed as unknown as typeof rec;
    }
    this.setState({ snapshot: { ...applyUpsert(this.state.snapshot!, collection, rec), syncedAt: new Date().toISOString() } },
      { lastSyncedAt: new Date().toISOString() });
  }

  private async reload() {
    const s = this.state.session;
    if (!this.isOnline || (s.kind !== 'member' && s.kind !== 'device')) return;
    try {
      const snapshot = await this.loadSnapshot(s.familyId, s.kind === 'member');
      this.setState({ snapshot }, { state: 'online', fromCache: false, lastSyncedAt: snapshot.syncedAt });
    } catch (e) {
      this.setState({}, { message: `Error al sincronizar: ${(e as Error).message}` });
    }
  }

  private goOffline() {
    this.wasDisconnected = true;
    this.setState({}, { state: 'offline', fromCache: true, message: 'Sin conexión: mostrando la última información sincronizada.' });
  }

  private async reconnect() {
    if (!this.isOnline) return;
    this.setState({}, { state: 'connecting' });
    await this.flushOutbox();
    if (this.familyId && (this.state.session.kind === 'member' || this.state.session.kind === 'device')) {
      await this.reload();
      this.subscribeRealtime(this.familyId);
    } else {
      await this.resolveSession();
    }
  }

  // ------------------------------------------------------------------ escritura
  protected async send(op: OutboxOp) {
    const c = this.client;
    const fail = (error: { message: string; code?: string } | null) => {
      if (error) throw new ProviderError(error.code === '42501' ? 'No tienes permiso para este cambio.' : error.message, error.code);
    };
    if (op.op === 'upsert') {
      const row = recordToRow({ ...op.record, familyId: op.collection === 'family' ? undefined : this.familyId });
      const table = c.from(TABLES[op.collection]);
      if (op.isNew) {
        fail((await table.insert(row)).error);
        if (op.collection === 'dashboard') this.dashboardPersisted = true;
      } else {
        const { id, ...rest } = row;
        fail((await table.update(rest).eq('id', id as string)).error);
      }
    } else if (op.op === 'remove') {
      const { error } = await c.from(TABLES[op.collection]).update({ deleted_at: new Date().toISOString() }).eq('id', op.id);
      fail(error);
    } else if (op.op === 'toggleListItem') {
      const { error } = await c.rpc('device_toggle_list_item', { p_item: op.id, p_checked: op.checked });
      fail(error);
    } else if (op.op === 'setChoreDone') {
      const { error } = await c.rpc('device_complete_chore', { p_chore: op.choreId, p_date: op.date, p_member: op.memberId ?? null, p_done: op.done });
      fail(error);
    }
  }

  async upsert(collection: Collection, record: { id: string } & Record<string, unknown>) {
    const isNew = !this.exists(collection, record.id);
    try { await this.write({ op: 'upsert', collection, record, isNew }); }
    catch (e) { await this.reload(); throw e; }
  }
  private exists(collection: Collection, id: string): boolean {
    const s = this.state.snapshot;
    if (!s) return false;
    if (collection === 'family') return true;
    if (collection === 'dashboard') return s.dashboard.id === id && this.dashboardPersisted;
    const key = ({ members: 'members', calendars: 'calendars', events: 'events', lists: 'lists', listItems: 'listItems', chores: 'chores', choreCompletions: 'choreCompletions', meals: 'meals', photos: 'photos' } as const)[collection];
    return (s[key] as { id: string }[]).some((r) => r.id === id);
  }

  async remove(collection: Collection, id: string) {
    try { await this.write({ op: 'remove', collection, id }); }
    catch (e) { await this.reload(); throw e; }
  }
  async toggleListItem(id: string, checked: boolean) {
    const s = this.state.snapshot;
    if (s) this.setState({ snapshot: { ...s, listItems: s.listItems.map((i) => (i.id === id ? { ...i, checked } : i)) } });
    try { await this.write({ op: 'toggleListItem', id, checked }); } catch (e) { await this.reload(); throw e; }
  }
  async setChoreDone(choreId: string, date: string, done: boolean, memberId?: string | null) {
    const s = this.state.snapshot;
    if (s) {
      const others = s.choreCompletions.filter((x) => !(x.choreId === choreId && x.occurrenceDate === date));
      this.setState({ snapshot: { ...s, choreCompletions: done ? [...others, { id: uuid(), familyId: s.family.id, choreId, occurrenceDate: date, completedByMemberId: memberId ?? null, completedAt: new Date().toISOString() }] : others } });
    }
    try { await this.write({ op: 'setChoreDone', choreId, date, done, memberId }); } catch (e) { await this.reload(); throw e; }
  }

  async uploadPhoto(file: Blob, caption: string | null) {
    if (!this.familyId) throw new ProviderError('Sin familia activa');
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${this.familyId}/${uuid()}.${ext}`;
    const up = await this.client.storage.from('family-photos').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw new ProviderError(up.error.message);
    const { error } = await this.client.from('photos').insert({ family_id: this.familyId, storage_path: path, caption });
    if (error) throw new ProviderError(error.message);
    await this.reload();
  }

  // ------------------------------------------------------------------ cuentas
  async signInWithPassword(email: string, password: string) {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new ProviderError(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error.message);
    await this.resolveSession();
  }
  async signUp(email: string, password: string) {
    const { data, error } = await this.client.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/app` } });
    if (error) throw new ProviderError(error.message);
    await this.resolveSession();
    return { needsConfirmation: !data.session };
  }
  async signOut() {
    this.closeFamily();
    this.clearCache();
    this.kv.remove(this.sessionCacheKey);
    await this.client.auth.signOut();
    this.setState({ session: { kind: 'signed-out' }, snapshot: null });
  }
  async createFamily(name: string, displayName: string, color: string, avatar: string) {
    const { data, error } = await this.client.rpc('create_family', { p_name: name, p_display_name: displayName, p_color: color, p_avatar: avatar });
    if (error) throw new ProviderError(error.message);
    this.kv.set('familyhub.familyId', data as string);
    await this.resolveSession();
  }
  async createInvitation(role: MemberRole, email?: string) {
    if (!this.familyId) throw new ProviderError('Sin familia activa');
    const { data, error } = await this.client.rpc('create_invitation', { p_family: this.familyId, p_email: email ?? null, p_role: role });
    if (error) throw new ProviderError(error.code === '42501' ? 'Sólo un administrador puede invitar.' : error.message);
    return data as string;
  }
  async acceptInvitation(token: string, displayName: string, color: string, avatar: string) {
    const { data, error } = await this.client.rpc('accept_invitation', { p_token: token, p_display_name: displayName, p_color: color, p_avatar: avatar });
    if (error) throw new ProviderError(error.message.includes('invalid_or_expired') ? 'La invitación no es válida o ya expiró.' : error.message);
    this.kv.set('familyhub.familyId', data as string);
    await this.resolveSession();
  }

  // ------------------------------------------------------------------ televisores
  async startPairing(deviceName: string) {
    const { data, error } = await this.client.rpc('start_device_pairing', { p_device_name: deviceName, p_platform: 'web_tv' });
    if (error) throw new ProviderError(error.message.includes('rate_limited') ? 'Demasiadas solicitudes. Espera unos minutos.' : error.message);
    const row = (data as { code: string; expires_at: string }[])[0]!;
    this.setSession({ kind: 'pairing', code: row.code, expiresAt: row.expires_at, deviceName }, null);
  }
  private pairingAdmin(): string {
    const s = this.state.session;
    if (s.kind !== 'member' || !['owner', 'admin'].includes(s.role) || !this.familyId || s.familyId !== this.familyId) {
      throw new ProviderError('Sólo un administrador puede vincular televisores.', 'forbidden');
    }
    if (!this.isOnline) throw new ProviderError('Necesitas conexión para vincular televisores.', 'offline');
    return this.familyId;
  }
  private pairingError(error: { message: string; code?: string }) {
    return new ProviderError(error.message.includes('rate_limited') ? 'Demasiados intentos fallidos. Espera 15 minutos.'
      : error.code === '42501' ? 'Sólo un administrador puede vincular televisores.' : error.message, error.code);
  }
  async previewPairing(code: string): Promise<PairingPreview | null> {
    const family = this.pairingAdmin();
    const { data, error } = await this.client.rpc('preview_device_pairing', { p_code: normalizePairingCode(code), p_family: family });
    if (error) throw this.pairingError(error);
    const row = data?.[0];
    return row ? rowToRecord<PairingPreview>(row) : null;
  }
  async claimPairing(confirmationId: string): Promise<'ok' | 'invalid'> {
    const family = this.pairingAdmin();
    const { data, error } = await this.client.rpc('claim_device_pairing', { p_confirmation: confirmationId, p_family: family });
    if (error) throw this.pairingError(error);
    // El canje ya se confirmó en el servidor; un fallo de recarga no debe parecer un canje fallido.
    if (data) void this.reload().catch(() => {});
    return data ? 'ok' : 'invalid';
  }
  async cancelPairing(confirmationId: string) {
    const { error } = await this.client.rpc('cancel_device_pairing', { p_confirmation: confirmationId });
    if (error) throw this.pairingError(error);
  }
  async revokeDevice(deviceId: string) {
    const { error } = await this.client.rpc('revoke_device', { p_device: deviceId });
    if (error) throw new ProviderError(error.message);
    await this.reload();
  }
  async unpairThisDevice() {
    // Cerrar la sesión anónima: el televisor queda sin acceso y obtiene una identidad nueva.
    this.closeFamily();
    this.clearCache();
    await this.client.auth.signOut();
    await this.resolveSession();
  }

  async getAccessToken() {
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? null;
  }
  async logAiRequest(kind: string, summary: string, proposal: unknown, status: 'proposed' | 'confirmed' | 'rejected') {
    const s = this.state.session;
    if (s.kind !== 'member' || !s.userId) return;
    await this.client.from('ai_requests').insert({ family_id: s.familyId, user_id: s.userId, kind, input_summary: summary.slice(0, 500), proposal, status, provider: 'openai' });
  }
}
