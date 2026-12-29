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
