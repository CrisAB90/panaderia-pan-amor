-- Pruebas de aislamiento multifamilia, roles, vinculación y revocación de televisores.
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),      -- dueña familia A
  ('00000000-0000-0000-0000-0000000000a2', 'beto@example.com'),     -- adulto invitado familia A
  ('00000000-0000-0000-0000-0000000000a3', 'cami@example.com'),     -- niña familia A
  ('00000000-0000-0000-0000-0000000000b1', 'zoe@example.com');      -- dueña familia B
insert into auth.users (id, is_anonymous) values
  ('00000000-0000-0000-0000-0000000000f1', true);                   -- televisor (sesión anónima)

create temporary table ctx (k text primary key, v text);
grant all on ctx to authenticated;

create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'ASSERT FALLÓ: %', msg; end if;
end $$;

-- ---------------------------------------------------------------- Familia A
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into ctx select 'famA', public.create_family('Familia Pérez', 'Ana', '#E4572E', '👩')::text;
insert into ctx select 'invA', public.create_invitation((select v::uuid from ctx where k='famA'), 'beto@example.com', 'adult');
insert into ctx select 'invKid', public.create_invitation((select v::uuid from ctx where k='famA'), null, 'child');
insert into ctx select 'calA', id::text from public.calendars where family_id = (select v::uuid from ctx where k='famA');
insert into ctx select 'listA', id::text from public.lists where family_id = (select v::uuid from ctx where k='famA');
insert into public.events (family_id, calendar_id, title, starts_at, ends_at)
  select (select v::uuid from ctx where k='famA'), (select v::uuid from ctx where k='calA'),
         'Cumpleaños Abuela', '2026-12-24 20:00-03', '2026-12-24 23:00-03';
-- Calendario privado de Ana
insert into public.calendars (family_id, name, visibility, owner_member_id)
  select f, 'Trabajo Ana', 'private', (select id from public.family_members where family_id = f and user_id = auth.uid())
  from (select v::uuid f from ctx where k='famA') x;
insert into public.events (family_id, calendar_id, title, starts_at, ends_at)
  select c.family_id, c.id, 'Reunión confidencial', '2026-12-22 10:00-03', '2026-12-22 11:00-03'
  from public.calendars c where c.name = 'Trabajo Ana';
select pg_temp.assert((select count(*) from public.events) = 2, 'Ana ve sus 2 eventos');

-- Beto acepta invitación
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
select pg_temp.assert((select count(*) from public.events) = 0, 'Beto no ve nada antes de aceptar');
select public.accept_invitation((select v from ctx where k='invA'), 'Beto', '#2E86AB', '👨');
select pg_temp.assert((select count(*) from public.events) = 1, 'Beto ve el evento familiar pero no el privado de Ana');
select pg_temp.assert((select count(*) from public.events where title = 'Reunión confidencial') = 0, 'Calendario privado oculto');
-- Invitación de un solo uso
do $$ begin
  perform public.accept_invitation((select v from ctx where k='invA'), 'Otro');
  raise exception 'ASSERT FALLÓ: invitación reutilizada';
exception when sqlstate '22023' then null; end $$;
-- Beto (adulto) no puede invitar ni revocar
do $$ begin
  perform public.create_invitation((select v::uuid from ctx where k='famA'));
  raise exception 'ASSERT FALLÓ: adulto creó invitación';
exception when insufficient_privilege then null; end $$;
-- Beto no puede auto-ascenderse a admin
do $$ begin
  update public.family_members set role = 'admin' where user_id = auth.uid();
  raise exception 'ASSERT FALLÓ: auto-ascenso';
exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.assert((select role from public.family_members where user_id = '00000000-0000-0000-0000-0000000000a2') = 'adult',
  'adulto no puede cambiar su rol');
set role authenticated;

-- Niña: puede marcar ítems de lista pero no crear eventos
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', false);
select public.accept_invitation((select v from ctx where k='invKid'), 'Cami', '#F4D35E', '👧');
insert into public.list_items (family_id, list_id, name)
  select (select v::uuid from ctx where k='famA'), (select v::uuid from ctx where k='listA'), 'Leche';
do $$ begin
  insert into public.events (family_id, calendar_id, title, starts_at, ends_at)
    select (select v::uuid from ctx where k='famA'), (select v::uuid from ctx where k='calA'), 'x', now(), now();
  raise exception 'ASSERT FALLÓ: niña creó evento';
exception when insufficient_privilege then null; end $$;

-- ---------------------------------------------------------------- Familia B
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
insert into ctx select 'famB', public.create_family('Familia Soto', 'Zoe')::text;
select pg_temp.assert((select count(*) from public.events) = 0, 'Zoe no ve eventos de la familia A');
select pg_temp.assert((select count(*) from public.list_items) = 0, 'Zoe no ve listas de la familia A');
select pg_temp.assert((select count(*) from public.family_members) = 1, 'Zoe sólo ve su familia');
-- Zoe no puede insertar en la familia A
do $$ begin
  insert into public.list_items (family_id, list_id, name)
    select (select v::uuid from ctx where k='famA'), (select v::uuid from ctx where k='listA'), 'intruso';
  raise exception 'ASSERT FALLÓ: inserción entre familias';
exception when insufficient_privilege then null; end $$;
-- Zoe no puede mover un ítem propio a una lista de otra familia (chequeo de coherencia)
do $$ begin
  insert into public.list_items (family_id, list_id, name)
    select (select v::uuid from ctx where k='famB'), (select v::uuid from ctx where k='listA'), 'cruce';
  raise exception 'ASSERT FALLÓ: lista de otra familia';
exception when insufficient_privilege then null; end $$;
-- Zoe no puede reclamar TVs para la familia A
do $$ begin
  perform public.preview_device_pairing('AAAAAAAA', (select v::uuid from ctx where k='famA'));
  raise exception 'ASSERT FALLÓ: reclamo sin ser admin';
exception when insufficient_privilege then null; end $$;
-- Sin DELETE físico
do $$ begin
  delete from public.families;
  raise exception 'ASSERT FALLÓ: delete permitido';
exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.assert((select count(*) from public.families where name in ('Familia Pérez', 'Familia Soto')) = 2, 'DELETE físico bloqueado');
set role authenticated;

-- ---------------------------------------------------------------- Televisor
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into ctx select 'code', code from public.start_device_pairing('TV Cocina', 'google_tv');
select pg_temp.assert((select v from ctx where k='code') ~ '^[A-HJ-NP-Z2-9]{8}$', 'formato de código');
select pg_temp.assert((select count(*) from public.events) = 0, 'TV sin vincular no ve nada');

-- Código erróneo => null y registra intento fallido
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select pg_temp.assert((select count(*) from public.preview_device_pairing('ZZZZZZZZ', (select v::uuid from ctx where k='famA'))) = 0, 'código inválido');
insert into ctx select 'confirmation', confirmation_id::text from public.preview_device_pairing((select v from ctx where k='code'), (select v::uuid from ctx where k='famA'));
insert into ctx select 'dev', public.claim_device_pairing((select v::uuid from ctx where k='confirmation'), (select v::uuid from ctx where k='famA'))::text;
select pg_temp.assert((select v from ctx where k='dev') is not null, 'vinculación correcta');
-- El código no se puede reutilizar
select pg_temp.assert(public.claim_device_pairing((select v::uuid from ctx where k='confirmation'), (select v::uuid from ctx where k='famA')) is null, 'código de un solo uso');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select pg_temp.assert((select count(*) from public.events) = 1, 'TV ve sólo el evento familiar (no el privado)');
select pg_temp.assert((select count(*) from public.list_items) = 1, 'TV ve la lista');
-- TV no puede escribir tablas directamente
do $$ begin
  insert into public.list_items (family_id, list_id, name)
    select (select v::uuid from ctx where k='famA'), (select v::uuid from ctx where k='listA'), 'desde TV';
  raise exception 'ASSERT FALLÓ: TV escribió directo';
exception when insufficient_privilege then null; end $$;
-- ...pero sí marcar vía RPC
select public.device_toggle_list_item((select id from public.list_items limit 1), true);
select pg_temp.assert((select checked from public.list_items limit 1), 'TV marcó ítem vía RPC');
select public.device_heartbeat();
do $$ begin
  perform public.create_family('TV family', 'x');
  raise exception 'ASSERT FALLÓ: TV creó familia';
exception when insufficient_privilege then null; end $$;

-- Revocación
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.revoke_device((select v::uuid from ctx where k='dev'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select pg_temp.assert((select count(*) from public.events) = 0, 'TV revocada pierde acceso');
select pg_temp.assert((select revoked_at is not null from public.devices), 'TV ve su propia revocación');
do $$ begin
  perform public.device_toggle_list_item((select v::uuid from ctx where k='listA'), true);
  raise exception 'ASSERT FALLÓ: TV revocada usó RPC';
exception when insufficient_privilege then null; end $$;

-- Usuario anónimo (sin sesión) no ve nada salvo feriados
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  perform count(*) from public.events;
  raise exception 'ASSERT FALLÓ: anon leyó eventos';
exception when insufficient_privilege then null; end $$;
reset role;
\echo '  ✔ RLS: aislamiento, roles, vinculación y revocación'
