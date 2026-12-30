# Supabase — backend de FamilyHub

| Ruta | Contenido |
|---|---|
| `migrations/…0001_init.sql` | Esquema, RLS, funciones auxiliares privadas, RPC (familias, invitaciones, vinculación de TV, revocación), publicación Realtime |
| `migrations/…0002_storage.sql` | Bucket privado `family-photos` y sus políticas |
| `migrations/…0003_harden_grants.sql` | Quita privilegios por defecto a `anon` y DELETE/TRUNCATE a `authenticated` |
| `migrations/20261229000001_confirm_device_pairing.sql` | Identificación y confirmación explícita del TV; elimina el canje directo por código |
| `seed/holidays_cl.sql` | Feriados de Chile 2025–2030 (generado con `npm run gen:holidays`) |
| `tests/` | Pruebas de RLS y permisos (`npm run test:sql`) |
| `config.jsonc` | Configuración de la CLI para desarrollo local (auth anónima habilitada para los TV) |

```bash
supabase start      # Docker: aplica migraciones + seed
supabase db reset   # recrea la base local
```

Modelo de datos y permisos: [docs/03-modelo-datos.md](../docs/03-modelo-datos.md).

Para las E2E de confirmación de TV, con Docker, Supabase CLI, `psql` y Chromium de Playwright instalados:

```bash
npm run test:e2e:supabase
```

El ejecutor usa otro proyecto local y los puertos 55320–55329, aplica las migraciones sólo allí y elimina sus contenedores/volúmenes al terminar. No usa `db reset`, `db push`, `link` ni credenciales remotas. Casos, requisitos y resultados: [docs/10-e2e-supabase.md](../docs/10-e2e-supabase.md).
