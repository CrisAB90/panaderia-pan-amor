import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3100);
export default defineConfig({
  testDir: './e2e',
  testIgnore: /supabase\.spec\.ts$/, // incluye pairing.supabase.spec.ts; requiere el runner aislado
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
    // El clima es una integración externa: se bloquea en las pruebas para no depender de la red.
    serviceWorkers: 'block',
  },
  webServer: {
    command: `npx next build && exec node ../../node_modules/next/dist/bin/next start -p ${PORT}`,
    url: `http://localhost:${PORT}/tv`,
    reuseExistingServer: false,
    timeout: 240_000,
    // Las pruebas validan el modo demo local: se ignoran credenciales del entorno.
    env: { NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '', OPENAI_API_KEY: '', NEXT_PUBLIC_WEATHER_PROVIDER: 'none', NEXT_TELEMETRY_DISABLED: '1' },
  },
});
