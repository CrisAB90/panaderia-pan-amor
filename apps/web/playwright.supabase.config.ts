/**
 * Pruebas E2E contra un Supabase REAL (local con `supabase start` o un proyecto de pruebas).
 * Uso: E2E_SUPABASE_URL=http://127.0.0.1:54321 E2E_SUPABASE_ANON_KEY=... npx playwright test -c playwright.supabase.config.ts
 */
import { defineConfig } from '@playwright/test';

const PORT = 3101;
const url = process.env.E2E_SUPABASE_URL ?? '';
const key = process.env.E2E_SUPABASE_ANON_KEY ?? '';
if (!url || !key) throw new Error('Define E2E_SUPABASE_URL y E2E_SUPABASE_ANON_KEY');

export default defineConfig({
  testDir: './e2e',
  testMatch: /supabase\.spec\.ts/,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, locale: 'es-CL', timezoneId: 'America/Santiago' },
  webServer: {
    command: `npx next build --no-lint 2>/dev/null || npx next build; exec node ../../node_modules/next/dist/bin/next start -p ${PORT}`,
    url: `http://localhost:${PORT}/tv`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, OPENAI_API_KEY: '', NEXT_PUBLIC_WEATHER_PROVIDER: 'none', NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: '.next-supabase' },
  },
});
