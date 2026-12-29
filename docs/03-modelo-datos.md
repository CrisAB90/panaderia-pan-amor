# 03 · Modelo de datos

Fuente de verdad: [`supabase/migrations`](../supabase/migrations). Tipos del dominio en
[`packages/core/src/types.ts`](../packages/core/src/types.ts) (camelCase ↔ snake_case automático).

## 1. Diagrama entidad-relación

```mermaid
erDiagram
  auth_users ||--o| profiles : "1:1"
  families ||--o{ family_members : tiene
  auth_users ||--o{ family_members : "es (opcional)"
  families ||--o{ family_invitations : emite
  families ||--o{ devices : "televisores"
  auth_users ||--o| devices : "sesión anónima del TV"
  auth_users ||--o{ device_pairings : solicita
  families ||--o{ calendars : tiene
  family_members ||--o{ calendars : "dueño (privado)"
  calendars ||--o{ events : contiene
  events ||--o{ events : "excepciones de una serie"
  families ||--o{ lists : tiene
  lists ||--o{ list_items : contiene
  families ||--o{ chores : tiene
  chores ||--o{ chore_completions : registra
  families ||--o{ meal_plans : planifica
  families ||--o{ dashboard_configs : configura
  families ||--o{ photos : guarda
  families ||--o{ ai_requests : audita

  families { uuid id PK  text name  char country  text locale  text timezone  char currency  text date_format  smallint hour_cycle  smallint week_start  float latitude  float longitude }
  family_members { uuid id PK  uuid family_id FK  uuid user_id FK "NULL = sin cuenta"  text display_name  text color  text avatar  member_role role  timestamptz deleted_at }
  devices { uuid id PK  uuid family_id FK  uuid device_user_id FK  text name  device_platform platform  timestamptz last_seen_at  timestamptz revoked_at }
  device_pairings { uuid id PK  uuid device_user_id FK  text code  timestamptz expires_at  timestamptz claimed_at }
  calendars { uuid id PK  uuid family_id FK  text name  text color  calendar_visibility visibility  uuid owner_member_id FK }
  events { uuid id PK  uuid family_id FK  uuid calendar_id FK  text title  timestamptz starts_at  timestamptz ends_at  bool all_day  text timezone  text rrule  timestamptz_arr exdates  uuid recurrence_parent_id FK  uuid_arr member_ids  text source  timestamptz deleted_at }
  list_items { uuid id PK  uuid list_id FK  text name  numeric quantity  text unit  int estimated_price  bool checked }
  chores { uuid id PK  text title  uuid assignee_member_id FK  date due_date  text rrule  date start_date  smallint points }
  chore_completions { uuid id PK  uuid chore_id FK  date occurrence_date  uuid completed_by_member_id FK }
  meal_plans { uuid id PK  date date  meal_slot slot  text title }
  dashboard_configs { uuid id PK  uuid device_id FK "NULL = toda la familia"  text theme  jsonb widgets  smallint photo_frame_idle_minutes }
  photos { uuid id PK  text storage_path "family_id/archivo"  text caption }
  holidays { char country PK  date date PK  text name PK  text kind  bool irrenunciable }
  ai_requests { uuid id PK  text kind  jsonb proposal  ai_request_status status  text provider }
```

## 2. Convenciones

| Convención | Detalle |
|---|---|
| Identificadores | `uuid` generados por el cliente (permite crear sin conexión) o por la base. |
| Fechas-hora | `timestamptz` en UTC. Fechas sin hora (`date`) se interpretan en la zona de la familia. |
| Zona horaria | `events.timezone` (IANA) para expandir recurrencias en hora local (horario de verano de Chile). |
| Recurrencia | `rrule` RFC 5545 (subconjunto validado por `CHECK`), `exdates` con los inicios excluidos. Editar "sólo este" = agregar a `exdates` + evento hijo con `recurrence_parent_id`. |
| Eliminación | `deleted_at` (soft delete). No hay `DELETE` desde clientes (privilegio revocado). |
| Auditoría | `created_at`, `updated_at` (trigger), `created_by_member_id`, `source` (`manual`/`ai`/`import`). |
| Moneda | `estimated_price` entero en la moneda de la familia (CLP sin decimales). |
| Feriados | Tabla de referencia pública; `kind` = `national` (calculado), `regional`, `ad_hoc` (extraordinario, desde fuente oficial). |

## 3. Matriz de permisos (RLS)

| Recurso | Propietario/Admin | Adulto | Niño/a | Televisor | Otra familia |
|---|---|---|---|---|---|
| Familia | leer, editar | leer | leer | leer | — |
| Integrantes | CRUD (excepto propietario) | leer; editar su perfil (sin cambiar rol) | leer; editar su perfil | leer | — |
| Invitaciones | CRUD (RPC) | — | — | — | — |
| Televisores | leer, vincular, revocar | leer | leer | sólo el propio (incluso revocado) | — |
| Calendarios familiares / eventos | CRUD | CRUD | leer | leer | — |
| Calendarios privados / eventos | sólo los propios | sólo los propios | sólo los propios | **nunca** | — |
| Listas | CRUD | CRUD | leer | leer | — |
| Ítems de lista | CRUD | CRUD | agregar, marcar | marcar (RPC) | — |
| Tareas | CRUD | CRUD | leer | leer | — |
| Completar tareas | sí | sí | sí | sí (RPC) | — |
| Comidas, fotos | CRUD | CRUD | leer | leer | — |
| Dashboard | editar | leer | leer | leer | — |
| Auditoría IA | leer | leer (propias al escribir) | — | — | — |
| Feriados | leer | leer | leer | leer | leer (incluso anónimo) |

## 4. API de negocio (RPC)

| Función | Quién | Descripción |
|---|---|---|
| `create_family(name, display_name, color, avatar)` | persona autenticada (no TV) | Crea familia, propietario, calendario "Familia", lista "Supermercado", dashboard. |
| `create_invitation(family, email?, role)` | admin | Devuelve el token una sola vez; se guarda su SHA-256. |
| `accept_invitation(token, display_name, color, avatar)` | persona autenticada | Un uso, 7 días. |
| `start_device_pairing(device_name, platform)` | TV (anónimo) | Código de 8 caracteres, 10 min. Máx. 10/h. |
| `preview_device_pairing(code, family)` | admin | Identifica sin vincular. Devuelve confirmación temporal ligada a usuario, familia y solicitud. |
| `claim_device_pairing(confirmation, family)` | admin | Revalida permisos, identidad, vencimiento y uso único; vincula o devuelve `NULL`. |
| `cancel_device_pairing(confirmation)` | usuario emisor | Descarta su confirmación. No consume el QR ni crea dispositivos. |
| `revoke_device(device)` | admin | Corta el acceso de inmediato. |
| `device_heartbeat()` | TV | Actualiza `last_seen_at` ("en línea"). |
| `device_toggle_list_item(item, checked)` | TV o integrante | Marca ítems sin dar permiso de escritura general al TV. |
| `device_complete_chore(chore, date, member?, done)` | TV o integrante | Completa/desmarca una tarea. |

## 5. Almacenamiento de fotos

Bucket privado `family-photos`, ruta obligatoria `<family_id>/<uuid>.<ext>`, JPG/PNG/WebP hasta
10 MB. Políticas de Storage reutilizan `private.can_read/can_write` según el primer segmento de
la ruta. Los clientes reciben URL firmadas de 1 hora.

## 6. Realtime

Publicación `supabase_realtime` con las tablas sincronizadas. Los clientes se suscriben con filtro
`family_id=eq.<id>`; RLS determina qué filas recibe cada sesión.
