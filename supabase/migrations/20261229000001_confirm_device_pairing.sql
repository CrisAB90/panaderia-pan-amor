-- Separar identificación de autorización. Nunca aceptar el código QR como canje directo.
create table private.pairing_confirmations (
  id uuid primary key default gen_random_uuid(),
  pairing_id uuid not null references public.device_pairings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  device_name text not null,
  platform public.device_platform not null,
  expires_at timestamptz not null,
  unique (pairing_id, user_id, family_id)
);
revoke all on private.pairing_confirmations from public, anon, authenticated;

create function public.preview_device_pairing(p_code text, p_family uuid)
returns table (confirmation_id uuid, pairing_id uuid, code text, device_name text,
               platform public.device_platform, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare pr public.device_pairings; v_confirmation uuid;
begin
  if not private.is_admin(p_family) or not exists (
    select 1 from auth.users u where u.id = auth.uid() and not u.is_anonymous
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from private.pairing_failures f
      where f.user_id = auth.uid() and f.failed_at > clock_timestamp() - interval '15 minutes') >= 10 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  select p.* into pr from public.device_pairings p
    where p.code = upper(replace(p_code, '-', '')) and p.claimed_at is null and p.expires_at > clock_timestamp()
    for update;
  if not found then
    insert into private.pairing_failures (user_id) values (auth.uid());
    return;
  end if;
  delete from private.pairing_confirmations c where c.user_id = auth.uid() and c.expires_at <= clock_timestamp();
  insert into private.pairing_confirmations (pairing_id, user_id, family_id, device_name, platform, expires_at)
    values (pr.id, auth.uid(), p_family, pr.device_name, pr.platform, pr.expires_at)
    on conflict on constraint pairing_confirmations_pairing_id_user_id_family_id_key do update
      set id = gen_random_uuid(), device_name = excluded.device_name, platform = excluded.platform, expires_at = excluded.expires_at
    returning id into v_confirmation;
  return query select v_confirmation, pr.id, pr.code, pr.device_name, pr.platform, pr.expires_at;
end $$;

-- Cambia la firma: clientes antiguos fallan de forma segura y deben actualizarse.
drop function public.claim_device_pairing(text, uuid);
create function public.claim_device_pairing(p_confirmation uuid, p_family uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare pr public.device_pairings; receipt private.pairing_confirmations; v_device uuid;
begin
  if not private.is_admin(p_family) or not exists (
    select 1 from auth.users u where u.id = auth.uid() and not u.is_anonymous
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from private.pairing_failures f
      where f.user_id = auth.uid() and f.failed_at > clock_timestamp() - interval '15 minutes') >= 10 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  -- Mismo orden de bloqueo que preview/start: solicitud antes de confirmación.
  select p.* into pr from public.device_pairings p
    join private.pairing_confirmations c on c.pairing_id = p.id
    where c.id = p_confirmation and c.user_id = auth.uid() and c.family_id = p_family
    for update of p;
  if found then
    select c.* into receipt from private.pairing_confirmations c
      where c.id = p_confirmation and c.user_id = auth.uid() and c.family_id = p_family for update;
  end if;
  -- clock_timestamp comprueba el vencimiento también después de esperar un bloqueo.
  if receipt.id is null or pr.claimed_at is not null or pr.expires_at <= clock_timestamp()
      or receipt.expires_at <= clock_timestamp() or pr.device_name <> receipt.device_name or pr.platform <> receipt.platform then
    insert into private.pairing_failures (user_id) values (auth.uid());
    return null;
  end if;
  insert into public.devices (family_id, device_user_id, name, platform, paired_by)
    values (p_family, pr.device_user_id, pr.device_name, pr.platform, auth.uid())
    on conflict (device_user_id) do update
      set family_id = excluded.family_id, name = excluded.name, platform = excluded.platform,
          paired_by = excluded.paired_by, paired_at = clock_timestamp(), revoked_at = null, revoked_by = null
    returning id into v_device;
  update public.device_pairings set claimed_at = clock_timestamp(), claimed_by = auth.uid(), device_id = v_device where id = pr.id;
  delete from private.pairing_confirmations where pairing_id = pr.id;
  return v_device;
end $$;

-- Cancelar sólo descarta la autorización del usuario; el QR permanece disponible hasta vencer.
create function public.cancel_device_pairing(p_confirmation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  delete from private.pairing_confirmations where id = p_confirmation and user_id = auth.uid();
end $$;

revoke all on function public.preview_device_pairing(text, uuid), public.claim_device_pairing(uuid, uuid),
  public.cancel_device_pairing(uuid) from public, anon;
grant execute on function public.preview_device_pairing(text, uuid), public.claim_device_pairing(uuid, uuid),
  public.cancel_device_pairing(uuid) to authenticated;
