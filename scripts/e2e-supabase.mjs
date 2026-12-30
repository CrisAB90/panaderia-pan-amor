/** Crea y destruye SU propio proyecto local. Nunca enlaza ni reinicia proyectos existentes. */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) throw new Error(`No se pudo ejecutar ${command}; se necesita un entorno local con Docker, Supabase CLI, psql y Chromium de Playwright.`);
  return result.stdout;
}

let sandbox;
let startAttempted = false;
try {
  // Ninguna modificación de datos si faltan herramientas o el daemon de Docker.
  run('docker', ['info'], { stdio: 'pipe' });
  run('supabase', ['--version']);
  run('psql', ['--version']);
  sandbox = mkdtempSync(join(tmpdir(), 'familyhub-e2e-'));
  const token = randomUUID();
  const backend = join(sandbox, 'supabase');
  mkdirSync(backend);
  for (const directory of ['migrations', 'seed']) cpSync(join(root, 'supabase', directory), join(backend, directory), { recursive: true });
  // Mantiene la configuración de servicios del repositorio, con otros puertos y otro project_id.
  const original = readFileSync(join(root, 'supabase/config.jsonc'), 'utf8');
  if (!original.includes('"project_id": "familyhub"') || !original.includes('"port": 54321')
      || !original.includes('"port": 54322') || !original.includes('"enable_confirmations": false')) {
    throw new Error('Cambió la configuración base: revisar aislamiento y registro local antes de ejecutar.');
  }
  const config = original
    .replace('"project_id": "familyhub"', `"project_id": "familyhub-e2e-${token}"`)
    .replace(/\b543(\d{2})\b/g, '553$1')
    .replace('"anonymous_users": 30', '"anonymous_users": 1000')
    .replace('"sign_in_sign_ups": 30', '"sign_in_sign_ups": 1000');
  writeFileSync(join(backend, 'config.jsonc'), config);
  // Marcador inaccesible a clientes, sólo para certificar el destino de los fixtures.
  writeFileSync(join(backend, 'migrations/20261229235959_e2e_environment.sql'),
    `create table private.familyhub_e2e_environment(token uuid primary key);\nrevoke all on private.familyhub_e2e_environment from public,anon,authenticated;\ninsert into private.familyhub_e2e_environment values ('${token}');\n`);
  startAttempted = true;
  run('supabase', ['start', '--workdir', sandbox]);
  const status = JSON.parse(run('supabase', ['status', '--workdir', sandbox, '-o', 'json'], { stdio: ['ignore', 'pipe', 'inherit'] }));
  if (status.API_URL !== 'http://127.0.0.1:55321' || !status.ANON_KEY || !status.DB_URL) throw new Error('Supabase no devolvió los puertos locales reservados.');
  run('npm', ['exec', '-w', '@familyhub/web', '--', 'playwright', 'test', '-c', 'playwright.supabase.config.ts', ...process.argv.slice(2)], {
    env: { ...process.env, E2E_SUPABASE_URL: status.API_URL, E2E_SUPABASE_ANON_KEY: status.ANON_KEY,
      E2E_SUPABASE_DB_URL: status.DB_URL, E2E_SUPABASE_ISOLATION_TOKEN: token },
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (sandbox && startAttempted) {
    const stopped = spawnSync('supabase', ['stop', '--workdir', sandbox, '--no-backup'], { cwd: root, stdio: 'inherit' });
    if (stopped.error || stopped.status !== 0) {
      console.error(`No se pudo detener el proyecto E2E; conserva su configuración en ${sandbox}.`);
      process.exitCode = 1;
      sandbox = undefined; // Conservar el identificador exacto para limpieza manual.
    }
  }
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
}
