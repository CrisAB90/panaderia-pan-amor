import { describe, expect, it } from 'vitest';
import { supabaseEnvironment } from '../e2e/supabase-env';

const local = {
  E2E_SUPABASE_URL: 'http://127.0.0.1:55321', E2E_SUPABASE_ANON_KEY: 'local-public-test-key',
  E2E_SUPABASE_DB_URL: 'postgresql://postgres:local-test@127.0.0.1:55322/postgres',
  E2E_SUPABASE_ISOLATION_TOKEN: '10000000-0000-0000-0000-000000000001',
};
describe('destinos de las pruebas E2E que usan SQL privilegiado', () => {
  it('acepta los puertos reservados del proyecto desechable', () => {
    expect(supabaseEnvironment(local).url).toBe('http://127.0.0.1:55321');
  });
  it.each([
    { E2E_SUPABASE_URL: 'https://project.supabase.co' },
    { E2E_SUPABASE_DB_URL: 'postgresql://postgres:password@remote.example/postgres' },
    { E2E_SUPABASE_URL: 'http://127.0.0.1:54321' },
    { E2E_SUPABASE_DB_URL: 'postgresql://postgres:password@127.0.0.1:54322/postgres' },
    { E2E_SUPABASE_DB_URL: 'postgresql://postgres:password@127.0.0.1:55322/postgres?host=remote.example' },
    { E2E_SUPABASE_ISOLATION_TOKEN: '' },
    { E2E_SUPABASE_ANON_KEY: '' },
  ])('rechaza destinos remotos, proyectos habituales y configuración incompleta: %j', (change) => {
    expect(() => supabaseEnvironment({ ...local, ...change })).toThrow();
  });
});
