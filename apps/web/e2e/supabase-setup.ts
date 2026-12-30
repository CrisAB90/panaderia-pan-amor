import { assertIsolatedDatabase } from './supabase-db';
import { supabaseEnvironment } from './supabase-env';

export default async function setup() {
  assertIsolatedDatabase();
  const { url, key } = supabaseEnvironment();
  for (const path of ['/auth/v1/health', '/rest/v1/']) {
    const response = await fetch(`${url}${path}`, { headers: { apikey: key }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Servicio Supabase local no disponible: ${path} (${response.status}).`);
  }
}
