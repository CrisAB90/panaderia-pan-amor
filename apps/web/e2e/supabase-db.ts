import { execFileSync, spawn } from 'node:child_process';
import { supabaseEnvironment } from './supabase-env';

export function uuidSQL(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error('UUID inválido');
  return `'${value}'::uuid`;
}

function rawSQL(sql: string): string {
  try {
    return execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
      env: supabaseEnvironment().pg, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch { throw new Error('Falló psql en el entorno E2E local (sin registrar credenciales).'); }
}

export function assertIsolatedDatabase() {
  const { token } = supabaseEnvironment();
  if (rawSQL(`select token from private.familyhub_e2e_environment where token = ${uuidSQL(token)}`) !== token) {
    throw new Error('La base no tiene el marcador de aislamiento de esta ejecución.');
  }
  if (rawSQL("select to_regclass('auth.identities') is not null and exists (select 1 from information_schema.columns where table_schema='auth' and table_name='users' and column_name='raw_user_meta_data')") !== 't') {
    throw new Error('Se requiere Supabase Auth completo; el stub SQL no es un entorno E2E.');
  }
}

/** SQL privilegiado exclusivamente para fixtures, expiración y aserciones persistidas. */
export function sql(query: string): string {
  assertIsolatedDatabase();
  return rawSQL(query);
}

/** Mantiene un bloqueo real hasta observar las dos RPC esperando en PostgreSQL. */
export async function holdPairingLock(pairingId: string): Promise<() => Promise<void>> {
  assertIsolatedDatabase();
  const child = spawn('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    env: supabaseEnvironment().pg, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let released = false;
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error('No se pudo iniciar psql para el bloqueo.')));
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error('Falló la transacción de bloqueo E2E.')));
  });
  // Evita rechazos sin manejar si psql termina antes de la señal READY.
  void exited.catch(() => {});
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('No se obtuvo el bloqueo E2E.')), 10_000);
      let output = '';
      child.stdout.on('data', (data: Buffer) => {
        output += data.toString();
        if (output.includes('E2E_LOCK_READY')) { clearTimeout(timeout); resolve(); }
      });
      child.once('exit', () => { clearTimeout(timeout); reject(new Error('psql terminó antes del bloqueo.')); });
      child.once('error', () => { clearTimeout(timeout); reject(new Error('psql no disponible.')); });
      child.stdin.write(`begin; set local idle_in_transaction_session_timeout = '20s';\nselect id from public.device_pairings where id=${uuidSQL(pairingId)} for update;\n\\echo E2E_LOCK_READY\n`);
    });
  } catch (error) { child.kill(); throw error; }
  return async () => {
    if (released) return;
    released = true;
    child.stdin.end('commit;\n\\q\n');
    await exited;
  };
}
