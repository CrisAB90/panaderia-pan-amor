-- Confirmación de TV: usar PostgreSQL desechable; sin credenciales de producción.
\set ON_ERROR_STOP 1
create temporary table pair_ctx (k text primary key, v text);
grant all on pair_ctx to authenticated;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is distinct from true then raise exception 'ASSERT FALLÓ: %', msg; end if; end $$;
insert into auth.users (id, email, is_anonymous) values
 ('10000000-0000-0000-0000-000000000001', 'owner-pair@example.com', false),
 ('10000000-0000-0000-0000-000000000002', 'admin-pair@example.com', false),
 ('10000000-0000-0000-0000-000000000003', 'adult-pair@example.com', false),
 ('10000000-0000-0000-0000-000000000004', 'child-pair@example.com', false),
 ('10000000-0000-0000-0000-000000000005', null, true);
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
insert into pair_ctx select 'family', public.create_family('Pair A', 'Owner')::text;
insert into pair_ctx select 'familyB', public.create_family('Pair B', 'Owner')::text;
insert into pair_ctx select 'inviteAdmin', public.create_invitation((select v::uuid from pair_ctx where k='family'), null, 'admin');
insert into pair_ctx select 'inviteAdult', public.create_invitation((select v::uuid from pair_ctx where k='family'), null, 'adult');
insert into pair_ctx select 'inviteChild', public.create_invitation((select v::uuid from pair_ctx where k='family'), null, 'child');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
select public.accept_invitation((select v from pair_ctx where k='inviteAdmin'), 'Admin');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', false);
select public.accept_invitation((select v from pair_ctx where k='inviteAdult'), 'Adult');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', false);
select public.accept_invitation((select v from pair_ctx where k='inviteChild'), 'Child');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000005', false);
insert into pair_ctx select 'code', code from public.start_device_pairing('TV sala', 'google_tv');
select pg_temp.assert((select count(*) from public.events) = 0, 'TV sin confirmar no ve datos');
-- TV y menores no pueden identificar códigos.
do $$ begin
 perform public.preview_device_pairing((select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: TV identificó';
exception when insufficient_privilege then null; end $$;
-- Aun una sesión anónima con membresía admin no puede autorizar TVs.
reset role;
insert into public.family_members (family_id, user_id, display_name, role)
 values ((select v::uuid from pair_ctx where k='family'), '10000000-0000-0000-0000-000000000005', 'TV admin', 'admin');
set role authenticated;
do $$ begin
 perform public.preview_device_pairing((select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: sesión anónima admin identificó';
exception when insufficient_privilege then null; end $$;
do $$ begin
 perform public.claim_device_pairing(gen_random_uuid(), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: sesión anónima admin confirmó';
exception when insufficient_privilege then null; end $$;
reset role;
delete from public.family_members where user_id = '10000000-0000-0000-0000-000000000005';
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', false);
do $$ begin
 perform public.preview_device_pairing((select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: menor identificó';
exception when insufficient_privilege then null; end $$;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', false);
do $$ begin
 perform public.preview_device_pairing((select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: adulto identificó';
exception when insufficient_privilege then null; end $$;
-- Owner identifica; no se crea ningún dispositivo y no se consume el código.
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
create temporary table identity_preview as select * from public.preview_device_pairing(
 (select lower(v) from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
insert into pair_ctx select 'receipt', confirmation_id::text from identity_preview;
select pg_temp.assert((select device_name = 'TV sala' and platform = 'google_tv' and expires_at > now() from identity_preview), 'identidad segura');
select pg_temp.assert((select count(*) from public.devices where family_id = (select v::uuid from pair_ctx where k='family')) = 0, 'preview no vincula');
select pg_temp.assert(to_regprocedure('public.claim_device_pairing(text,uuid)') is null, 'no existe canje directo por QR');
select pg_temp.assert(not has_function_privilege('anon', 'public.preview_device_pairing(text,uuid)', 'EXECUTE'), 'anon sin preview');
select pg_temp.assert(not has_function_privilege('anon', 'public.claim_device_pairing(uuid,uuid)', 'EXECUTE'), 'anon sin confirmación');
do $$ begin
 perform count(*) from private.pairing_confirmations;
 raise exception 'ASSERT FALLÓ: acceso directo a confirmaciones';
exception when insufficient_privilege then null; end $$;
-- Confirmación ligada a familia y usuario. Otro usuario no puede cancelarla.
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='familyB')) is null, 'confirmación no cruza familia aunque el usuario administre ambas');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'otro admin no usa confirmación del owner');
select public.cancel_device_pairing((select v::uuid from pair_ctx where k='receipt'));
reset role;
select pg_temp.assert(exists(select 1 from private.pairing_confirmations where id = (select v::uuid from pair_ctx where k='receipt')), 'cancelación ajena no afecta');
-- Pérdida de permisos después de preview: se revalida en confirmación.
update public.family_members set role = 'adult' where user_id = '10000000-0000-0000-0000-000000000001'
 and family_id = (select v::uuid from pair_ctx where k='family');
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
do $$ begin
 perform public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'), (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: permisos obsoletos';
exception when insufficient_privilege then null; end $$;
reset role;
update public.family_members set role = 'owner' where user_id = '10000000-0000-0000-0000-000000000001'
 and family_id = (select v::uuid from pair_ctx where k='family');
set role authenticated;
-- Cancelación invalida el recibo pero no el QR; otra revisión obtiene recibo nuevo.
select public.cancel_device_pairing((select v::uuid from pair_ctx where k='receipt'));
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'confirmación cancelada no vincula');
update pair_ctx set v = (select confirmation_id::text from public.preview_device_pairing(
 (select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'))) where k='receipt';
select pg_temp.assert((select v from pair_ctx where k='receipt') is not null, 'QR disponible después de cancelar');
-- Vence el recibo después de identificar.
reset role;
update private.pairing_confirmations set expires_at = clock_timestamp() - interval '1 second'
 where id = (select v::uuid from pair_ctx where k='receipt');
set role authenticated;
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'recibo vencido no vincula');
update pair_ctx set v = (select confirmation_id::text from public.preview_device_pairing(
 (select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'))) where k='receipt';
-- Regenerar en TV invalida la revisión anterior (aunque el recibo no haya vencido).
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000005', false);
update pair_ctx set v = (select code from public.start_device_pairing('TV sala', 'web_tv')) where k='code';
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'renovación invalida recibo');
-- Vence también la solicitud: preview y confirmación deben rechazarla.
update pair_ctx set v = (select confirmation_id::text from public.preview_device_pairing(
 (select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'))) where k='receipt';
reset role;
update public.device_pairings set expires_at = clock_timestamp() - interval '1 second'
 where code = (select v from pair_ctx where k='code');
set role authenticated;
select pg_temp.assert((select count(*) from public.preview_device_pairing((select v from pair_ctx where k='code'),
 (select v::uuid from pair_ctx where k='family'))) = 0, 'QR vencido no identifica');
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'QR vencido no confirma');
-- Admin confirma; los demás recibos quedan inutilizables.
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000005', false);
update pair_ctx set v = (select code from public.start_device_pairing('TV final', 'web_tv')) where k='code';
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
update pair_ctx set v = (select confirmation_id::text from public.preview_device_pairing(
 (select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'))) where k='receipt';
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
insert into pair_ctx select 'adminReceipt', confirmation_id::text from public.preview_device_pairing(
 (select v from pair_ctx where k='code'), (select v::uuid from pair_ctx where k='family'));
insert into pair_ctx select 'device', public.claim_device_pairing((select v::uuid from pair_ctx where k='adminReceipt'),
 (select v::uuid from pair_ctx where k='family'))::text;
select pg_temp.assert((select name = 'TV final' from public.devices where id = (select v::uuid from pair_ctx where k='device')), 'admin confirma TV identificada');
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='adminReceipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'un solo uso');
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
select pg_temp.assert(public.claim_device_pairing((select v::uuid from pair_ctx where k='receipt'),
 (select v::uuid from pair_ctx where k='family')) is null, 'otra confirmación ya consumida no vincula');
reset role;
select pg_temp.assert((select count(*) from private.pairing_confirmations where pairing_id in
 (select id from public.device_pairings where code = (select v from pair_ctx where k='code'))) = 0, 'canje limpia recibos de esa solicitud');
-- Intentos fallidos del preview también activan la protección existente.
delete from private.pairing_failures where user_id = '10000000-0000-0000-0000-000000000001';
set role authenticated;
do $$ begin
 for i in 1..10 loop
  perform public.preview_device_pairing('ZZZZZZZZ', (select v::uuid from pair_ctx where k='family'));
 end loop;
end $$;
do $$ begin
 perform public.preview_device_pairing('ZZZZZZZZ', (select v::uuid from pair_ctx where k='family'));
 raise exception 'ASSERT FALLÓ: preview sin límite de intentos';
exception when sqlstate '54000' then null; end $$;
reset role;
\echo '  ✔ Confirmación: identificación, cancelación, expiración, permisos, familia, usuario y uso único'
