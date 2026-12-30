/** Sólo el proyecto local desechable creado por scripts/e2e-supabase.mjs. */
export function supabaseEnvironment(env: Record<string, string | undefined> = process.env) {
  const api = new URL(env.E2E_SUPABASE_URL || 'http://invalid');
  const db = new URL(env.E2E_SUPABASE_DB_URL || 'postgresql://invalid');
  const token = env.E2E_SUPABASE_ISOLATION_TOKEN || '';
  if (api.protocol !== 'http:' || api.hostname !== '127.0.0.1' || api.port !== '55321'
      || api.username || api.password || api.pathname !== '/' || api.search || api.hash
      || !['postgres:', 'postgresql:'].includes(db.protocol) || db.hostname !== '127.0.0.1'
      || db.port !== '55322' || db.pathname !== '/postgres' || db.search || db.hash
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(token) || !env.E2E_SUPABASE_ANON_KEY) {
    throw new Error('E2E Supabase requiere el entorno local desechable de npm run test:e2e:supabase. No se admiten destinos remotos.');
  }
  return { url: api.origin, key: env.E2E_SUPABASE_ANON_KEY, token,
    pg: { ...process.env, PGHOST: db.hostname, PGHOSTADDR: db.hostname, PGPORT: db.port, PGDATABASE: 'postgres',
      PGUSER: decodeURIComponent(db.username), PGPASSWORD: decodeURIComponent(db.password),
      PGCONNECT_TIMEOUT: '5', PGAPPNAME: 'familyhub-e2e', PGSERVICE: '', PGSERVICEFILE: '', PGOPTIONS: '' } };
}
