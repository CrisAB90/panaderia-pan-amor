# 07 · Instalación, configuración y ejecución

## Requisitos

| Herramienta | Versión | Para |
|---|---|---|
| Node.js | ≥ 20 (probado con 22) | Web, núcleo, pruebas |
| npm | ≥ 10 | Workspaces |
| Docker + Supabase CLI | CLI ≥ 2 | Backend local (opcional) |
| PostgreSQL client (`psql`) | ≥ 15 | Pruebas SQL (opcional) |
| Chromium / Playwright | 1.63 | Pruebas E2E |
| Android Studio + SDK | (fase 3) | App nativa de TV |

## 1. Instalar

```bash
git clone <repo> familyhub && cd familyhub
npm install
```

## 2. Modo demo local (sin cuentas ni nube)

```bash
npm run dev            # http://localhost:3000
```

Abre `http://localhost:3000` → **Abrir en dos ventanas** (o "lado a lado"). La ventana TV muestra
un código de vinculación; en la ventana celular entra como "Ana (propietaria)" → Familia →
**Vincular televisor** y escribe el código. Desde ahí, cualquier cambio en el celular aparece en el
TV al instante. Los datos viven en el `localStorage` del navegador y se comparten entre pestañas
del **mismo navegador** con `BroadcastChannel`; no hay servidor. La franja "MODO DEMO LOCAL" lo indica.

Navegación del TV en el navegador: flechas, Enter, Esc/Backspace.

## 3. Modo real con Supabase local

```bash
npm i -g supabase            # o npx supabase
supabase start               # aplica migraciones y el seed de feriados
supabase status              # muestra API URL y anon key
cp apps/web/.env.example apps/web/.env.local
# NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
# NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key de supabase status>
npm run dev
```

Para probar celular y TV reales en la misma red: usa la IP del computador
(`http://192.168.x.x:3000/tv` en el navegador del TV, `/app` en el celular) y cambia
`api_url`/`site_url` de Supabase a esa IP.

## 4. Modo real con Supabase en la nube (requiere autorización y cuenta)

1. Crear un proyecto en supabase.com (región cercana, p. ej. São Paulo).
2. `supabase link --project-ref <ref>` y `supabase db push` (migraciones).
3. Cargar feriados: ejecutar `supabase/seed/holidays_cl.sql` en el SQL Editor.
4. Authentication → Providers: habilitar **Email** y **Anonymous sign-ins** (lo usan los TV).
5. Authentication → URL Configuration: agregar `https://<dominio>/app` como redirect.
6. Completar `.env.local` (o variables del hosting) con URL y anon key.
7. Opcional: `OPENAI_API_KEY` en el servidor (nunca con prefijo `NEXT_PUBLIC_`).

## 5. Producción

```bash
npm run build
npm run start          # puerto 3000
```

Desplegable en cualquier hosting Node (Vercel, Fly, Render, contenedor). No se ha desplegado en
ningún servicio: hacerlo requiere tu autorización. Configura HTTPS (obligatorio para cámara,
micrófono y service worker fuera de `localhost`).

## 6. Pruebas

| Comando | Qué prueba | Requiere |
|---|---|---|
| `npm test` | Núcleo (fechas/DST, RRULE, feriados, parser IA, códigos) + web (proveedor local, permisos, API IA) | Node |
| `npm run typecheck` | TypeScript estricto | Node |
| `npm run test:sql` | RLS, invitaciones, vinculación, revocación en PostgreSQL | `psql` y variable `PGURL` con permisos de superusuario sobre una base desechable |
| `npm run test:e2e` | Playwright: sincronización TV↔celular en dos páginas, control remoto, offline (arranque en frío con service worker), asistente con confirmación | Chromium |
| E2E Supabase (abajo) | Flujo completo contra Supabase real: registro, familia, vinculación, Realtime, desconexión y resincronización, revocación | Supabase local |

```bash
# SQL
PGURL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:sql

# E2E contra Supabase local
cd apps/web
E2E_SUPABASE_URL=http://127.0.0.1:54321 E2E_SUPABASE_ANON_KEY=<anon key> \
  npx playwright test -c playwright.supabase.config.ts --trace off
```

> `test:sql` crea y elimina una base temporal; no lo ejecutes contra producción.

## 7. Variables de entorno

| Variable | Dónde | Descripción |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | cliente | URL del proyecto. Vacía ⇒ modo demo. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | cliente | Clave pública (la seguridad la da RLS). |
| `OPENAI_API_KEY` | **sólo servidor** | Activa el asistente OpenAI. |
| `OPENAI_MODEL` | servidor | Por defecto `gpt-4.1-mini`. |
| `NEXT_PUBLIC_WEATHER_PROVIDER` | cliente | `open-meteo` o `none`. |

## 8. Regenerar feriados

```bash
npm run gen:holidays    # escribe supabase/seed/holidays_cl.sql (2025–2030)
```

## 9. App nativa de TV y app móvil

Pendientes (fases 3 y 4 del [roadmap](05-roadmap.md)); se documentarán aquí al construirse.
