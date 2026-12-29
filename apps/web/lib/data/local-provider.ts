/**
 * MODO DEMO LOCAL — no es sincronización en la nube.
 *
 * Guarda una base de datos de ejemplo en el localStorage del navegador y notifica a las otras
 * ventanas del MISMO navegador mediante BroadcastChannel. Sirve para validar la experiencia
 * TV + celular sin credenciales. Para sincronizar dispositivos distintos (un televisor real y
 * un teléfono) se usa SupabaseProvider. Las reglas de permisos imitan las políticas RLS.
 */
import {
  pairingCode, normalizePairingCode, uuid,
  type Calendar, type CalendarEvent, type Chore, type ChoreCompletion, type DashboardConfig, type Device,
  type Family, type FamilySnapshot, type List, type ListItem, type MealPlan, type Member, type MemberRole, type Photo,
} from '@familyhub/core';
import { BaseProvider, type OutboxOp } from './base-provider';
import { createDemoDB } from './demo-seed';
import { COLLECTION_KEYS, ProviderError, type ClientRole, type Collection, type DataProvider, type PairingPreview, type Session } from './provider';
import { readJSON, type KV } from './storage';

export interface DemoDevice extends Device { deviceKey: string }
export interface DemoPairing { id: string; code: string; deviceKey: string; deviceName: string; expiresAt: string; claimedAt?: string | null }

export interface DemoDB {
  version: 1;
  rev: number;
  family: Family;
  members: Member[];
  calendars: Calendar[];
  events: CalendarEvent[];
  lists: List[];
  listItems: ListItem[];
  chores: Chore[];
  choreCompletions: ChoreCompletion[];
  meals: MealPlan[];
  dashboard: DashboardConfig;
  devices: DemoDevice[];
  photos: Photo[];
  pairings: DemoPairing[];
}

const DB_KEY = 'familyhub.demo.db.v1';
const DEVICE_KEY = 'familyhub.demo.deviceKey';
const MEMBER_KEY = 'familyhub.demo.memberId';
const CHANNEL = 'familyhub-demo';
const PAIRING_TTL_MS = 10 * 60 * 1000;

type Rec = { id: string } & Record<string, unknown>;

export interface LocalProviderOptions {
  kv: KV;               // persistente compartido (localStorage)
  sessionKV: KV;        // por pestaña (sessionStorage)
  channel?: { postMessage(m: unknown): void; onmessage: ((e: MessageEvent) => void) | null; close(): void } | null;
  now?: () => Date;
}

export class LocalDemoProvider extends BaseProvider implements DataProvider {
  readonly mode = 'demo-local' as const;
  private sessionKV: KV;
  private channel: LocalProviderOptions['channel'];
  private now: () => Date;
  private confirmations = new Map<string, PairingPreview & { memberId: string; familyId: string }>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private onStorage = (e: StorageEvent) => { if (e.key === DB_KEY) this.onRemoteChange(); };

  constructor(opts: LocalProviderOptions) {
    super(opts.kv);
    this.sessionKV = opts.sessionKV;
    this.now = opts.now ?? (() => new Date());
    this.channel = opts.channel !== undefined ? opts.channel
      : typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;
  }

  // ------------------------------------------------------------------ base de datos local
  private readDB(): DemoDB {
    let db = readJSON<DemoDB>(this.kv, DB_KEY);
    if (!db || db.version !== 1) {
      db = createDemoDB(this.now());
      this.kv.set(DB_KEY, JSON.stringify(db));
    }
    return db;
  }

  private writeDB(mutator: (db: DemoDB) => void) {
    const db = this.readDB();
    mutator(db);
    db.rev += 1;
    this.kv.set(DB_KEY, JSON.stringify(db));
    this.channel?.postMessage({ type: 'changed', rev: db.rev });
  }

  /** Reinicia la demo con datos de ejemplo nuevos. */
  resetDemo() {
    this.confirmations.clear();
    this.kv.remove(DB_KEY);
    this.clearCache();
    this.sessionKV.remove(MEMBER_KEY);
    this.readDB();
    this.channel?.postMessage({ type: 'changed', rev: -1 });
    void this.refresh();
  }

  private get deviceKey(): string {
    let k = this.kv.get(DEVICE_KEY);
    if (!k) { k = uuid(); this.kv.set(DEVICE_KEY, k); }
    return k;
  }

  // ------------------------------------------------------------------ ciclo de vida
  async start(role: ClientRole) {
    this.role = role;
    this.loadOutbox();
    if (this.channel) this.channel.onmessage = () => this.onRemoteChange();
    if (typeof window !== 'undefined') window.addEventListener('storage', this.onStorage);
    this.watchNetwork((online) => (online ? this.reconnect() : this.goOffline()));
    if (role === 'tv') {
      this.timers.push(setInterval(() => this.heartbeat(), 30_000));
    }
    await this.refresh();
    if (role === 'tv') this.heartbeat();
  }

  stop() {
    this.confirmations.clear();
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.channel) this.channel.onmessage = null;
    if (typeof window !== 'undefined') window.removeEventListener('storage', this.onStorage);
    this.unwatchNetwork();
  }

  setSimulatedOffline(offline: boolean) {
    this.simulatedOffline = offline;
    if (offline) this.goOffline(); else void this.reconnect();
  }

  private onRemoteChange() {
    if (!this.isOnline) return; // sin red: no llegan cambios
    void this.refresh();
  }

  private goOffline() {
    const snapshot = this.state.snapshot ?? this.loadCache();
    // Arranque sin red: la sesión se conoce localmente; los datos vienen de la última copia sincronizada.
    const session = this.state.session.kind === 'loading' ? this.computeSession(this.readDB()) : this.state.session;
    this.setState({ session, snapshot }, { state: 'offline', fromCache: true, message: 'Sin conexión: mostrando la última información sincronizada.' });
  }

  private async reconnect() {
    this.setState({}, { state: 'connecting' });
    await this.flushOutbox();
    await this.refresh();
  }

  /** Recalcula sesión e instantánea a partir de la base local. */
  private async refresh() {
    if (!this.isOnline) { this.goOffline(); return; }
    const db = this.readDB();
    const session = this.computeSession(db);
    let snapshot: FamilySnapshot | null = null;
    if (session.kind === 'member' || session.kind === 'device') snapshot = this.buildSnapshot(db, session);
    if (session.kind !== 'member' && session.kind !== 'device' && this.state.session.kind === 'device') this.clearCache();
    this.setState({ session, snapshot }, {
      state: 'online', lastSyncedAt: this.now().toISOString(), fromCache: false, message: undefined,
    });
  }

  private computeSession(db: DemoDB): Session {
    if (this.role === 'tv') {
      const key = this.deviceKey;
      const dev = db.devices.find((d) => d.deviceKey === key && !d.revokedAt);
      if (dev) return { kind: 'device', familyId: dev.familyId, deviceId: dev.id, deviceName: dev.name };
      const p = db.pairings.find((x) => x.id && x.deviceKey === key && !x.claimedAt && Date.parse(x.expiresAt) > this.now().getTime());
      if (p) return { kind: 'pairing', code: p.code, expiresAt: p.expiresAt, deviceName: p.deviceName };
      return { kind: 'signed-out' };
    }
    const memberId = this.sessionKV.get(MEMBER_KEY);
    const m = db.members.find((x) => x.id === memberId && !x.deletedAt);
    if (!m) return { kind: 'signed-out' };
    return { kind: 'member', familyId: m.familyId, memberId: m.id, role: m.role, userId: null, email: null };
  }

  /** Filtra igual que RLS: calendarios privados sólo para su dueño; nunca en el TV. */
  private buildSnapshot(db: DemoDB, session: Extract<Session, { kind: 'member' | 'device' }>): FamilySnapshot {
    const me = session.kind === 'member' ? session.memberId : null;
    const calendars = db.calendars.filter((c) => !c.deletedAt && (c.visibility === 'family' || (me && c.ownerMemberId === me)));
    const calIds = new Set(calendars.map((c) => c.id));
    const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);
    return {
      family: db.family,
      members: live(db.members).sort((a, b) => a.position - b.position),
      calendars,
      events: live(db.events).filter((e) => calIds.has(e.calendarId)),
      lists: live(db.lists),
      listItems: live(db.listItems),
      chores: live(db.chores),
      choreCompletions: live(db.choreCompletions),
      meals: live(db.meals),
      dashboard: db.dashboard,
      devices: session.kind === 'member' ? db.devices.map(({ deviceKey: _k, ...d }) => d) : [],
      photos: live(db.photos),
      syncedAt: this.now().toISOString(),
    };
  }

  private heartbeat() {
    if (this.state.session.kind !== 'device' || !this.isOnline) return;
    const key = this.deviceKey;
    this.writeDB((db) => {
      const d = db.devices.find((x) => x.deviceKey === key);
      if (d) d.lastSeenAt = this.now().toISOString();
    });
  }

  // ------------------------------------------------------------------ permisos (como RLS)
  private role_(): MemberRole | 'device' | null {
    const s = this.state.session;
    if (s.kind === 'member') return s.role;
    if (s.kind === 'device') return 'device';
    return null;
  }

  private assertCan(op: OutboxOp) {
    const r = this.role_();
    if (!r) throw new ProviderError('Sesión no iniciada', 'not_authenticated');
    if (op.op === 'toggleListItem' || op.op === 'setChoreDone') return;
    if (r === 'device') throw new ProviderError('El televisor sólo puede marcar ítems y tareas', 'forbidden');
    const collection = op.collection;
    if (r === 'child' && collection !== 'listItems' && collection !== 'choreCompletions') {
      throw new ProviderError('Los perfiles infantiles sólo pueden editar listas y tareas', 'forbidden');
    }
    const adminOnly: Collection[] = ['family', 'dashboard', 'members'];
    if (adminOnly.includes(collection) && r !== 'owner' && r !== 'admin') {
      throw new ProviderError('Sólo un administrador puede hacer este cambio', 'forbidden');
    }
  }

  protected async send(op: OutboxOp) {
    this.assertCan(op);
    const stamp = this.now().toISOString();
    const memberId = this.state.session.kind === 'member' ? this.state.session.memberId : null;
    this.writeDB((db) => {
      if (op.op === 'upsert') {
        if (op.collection === 'family') { db.family = { ...db.family, ...op.record } as Family; return; }
        if (op.collection === 'dashboard') { db.dashboard = { ...db.dashboard, ...op.record } as DashboardConfig; return; }
        const arr = db[COLLECTION_KEYS[op.collection] as keyof DemoDB] as unknown as Rec[];
        const i = arr.findIndex((x) => x.id === op.record.id);
        const rec = { ...op.record, familyId: db.family.id, updatedAt: stamp };
        if (i >= 0) arr[i] = { ...arr[i]!, ...rec }; else arr.push(rec);
      } else if (op.op === 'remove') {
        if (op.collection === 'family' || op.collection === 'dashboard') return;
        const arr = db[COLLECTION_KEYS[op.collection] as keyof DemoDB] as unknown as Rec[];
        const r = arr.find((x) => x.id === op.id);
        if (r) { r.deletedAt = stamp; r.updatedAt = stamp; }
      } else if (op.op === 'toggleListItem') {
        const it = db.listItems.find((x) => x.id === op.id);
        if (it) { it.checked = op.checked; it.checkedByMemberId = memberId; it.updatedAt = stamp; }
      } else if (op.op === 'setChoreDone') {
        const ex = db.choreCompletions.find((c) => c.choreId === op.choreId && c.occurrenceDate === op.date);
        if (ex) { ex.deletedAt = op.done ? null : stamp; ex.completedByMemberId = op.memberId ?? memberId; ex.completedAt = stamp; }
        else if (op.done) {
          db.choreCompletions.push({ id: uuid(), familyId: db.family.id, choreId: op.choreId, occurrenceDate: op.date, completedByMemberId: op.memberId ?? memberId, completedAt: stamp });
        }
      }
    });
    await this.refresh();
  }

  // ------------------------------------------------------------------ API de datos
  async upsert(collection: Collection, record: Rec) {
    const op: OutboxOp = { op: 'upsert', collection, record };
    this.assertCan(op);
    return this.write(op);
  }
  async remove(collection: Collection, id: string) {
    const op: OutboxOp = { op: 'remove', collection, id };
    this.assertCan(op);
    return this.write(op);
  }
  async toggleListItem(id: string, checked: boolean) {
    const s = this.state.snapshot;
    if (s) this.setState({ snapshot: { ...s, listItems: s.listItems.map((i) => (i.id === id ? { ...i, checked } : i)) } });
    return this.write({ op: 'toggleListItem', id, checked });
  }
  async setChoreDone(choreId: string, date: string, done: boolean, memberId?: string | null) {
    const s = this.state.snapshot;
    if (s) {
      const others = s.choreCompletions.filter((c) => !(c.choreId === choreId && c.occurrenceDate === date));
      const next = done ? [...others, { id: uuid(), familyId: s.family.id, choreId, occurrenceDate: date, completedByMemberId: memberId ?? null, completedAt: this.now().toISOString() }] : others;
      this.setState({ snapshot: { ...s, choreCompletions: next } });
    }
    return this.write({ op: 'setChoreDone', choreId, date, done, memberId });
  }

  async uploadPhoto(file: Blob, caption: string | null) {
    const db = this.readDB();
    if (db.photos.filter((p) => !p.deletedAt).length >= 12) {
      throw new ProviderError('El modo demo guarda hasta 12 fotos (límite del almacenamiento del navegador).', 'limit');
    }
    const url = await resizeToDataUrl(file, 1280);
    await this.upsert('photos', { id: uuid(), familyId: db.family.id, url, caption });
  }

  // ------------------------------------------------------------------ sesiones demo
  listDemoMembers(): Member[] {
    return this.readDB().members.filter((m) => !m.deletedAt).sort((a, b) => a.position - b.position);
  }
  async signInDemo(memberId: string) {
    this.confirmations.clear();
    this.sessionKV.set(MEMBER_KEY, memberId);
    await this.refresh();
  }
  async signOut() {
    this.confirmations.clear();
    this.sessionKV.remove(MEMBER_KEY);
    this.clearCache();
    await this.refresh();
  }
  async createFamily() { throw new ProviderError('En modo demo ya existe una familia de ejemplo. Usa "Reiniciar demo".'); }
  async createInvitation(): Promise<string> {
    throw new ProviderError('Las invitaciones por enlace requieren el modo nube (Supabase). En la demo puedes agregar integrantes directamente.', 'requires_supabase');
  }
  async acceptInvitation() { throw new ProviderError('Las invitaciones requieren el modo nube (Supabase).', 'requires_supabase'); }

  // ------------------------------------------------------------------ vinculación de TV
  async startPairing(deviceName: string) {
    const key = this.deviceKey;
    const code = pairingCode();
    this.writeDB((db) => {
      db.pairings = db.pairings.filter((p) => p.deviceKey !== key && Date.parse(p.expiresAt) > this.now().getTime());
      db.pairings.push({ id: uuid(), code, deviceKey: key, deviceName, expiresAt: new Date(this.now().getTime() + PAIRING_TTL_MS).toISOString() });
    });
    await this.refresh();
  }

  private pairingAdmin() {
    if (!this.isOnline) throw new ProviderError('Necesitas conexión para vincular televisores.', 'offline');
    const db = this.readDB();
    const member = this.role === 'app'
      ? db.members.find((m) => m.id === this.sessionKV.get(MEMBER_KEY) && !m.deletedAt && m.familyId === db.family.id)
      : null;
    if (!member || !['owner', 'admin'].includes(member.role)) {
      throw new ProviderError('Sólo un administrador de la familia puede vincular televisores.', 'forbidden');
    }
    return { member, db };
  }

  async previewPairing(input: string): Promise<PairingPreview | null> {
    const { member, db } = this.pairingAdmin();
    const code = normalizePairingCode(input);
    const p = db.pairings.find((x) => x.id && x.code === code && !x.claimedAt && Date.parse(x.expiresAt) > this.now().getTime());
    if (!p) return null;
    // Sustituye confirmaciones anteriores para esta solicitud, sin consumir el QR.
    for (const [id, c] of this.confirmations) {
      if (c.pairingId === p.id || Date.parse(c.expiresAt) <= this.now().getTime()) this.confirmations.delete(id);
    }
    const preview: PairingPreview = {
      confirmationId: uuid(), pairingId: p.id, code: p.code,
      deviceName: p.deviceName, platform: 'web_tv', expiresAt: p.expiresAt,
    };
    this.confirmations.set(preview.confirmationId, { ...preview, memberId: member.id, familyId: member.familyId });
    return preview;
  }

  async cancelPairing(confirmationId: string) {
    this.confirmations.delete(confirmationId);
  }

  async claimPairing(confirmationId: string): Promise<'ok' | 'invalid'> {
    const { member } = this.pairingAdmin();
    const confirmation = this.confirmations.get(confirmationId);
    this.confirmations.delete(confirmationId);
    if (!confirmation || confirmation.memberId !== member.id || confirmation.familyId !== member.familyId ||
        Date.parse(confirmation.expiresAt) <= this.now().getTime()) return 'invalid';
    let ok = false;
    this.writeDB((db) => {
      const p = db.pairings.find((x) => x.id === confirmation.pairingId && !x.claimedAt && Date.parse(x.expiresAt) > this.now().getTime());
      if (!p || p.deviceName !== confirmation.deviceName) return;
      ok = true;
      p.claimedAt = this.now().toISOString();
      const existing = db.devices.find((d) => d.deviceKey === p.deviceKey);
      if (existing) Object.assign(existing, { revokedAt: null, pairedAt: p.claimedAt, name: p.deviceName, familyId: db.family.id });
      else db.devices.push({ id: uuid(), familyId: db.family.id, deviceKey: p.deviceKey, name: p.deviceName, platform: 'web_tv', pairedAt: p.claimedAt, lastSeenAt: null, revokedAt: null });
    });
    await this.refresh();
    return ok ? 'ok' : 'invalid';
  }

  async revokeDevice(deviceId: string) {
    const s = this.state.session;
    if (s.kind !== 'member' || (s.role !== 'owner' && s.role !== 'admin')) throw new ProviderError('Sólo un administrador puede revocar televisores.', 'forbidden');
    this.writeDB((db) => {
      const d = db.devices.find((x) => x.id === deviceId);
      if (d) d.revokedAt = this.now().toISOString();
    });
    await this.refresh();
  }

  async unpairThisDevice() {
    const key = this.deviceKey;
    this.writeDB((db) => {
      const d = db.devices.find((x) => x.deviceKey === key);
      if (d) d.revokedAt = this.now().toISOString();
    });
    this.clearCache();
    await this.refresh();
  }

  async getAccessToken() { return null; }
  async logAiRequest() { /* el modo demo no guarda auditoría */ }
}

async function resizeToDataUrl(file: Blob, maxSide: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}
