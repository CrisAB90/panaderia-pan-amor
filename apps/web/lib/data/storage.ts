/** Almacenamiento clave-valor inyectable (localStorage en el navegador, memoria en pruebas). */
export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export function browserKV(kind: 'local' | 'session' = 'local'): KV {
  const store = () => (kind === 'local' ? window.localStorage : window.sessionStorage);
  return {
    get: (k) => { try { return store().getItem(k); } catch { return null; } },
    set: (k, v) => { try { store().setItem(k, v); } catch (e) { console.warn('[FamilyHub] almacenamiento lleno o bloqueado', e); } },
    remove: (k) => { try { store().removeItem(k); } catch { /* ignorar */ } },
  };
}

export function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
}

export function readJSON<T>(kv: KV, key: string): T | null {
  const raw = kv.get(key);
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}
