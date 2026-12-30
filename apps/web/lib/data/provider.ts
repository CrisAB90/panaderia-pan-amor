import type { DevicePlatform, FamilySnapshot, Member, MemberRole } from '@familyhub/core';

/** Colecciones sincronizadas (nombres del dominio; el adaptador de Supabase las traduce a tablas). */
export type Collection =
  | 'family' | 'members' | 'calendars' | 'events' | 'lists' | 'listItems'
  | 'chores' | 'choreCompletions' | 'meals' | 'dashboard' | 'photos';

export const COLLECTION_KEYS: Record<Exclude<Collection, 'family' | 'dashboard'>, keyof FamilySnapshot> = {
  members: 'members', calendars: 'calendars', events: 'events', lists: 'lists', listItems: 'listItems',
  chores: 'chores', choreCompletions: 'choreCompletions', meals: 'meals', photos: 'photos',
};

export type ConnectionState = 'connecting' | 'online' | 'offline' | 'error';

export interface SyncStatus {
  state: ConnectionState;
  lastSyncedAt: string | null;
  pendingWrites: number;
  message?: string;
  /** true cuando lo mostrado proviene de la copia local guardada (sin conexión). */
  fromCache: boolean;
}

export type Session =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'no-family'; userId: string; email: string | null }
  | { kind: 'member'; familyId: string; memberId: string; role: MemberRole; userId: string | null; email: string | null }
  | { kind: 'pairing'; code: string; expiresAt: string; deviceName: string }
  | { kind: 'device'; familyId: string; deviceId: string; deviceName: string };

export interface ProviderState {
  session: Session;
  snapshot: FamilySnapshot | null;
  status: SyncStatus;
}

export type ProviderMode = 'demo-local' | 'supabase';
export type ClientRole = 'tv' | 'app';

/** Identidad informativa; confirmationId es temporal, ligado a sesión y familia. */
export interface PairingPreview {
  confirmationId: string;
  pairingId: string;
  code: string;
  deviceName: string;
  platform: DevicePlatform;
  expiresAt: string;
}

export interface DataProvider {
  readonly mode: ProviderMode;
  getState(): ProviderState;
  subscribe(listener: () => void): () => void;
  start(role: ClientRole): Promise<void>;
  stop(): void;

  // Autenticación de personas
  listDemoMembers?(): Member[];
  signInDemo?(memberId: string): Promise<void>;
  signInWithPassword?(email: string, password: string): Promise<void>;
  signUp?(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signOut(): Promise<void>;
  createFamily(name: string, displayName: string, color: string, avatar: string): Promise<void>;
  createInvitation(role: MemberRole, email?: string): Promise<string>;
  acceptInvitation(token: string, displayName: string, color: string, avatar: string): Promise<void>;

  // Televisores
  startPairing(deviceName: string): Promise<void>;
  previewPairing(code: string): Promise<PairingPreview | null>;
  claimPairing(confirmationId: string): Promise<'ok' | 'invalid'>;
  cancelPairing(confirmationId: string): Promise<void>;
  revokeDevice(deviceId: string): Promise<void>;
  unpairThisDevice(): Promise<void>;

  // Datos
  upsert(collection: Collection, record: { id: string } & Record<string, unknown>): Promise<void>;
  remove(collection: Collection, id: string): Promise<void>;
  toggleListItem(id: string, checked: boolean): Promise<void>;
  setChoreDone(choreId: string, date: string, done: boolean, memberId?: string | null): Promise<void>;
  uploadPhoto(file: Blob, caption: string | null): Promise<void>;

  /** Token de acceso para llamar a rutas de servidor (asistente IA). */
  getAccessToken(): Promise<string | null>;
  logAiRequest(kind: string, summary: string, proposal: unknown, status: 'proposed' | 'confirmed' | 'rejected'): Promise<void>;

  /** Herramienta de prueba: simula pérdida de red en esta ventana. */
  setSimulatedOffline(offline: boolean): void;
}

export class ProviderError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}
