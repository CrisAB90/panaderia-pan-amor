'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { config, isSupabaseConfigured } from '../config';
import { LocalDemoProvider } from './local-provider';
import type { ClientRole, DataProvider, ProviderState } from './provider';
import { browserKV } from './storage';
import { SupabaseProvider } from './supabase-provider';

export * from './provider';

let singleton: DataProvider | null = null;

/** Crea el proveedor según la configuración: Supabase si hay credenciales; si no, demo local. */
export function getProvider(role: ClientRole): DataProvider {
  if (singleton) return singleton;
  singleton = isSupabaseConfigured()
    ? new SupabaseProvider({ url: config.supabaseUrl, anonKey: config.supabaseAnonKey, kv: browserKV('local'), role })
    : new LocalDemoProvider({ kv: browserKV('local'), sessionKV: browserKV('session') });
  return singleton;
}

const SERVER_STATE: ProviderState = {
  session: { kind: 'loading' }, snapshot: null,
  status: { state: 'connecting', lastSyncedAt: null, pendingWrites: 0, fromCache: false },
};

/** Hook principal: arranca el proveedor para el rol (tv/app) y expone su estado reactivo. */
export function useFamilyData(role: ClientRole): ProviderState & { provider: DataProvider } {
  const provider = useMemo(() => (typeof window === 'undefined' ? null : getProvider(role)), [role]);
  useEffect(() => {
    if (!provider) return;
    void provider.start(role);
    return () => provider.stop();
  }, [provider, role]);
  const state = useSyncExternalStore(
    (cb) => provider?.subscribe(cb) ?? (() => {}),
    () => provider?.getState() ?? SERVER_STATE,
    () => SERVER_STATE,
  );
  return { ...state, provider: provider! };
}
