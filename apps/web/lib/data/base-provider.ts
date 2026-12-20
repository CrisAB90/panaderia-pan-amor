import type { FamilySnapshot } from '@familyhub/core';
import type { ClientRole, Collection, ProviderMode, ProviderState, SyncStatus } from './provider';
import { applyRemove, applyUpsert } from './snapshot-ops';
import { readJSON, type KV } from './storage';

export type OutboxOp =
  | { op: 'upsert'; collection: Collection; record: { id: string } & Record<string, unknown>; isNew?: boolean }
  | { op: 'remove'; collection: Collection; id: string }
  | { op: 'toggleListItem'; id: string; checked: boolean }
  | { op: 'setChoreDone'; choreId: string; date: string; done: boolean; memberId?: string | null };

/**
 * Comportamiento común: suscriptores, copia local para uso sin conexión, cola de escrituras
 * pendientes (outbox) que se envía al recuperar la conexión, y detección de red.
 */
export abstract class BaseProvider {
  abstract readonly mode: ProviderMode;
  protected role: ClientRole = 'app';
  protected state: ProviderState = {
    session: { kind: 'loading' },
    snapshot: null,
    status: { state: 'connecting', lastSyncedAt: null, pendingWrites: 0, fromCache: false },
  };
  private listeners = new Set<() => void>();
  protected simulatedOffline = false;
  protected outbox: OutboxOp[] = [];
  private flushing = false;
  private netHandlers: (() => void)[] = [];

  constructor(protected kv: KV) {}

  getState(): ProviderState { return this.state; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected emit() { for (const l of this.listeners) l(); }

  protected setState(patch: Partial<ProviderState>, status?: Partial<SyncStatus>) {
    this.state = {
      ...this.state, ...patch,
      status: { ...this.state.status, ...(patch.status ?? {}), ...(status ?? {}), pendingWrites: this.outbox.length },
    };
    if (patch.snapshot) this.kv.set(this.cacheKey, JSON.stringify(patch.snapshot));
    this.emit();
  }

  protected get cacheKey() { return `familyhub.cache.${this.mode}.${this.role}`; }
  protected get outboxKey() { return `familyhub.outbox.${this.mode}.${this.role}`; }

  protected loadCache(): FamilySnapshot | null { return readJSON<FamilySnapshot>(this.kv, this.cacheKey); }
  protected clearCache() { this.kv.remove(this.cacheKey); this.kv.remove(this.outboxKey); this.outbox = []; }

  get isOnline(): boolean {
    if (this.simulatedOffline) return false;
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  }

  protected watchNetwork(onChange: (online: boolean) => void) {
    if (typeof window === 'undefined') return;
    const on = () => onChange(this.isOnline);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    this.netHandlers.push(() => { window.removeEventListener('online', on); window.removeEventListener('offline', on); });
  }

  protected unwatchNetwork() { this.netHandlers.forEach((f) => f()); this.netHandlers = []; }

  /** Aplica de inmediato en pantalla (optimista) y envía o encola. */
  protected async write(op: OutboxOp) {
    const s = this.state.snapshot;
    if (s) {
      if (op.op === 'upsert') this.setState({ snapshot: applyUpsert(s, op.collection, op.record) });
      else if (op.op === 'remove') this.setState({ snapshot: applyRemove(s, op.collection, op.id) });
    }
    if (!this.isOnline) {
      this.outbox.push(op);
      this.kv.set(this.outboxKey, JSON.stringify(this.outbox));
      this.setState({}, { message: 'Cambio guardado; se enviará al recuperar la conexión.' });
      return;
    }
    await this.send(op);
  }

  protected loadOutbox() { this.outbox = readJSON<OutboxOp[]>(this.kv, this.outboxKey) ?? []; }

  protected async flushOutbox() {
    if (this.flushing || !this.outbox.length || !this.isOnline) return;
    this.flushing = true;
    try {
      while (this.outbox.length && this.isOnline) {
        const op = this.outbox[0]!;
        await this.send(op);
        this.outbox.shift();
        this.kv.set(this.outboxKey, JSON.stringify(this.outbox));
      }
    } catch (e) {
      this.setState({}, { message: `No se pudo enviar un cambio pendiente: ${(e as Error).message}` });
    } finally {
      this.flushing = false;
      this.setState({});
    }
  }

  /** Envía una operación al origen de datos (sin tocar la instantánea local). */
  protected abstract send(op: OutboxOp): Promise<void>;
}
