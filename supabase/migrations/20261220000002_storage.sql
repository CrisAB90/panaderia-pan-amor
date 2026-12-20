-- Bucket privado para el modo marco fotográfico.
-- Ruta obligatoria: <family_id>/<archivo>. Sólo se aplica si existe Supabase Storage.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('family-photos', 'family-photos', false, 10485760, array['image/jpeg','image/png','image/webp'])
      on conflict (id) do nothing;

    execute $p$
      create policy family_photos_read on storage.objects for select to authenticated
        using (bucket_id = 'family-photos'
               and private.can_read(((storage.foldername(name))[1])::uuid))
    $p$;
    execute $p$
      create policy family_photos_insert on storage.objects for insert to authenticated
        with check (bucket_id = 'family-photos'
                    and private.can_write(((storage.foldername(name))[1])::uuid))
    $p$;
    execute $p$
      create policy family_photos_delete on storage.objects for delete to authenticated
        using (bucket_id = 'family-photos'
               and private.can_write(((storage.foldername(name))[1])::uuid))
    $p$;
  end if;
end $$;
