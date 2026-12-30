/** Supabase completo, exclusivamente en el proyecto local desechable del runner. */
import { defineConfig } from '@playwright/test';
import { supabaseEnvironment } from './e2e/supabase-env';

const PORT = 3101;
const { url, key } = supabaseEnvironment();

export default defineConfig({
  testDir: './e2e',
  testMatch: /supabase\.spec\.ts$/,
  globalSetup: './e2e/supabase-setup.ts',
  workers: 1,
  retries: 0, // No ocultar carreras ni fallos intermitentes.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/supabase-results.json' }]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: 'es-CL', timezoneId: 'America/Santiago',
    serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' }, // No capturar JWT en trazas.
  webServer: {
    command: `npx next build && exec node ../../node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/tv`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, OPENAI_API_KEY: '', NEXT_PUBLIC_WEATHER_PROVIDER: 'none', NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: '.next-supabase' },
  },
});
