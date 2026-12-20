-- =============================================================================
-- FamilyHub — esquema inicial
-- Multifamilia con aislamiento por Row Level Security (RLS).
-- Diseñado para Supabase (PostgreSQL 15+). Depende de: auth.uid(), roles
-- `anon` y `authenticated`, extensión pgcrypto en el esquema `extensions`.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Funciones internas: fuera del esquema expuesto por la API (PostgREST).
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
create type public.member_role as enum ('owner', 'admin', 'adult', 'child');
create type public.calendar_visibility as enum ('family', 'private');
create type public.list_kind as enum ('grocery', 'todo');
create type public.meal_slot as enum ('desayuno', 'almuerzo', 'once', 'cena');
create type public.device_platform as enum ('android_tv', 'google_tv', 'web_tv', 'other');
create type public.ai_request_status as enum ('proposed', 'confirmed', 'rejected', 'failed');

-- -----------------------------------------------------------------------------
-- Utilidad: updated_at automático
-- -----------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Perfiles de usuario (1:1 con auth.users)
-- -----------------------------------------------------------------------------
create table public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  locale       text not null default 'es-CL',
  timezone     text not null default 'America/Santiago',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Familias (tenant)
-- -----------------------------------------------------------------------------
create table public.families (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 80),
  country       char(2) not null default 'CL',
  locale        text not null default 'es-CL',
  timezone      text not null default 'America/Santiago',
  currency      char(3) not null default 'CLP',
  date_format   text not null default 'DD/MM/YYYY',
  hour_cycle    smallint not null default 24 check (hour_cycle in (12, 24)),
  week_start    smallint not null default 1 check (week_start between 0 and 6), -- 1 = lunes
  city          text,
  latitude      double precision check (latitude between -90 and 90),
  longitude     double precision check (longitude between -180 and 180),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Integrantes. user_id es NULL para integrantes sin cuenta (p. ej. niños pequeños).
create table public.family_members (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  color         text not null default '#4F7DF3' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  avatar        text not null default '🙂' check (char_length(avatar) <= 16),
  role          public.member_role not null default 'adult',
  position      integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (family_id, user_id)
);
create index on public.family_members (user_id) where deleted_at is null;

create table public.family_invitations (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  email         text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role          public.member_role not null default 'adult' check (role <> 'owner'),
  token_hash    bytea not null unique,
  invited_by    uuid references auth.users(id) on delete set null,
  expires_at    timestamptz not null default now() + interval '7 days',
  accepted_at   timestamptz,
  accepted_by   uuid references auth.users(id) on delete set null,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Televisores / dispositivos
-- Cada TV inicia sesión anónima en Supabase Auth (device_user_id). Un adulto
-- administrador la vincula a la familia mediante un código QR temporal.
-- -----------------------------------------------------------------------------
create table public.devices (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  device_user_id  uuid not null unique references auth.users(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  platform        public.device_platform not null default 'other',
  paired_by       uuid references auth.users(id) on delete set null,
  paired_at       timestamptz not null default now(),
  last_seen_at    timestamptz,
  revoked_at      timestamptz,
  revoked_by      uuid references auth.users(id) on delete set null,
  updated_at      timestamptz not null default now()
);
create index on public.devices (family_id);

create table public.device_pairings (
  id              uuid primary key default gen_random_uuid(),
  device_user_id  uuid not null references auth.users(id) on delete cascade,
  code            text not null check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  device_name     text not null check (char_length(device_name) between 1 and 60),
  platform        public.device_platform not null default 'other',
  expires_at      timestamptz not null default now() + interval '10 minutes',
  claimed_at      timestamptz,
  claimed_by      uuid references auth.users(id) on delete set null,
  device_id       uuid references public.devices(id) on delete set null,
  created_at      timestamptz not null default now()
);
create unique index device_pairings_active_code on public.device_pairings (code) where claimed_at is null;

-- Registro de intentos fallidos de vinculación (mitiga fuerza bruta).
create table private.pairing_failures (
  user_id     uuid not null,
  failed_at   timestamptz not null default now()
);
create index on private.pairing_failures (user_id, failed_at);

-- -----------------------------------------------------------------------------
-- Calendarios y eventos
-- -----------------------------------------------------------------------------
create table public.calendars (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  color           text not null default '#4F7DF3' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  visibility      public.calendar_visibility not null default 'family',
  owner_member_id uuid references public.family_members(id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  check (visibility = 'family' or owner_member_id is not null)
);
create index on public.calendars (family_id);

create table public.events (
  id                         uuid primary key default gen_random_uuid(),
  family_id                  uuid not null references public.families(id) on delete cascade,
  calendar_id                uuid not null references public.calendars(id) on delete cascade,
  title                      text not null check (char_length(title) between 1 and 200),
  description                text check (char_length(description) <= 4000),
  location                   text check (char_length(location) <= 300),
  starts_at                  timestamptz not null,
  ends_at                    timestamptz not null,
  all_day                    boolean not null default false,
  timezone                   text not null default 'America/Santiago',
  -- Subconjunto de RFC 5545: FREQ, INTERVAL, BYDAY, BYMONTHDAY, COUNT, UNTIL.
  rrule                      text check (rrule is null or rrule ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Z0-9,+\-]+)*$'),
  exdates                    timestamptz[] not null default '{}',
  recurrence_parent_id       uuid references public.events(id) on delete cascade,
  recurrence_original_start  timestamptz,
  member_ids                 uuid[] not null default '{}',
  reminder_minutes           integer[] not null default '{}',
  created_by_member_id       uuid references public.family_members(id) on delete set null,
  source                     text not null default 'manual' check (source in ('manual', 'ai', 'import')),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  deleted_at                 timestamptz,
  check (ends_at >= starts_at)
);
create index on public.events (family_id, starts_at);
create index on public.events (calendar_id);
create index on public.events (family_id, updated_at);

-- -----------------------------------------------------------------------------
-- Listas (supermercado y otras)
-- -----------------------------------------------------------------------------
create table public.lists (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  kind        public.list_kind not null default 'grocery',
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index on public.lists (family_id);

create table public.list_items (
  id                    uuid primary key default gen_random_uuid(),
  family_id             uuid not null references public.families(id) on delete cascade,
  list_id               uuid not null references public.lists(id) on delete cascade,
  name                  text not null check (char_length(name) between 1 and 120),
  quantity              numeric(10,2) check (quantity is null or quantity > 0),
  unit                  text check (char_length(unit) <= 20),
  category              text check (char_length(category) <= 40),
  estimated_price       integer check (estimated_price is null or estimated_price >= 0), -- en moneda de la familia (CLP sin decimales)
  checked               boolean not null default false,
  checked_by_member_id  uuid references public.family_members(id) on delete set null,
  position              integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz
);
create index on public.list_items (list_id);
create index on public.list_items (family_id, updated_at);

-- -----------------------------------------------------------------------------
-- Tareas domésticas
-- -----------------------------------------------------------------------------
create table public.chores (
  id                  uuid primary key default gen_random_uuid(),
  family_id           uuid not null references public.families(id) on delete cascade,
  title               text not null check (char_length(title) between 1 and 120),
  icon                text not null default '🧹' check (char_length(icon) <= 16),
  assignee_member_id  uuid references public.family_members(id) on delete set null,
  due_date            date,             -- para tareas puntuales
  rrule               text check (rrule is null or rrule ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Z0-9,+\-]+)*$'),
  start_date          date not null default current_date,
  points              smallint not null default 1 check (points between 0 and 100),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);
create index on public.chores (family_id);

create table public.chore_completions (
  id                      uuid primary key default gen_random_uuid(),
  family_id               uuid not null references public.families(id) on delete cascade,
  chore_id                uuid not null references public.chores(id) on delete cascade,
  occurrence_date         date not null,
  completed_by_member_id  uuid references public.family_members(id) on delete set null,
  completed_at            timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  deleted_at              timestamptz,
  unique (chore_id, occurrence_date)
);

-- -----------------------------------------------------------------------------
-- Planificación de comidas
-- -----------------------------------------------------------------------------
create table public.meal_plans (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  date        date not null,
  slot        public.meal_slot not null,
  title       text not null check (char_length(title) between 1 and 120),
  notes       text check (char_length(notes) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index meal_plans_slot on public.meal_plans (family_id, date, slot) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- Dashboard (por familia o por televisor) y fotos
-- -----------------------------------------------------------------------------
create table public.dashboard_configs (
  id                         uuid primary key default gen_random_uuid(),
  family_id                  uuid not null references public.families(id) on delete cascade,
  device_id                  uuid references public.devices(id) on delete cascade,
  theme                      text not null default 'auto' check (theme in ('light', 'dark', 'auto')),
  widgets                    jsonb not null default '["clock","weather","today","week","grocery","chores","meals"]'::jsonb,
  photo_frame_idle_minutes   smallint not null default 10 check (photo_frame_idle_minutes between 0 and 240),
  updated_at                 timestamptz not null default now()
);
create unique index dashboard_configs_scope on public.dashboard_configs (family_id, coalesce(device_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.photos (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references public.families(id) on delete cascade,
  storage_path   text not null unique,   -- <family_id>/<uuid>.jpg en el bucket family-photos
  caption        text check (char_length(caption) <= 200),
  uploaded_by    uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  check (storage_path like family_id::text || '/%')
);

-- -----------------------------------------------------------------------------
-- Feriados (datos públicos de referencia)
-- -----------------------------------------------------------------------------
create table public.holidays (
  country      char(2) not null,
  date         date not null,
  name         text not null,
  kind         text not null default 'national' check (kind in ('national', 'regional', 'ad_hoc')),
  region       text,
  irrenunciable boolean not null default false,
  source       text not null default 'computed',
  primary key (country, date, name)
);

-- -----------------------------------------------------------------------------
-- Auditoría del asistente IA (propuestas que requieren confirmación)
-- -----------------------------------------------------------------------------
create table public.ai_requests (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  kind          text not null check (char_length(kind) <= 40),
  input_summary text check (char_length(input_summary) <= 500),
  proposal      jsonb,
  status        public.ai_request_status not null default 'proposed',
  provider      text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.ai_requests (family_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Triggers updated_at
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','families','family_members','devices','calendars','events',
                           'lists','list_items','chores','chore_completions','meal_plans',
                           'dashboard_configs','photos','ai_requests'] loop
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;

-- =============================================================================
-- Funciones de autorización (security definer, sin exponer en la API)
-- =============================================================================

-- Integrante humano activo de la familia.
create or replace function private.member_id(p_family uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.family_members m
  where m.family_id = p_family and m.user_id = auth.uid() and m.deleted_at is null
$$;

create or replace function private.member_role(p_family uuid)
returns public.member_role language sql stable security definer set search_path = '' as $$
  select m.role from public.family_members m
  where m.family_id = p_family and m.user_id = auth.uid() and m.deleted_at is null
$$;

-- Televisor vinculado y no revocado.
create or replace function private.is_active_device(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.devices d
                 where d.family_id = p_family and d.device_user_id = auth.uid() and d.revoked_at is null)
$$;

create or replace function private.can_read(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.member_role(p_family) is not null or private.is_active_device(p_family)
$$;

-- Adultos y administradores pueden escribir todo el contenido familiar.
create or replace function private.can_write(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.member_role(p_family) in ('owner','admin','adult'), false)
$$;

create or replace function private.is_admin(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.member_role(p_family) in ('owner','admin'), false)
$$;

-- Un calendario privado sólo lo ve su dueño; los televisores sólo ven calendarios familiares.
create or replace function private.can_read_calendar(p_calendar uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.calendars c
    where c.id = p_calendar
      and private.can_read(c.family_id)
      and (c.visibility = 'family'
           or c.owner_member_id = private.member_id(c.family_id))
  )
$$;

grant execute on all functions in schema private to authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles            enable row level security;
alter table public.families            enable row level security;
alter table public.family_members      enable row level security;
alter table public.family_invitations  enable row level security;
alter table public.devices             enable row level security;
alter table public.device_pairings     enable row level security;
alter table public.calendars           enable row level security;
alter table public.events              enable row level security;
alter table public.lists               enable row level security;
alter table public.list_items          enable row level security;
alter table public.chores              enable row level security;
alter table public.chore_completions   enable row level security;
alter table public.meal_plans          enable row level security;
alter table public.dashboard_configs   enable row level security;
alter table public.photos              enable row level security;
alter table public.holidays            enable row level security;
alter table public.ai_requests         enable row level security;

-- Perfiles: cada usuario el suyo.
create policy profiles_self on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Familias: lectura para integrantes/TV; edición sólo administradores.
-- La creación se hace mediante la RPC create_family().
create policy families_read on public.families for select to authenticated
  using (private.can_read(id));
create policy families_update on public.families for update to authenticated
  using (private.is_admin(id)) with check (private.is_admin(id));

-- Integrantes.
create policy members_read on public.family_members for select to authenticated
  using (private.can_read(family_id));
create policy members_insert on public.family_members for insert to authenticated
  with check (private.is_admin(family_id) and role <> 'owner');
create policy members_update on public.family_members for update to authenticated
  using (private.is_admin(family_id) or user_id = auth.uid())
  with check (private.is_admin(family_id) or (user_id = auth.uid() and role = private.member_role(family_id)));

-- Invitaciones: sólo administradores (la aceptación va por RPC).
create policy invitations_admin on public.family_invitations for all to authenticated
  using (private.is_admin(family_id)) with check (private.is_admin(family_id));

-- Dispositivos: administradores gestionan; el propio TV ve su registro (incluso revocado,
-- para enterarse de la revocación). Alta sólo vía RPC claim_device_pairing().
create policy devices_read on public.devices for select to authenticated
  using (private.is_admin(family_id) or private.member_role(family_id) is not null or device_user_id = auth.uid());
create policy devices_update on public.devices for update to authenticated
  using (private.is_admin(family_id)) with check (private.is_admin(family_id));

-- Vinculaciones: el TV ve sus propias solicitudes. Altas y reclamos sólo vía RPC.
create policy pairings_own on public.device_pairings for select to authenticated
  using (device_user_id = auth.uid());

-- Calendarios.
create policy calendars_read on public.calendars for select to authenticated
  using (private.can_read_calendar(id));
create policy calendars_write on public.calendars for insert to authenticated
  with check (private.can_write(family_id)
              and (visibility = 'family' or owner_member_id = private.member_id(family_id)));
create policy calendars_update on public.calendars for update to authenticated
  using (private.can_write(family_id) and private.can_read_calendar(id))
  with check (private.can_write(family_id)
              and (visibility = 'family' or owner_member_id = private.member_id(family_id)));

-- Eventos: se heredan los permisos del calendario. Eliminación = soft delete (deleted_at),
-- de modo que Realtime propaga el cambio respetando RLS.
create policy events_read on public.events for select to authenticated
  using (private.can_read_calendar(calendar_id));
create policy events_insert on public.events for insert to authenticated
  with check (private.can_write(family_id) and private.can_read_calendar(calendar_id)
              and exists (select 1 from public.calendars c where c.id = calendar_id and c.family_id = events.family_id));
create policy events_update on public.events for update to authenticated
  using (private.can_write(family_id) and private.can_read_calendar(calendar_id))
  with check (private.can_write(family_id) and private.can_read_calendar(calendar_id)
              and exists (select 1 from public.calendars c where c.id = calendar_id and c.family_id = events.family_id));

-- Contenido familiar genérico: leer integrantes/TV, escribir adultos.
do $$
declare t text;
begin
  foreach t in array array['lists','chores','meal_plans','photos'] loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (private.can_read(family_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (private.can_write(family_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (private.can_write(family_id)) with check (private.can_write(family_id))', t);
  end loop;
end $$;

-- Ítems de lista: los niños también pueden agregar y marcar.
create policy list_items_read on public.list_items for select to authenticated
  using (private.can_read(family_id));
create policy list_items_insert on public.list_items for insert to authenticated
  with check (private.member_role(family_id) is not null
              and exists (select 1 from public.lists l where l.id = list_id and l.family_id = list_items.family_id));
create policy list_items_update on public.list_items for update to authenticated
  using (private.member_role(family_id) is not null)
  with check (private.member_role(family_id) is not null
              and exists (select 1 from public.lists l where l.id = list_id and l.family_id = list_items.family_id));

-- Tareas completadas: cualquier integrante humano.
create policy chore_completions_read on public.chore_completions for select to authenticated
  using (private.can_read(family_id));
create policy chore_completions_insert on public.chore_completions for insert to authenticated
  with check (private.member_role(family_id) is not null
              and exists (select 1 from public.chores c where c.id = chore_id and c.family_id = chore_completions.family_id));
create policy chore_completions_update on public.chore_completions for update to authenticated
  using (private.member_role(family_id) is not null)
  with check (private.member_role(family_id) is not null);

-- Dashboard.
create policy dashboard_read on public.dashboard_configs for select to authenticated
  using (private.can_read(family_id));
create policy dashboard_write on public.dashboard_configs for insert to authenticated
  with check (private.is_admin(family_id));
create policy dashboard_update on public.dashboard_configs for update to authenticated
  using (private.is_admin(family_id)) with check (private.is_admin(family_id));

-- Feriados: lectura pública.
create policy holidays_read on public.holidays for select to anon, authenticated using (true);

-- IA: auditoría visible para adultos de la familia; escritura desde el servidor o el propio usuario.
create policy ai_read on public.ai_requests for select to authenticated
  using (private.can_write(family_id));
create policy ai_insert on public.ai_requests for insert to authenticated
  with check (private.can_write(family_id) and user_id = auth.uid());
create policy ai_update on public.ai_requests for update to authenticated
  using (private.can_write(family_id) and user_id = auth.uid())
  with check (private.can_write(family_id) and user_id = auth.uid());

-- Sin DELETE físico desde clientes: todas las tablas usan soft delete.
-- (No se crean políticas FOR DELETE; con RLS activo, DELETE queda denegado.)

grant usage on schema public to anon, authenticated;
grant select, insert, update on all tables in schema public to authenticated;
grant select on public.holidays to anon;

-- =============================================================================
-- RPC (API de negocio)
-- =============================================================================

-- Crear familia con su propietario, calendario y lista por defecto.
create or replace function public.create_family(
  p_name text, p_display_name text, p_color text default '#4F7DF3', p_avatar text default '🙂'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_family uuid;
  v_member uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if exists (select 1 from public.devices d where d.device_user_id = auth.uid()) then
    raise exception 'devices_cannot_create_families' using errcode = '42501';
  end if;
  insert into public.families (name, created_by) values (p_name, auth.uid()) returning id into v_family;
  insert into public.family_members (family_id, user_id, display_name, color, avatar, role)
    values (v_family, auth.uid(), p_display_name, p_color, p_avatar, 'owner') returning id into v_member;
  insert into public.calendars (family_id, name, color) values (v_family, 'Familia', p_color);
  insert into public.lists (family_id, name, kind) values (v_family, 'Supermercado', 'grocery');
  insert into public.dashboard_configs (family_id) values (v_family);
  return v_family;
end $$;

-- Crear invitación: devuelve el token en claro UNA sola vez; se guarda su hash.
create or replace function public.create_invitation(
  p_family uuid, p_email text default null, p_role public.member_role default 'adult'
) returns text language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if not private.is_admin(p_family) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role = 'owner' then raise exception 'invalid_role' using errcode = '22023'; end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.family_invitations (family_id, email, role, token_hash, invited_by)
    values (p_family, p_email, p_role, extensions.digest(v_token, 'sha256'), auth.uid());
  return v_token;
end $$;

create or replace function public.accept_invitation(
  p_token text, p_display_name text, p_color text default '#4F7DF3', p_avatar text default '🙂'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.family_invitations;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into inv from public.family_invitations
    where token_hash = extensions.digest(p_token, 'sha256')
      and accepted_at is null and revoked_at is null and expires_at > now()
    for update;
  if not found then raise exception 'invalid_or_expired_invitation' using errcode = '22023'; end if;
  insert into public.family_members (family_id, user_id, display_name, color, avatar, role)
    values (inv.family_id, auth.uid(), p_display_name, p_color, p_avatar, inv.role)
    on conflict (family_id, user_id) do update set deleted_at = null, role = excluded.role;
  update public.family_invitations set accepted_at = now(), accepted_by = auth.uid() where id = inv.id;
  return inv.family_id;
end $$;

-- Generador de código de vinculación (sin caracteres ambiguos: 0/O, 1/I).
create or replace function private.random_pairing_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(8);
  result text := '';
  i int;
begin
  for i in 0..7 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end $$;

-- Paso 1 (TV, sesión anónima): solicitar código. Se muestra como QR en pantalla.
create or replace function public.start_device_pairing(
  p_device_name text, p_platform public.device_platform default 'android_tv'
) returns table (pairing_id uuid, code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid; v_exp timestamptz; attempts int := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if (select count(*) from public.device_pairings p
      where p.device_user_id = auth.uid() and p.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  -- Invalida solicitudes previas de este TV.
  update public.device_pairings p set expires_at = least(p.expires_at, now())
    where p.device_user_id = auth.uid() and p.claimed_at is null;
  loop
    attempts := attempts + 1;
    v_code := private.random_pairing_code();
    begin
      insert into public.device_pairings (device_user_id, code, device_name, platform)
        values (auth.uid(), v_code, p_device_name, p_platform)
        returning id, device_pairings.expires_at into v_id, v_exp;
      exit;
    exception when unique_violation then
      if attempts > 5 then raise; end if;
    end;
  end loop;
  return query select v_id, v_code, v_exp;
end $$;

-- Paso 2 (celular de un administrador): reclamar el código para una familia.
create or replace function public.claim_device_pairing(p_code text, p_family uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare pr public.device_pairings; v_device uuid;
begin
  if not private.is_admin(p_family) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from private.pairing_failures f
      where f.user_id = auth.uid() and f.failed_at > now() - interval '15 minutes') >= 10 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  select * into pr from public.device_pairings
    where code = upper(replace(p_code, '-', '')) and claimed_at is null and expires_at > now()
    for update;
  if not found then
    insert into private.pairing_failures (user_id) values (auth.uid());
    return null; -- el cliente muestra "código inválido o expirado"
  end if;
  insert into public.devices (family_id, device_user_id, name, platform, paired_by)
    values (p_family, pr.device_user_id, pr.device_name, pr.platform, auth.uid())
    on conflict (device_user_id) do update
      set family_id = excluded.family_id, name = excluded.name, platform = excluded.platform,
          paired_by = excluded.paired_by, paired_at = now(), revoked_at = null, revoked_by = null
    returning id into v_device;
  update public.device_pairings set claimed_at = now(), claimed_by = auth.uid(), device_id = v_device
    where id = pr.id;
  return v_device;
end $$;

-- Revocar televisor: deja de leer datos de inmediato (RLS) y debe re-vincularse.
create or replace function public.revoke_device(p_device uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_family uuid;
begin
  select family_id into v_family from public.devices where id = p_device;
  if v_family is null or not private.is_admin(v_family) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.devices set revoked_at = now(), revoked_by = auth.uid() where id = p_device;
end $$;

-- Latido del TV (estado "en línea" visible en la app).
create or replace function public.device_heartbeat()
returns void language sql security definer set search_path = '' as $$
  update public.devices set last_seen_at = now()
  where device_user_id = auth.uid() and revoked_at is null;
$$;

-- Acciones permitidas al TV con control remoto (sin escribir tablas directamente).
create or replace function public.device_toggle_list_item(p_item uuid, p_checked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_family uuid;
begin
  select family_id into v_family from public.list_items where id = p_item and deleted_at is null;
  if v_family is null or not (private.is_active_device(v_family) or private.member_role(v_family) is not null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.list_items set checked = p_checked, checked_by_member_id = private.member_id(v_family) where id = p_item;
end $$;

create or replace function public.device_complete_chore(p_chore uuid, p_date date, p_member uuid default null, p_done boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_family uuid;
begin
  select family_id into v_family from public.chores where id = p_chore and deleted_at is null;
  if v_family is null or not (private.is_active_device(v_family) or private.member_role(v_family) is not null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_member is not null and not exists (select 1 from public.family_members m where m.id = p_member and m.family_id = v_family) then
    raise exception 'invalid_member' using errcode = '22023';
  end if;
  insert into public.chore_completions (family_id, chore_id, occurrence_date, completed_by_member_id, deleted_at)
    values (v_family, p_chore, p_date, coalesce(p_member, private.member_id(v_family)), case when p_done then null else now() end)
    on conflict (chore_id, occurrence_date) do update
      set deleted_at = case when p_done then null else now() end,
          completed_by_member_id = excluded.completed_by_member_id,
          completed_at = now();
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_family, public.create_invitation, public.accept_invitation,
  public.start_device_pairing, public.claim_device_pairing, public.revoke_device, public.device_heartbeat,
  public.device_toggle_list_item, public.device_complete_chore to authenticated;

-- =============================================================================
-- Realtime: publicar cambios (sólo si existe la publicación de Supabase).
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.families, public.family_members, public.devices, public.calendars, public.events,
      public.lists, public.list_items, public.chores, public.chore_completions, public.meal_plans,
      public.dashboard_configs, public.photos;
  end if;
end $$;
