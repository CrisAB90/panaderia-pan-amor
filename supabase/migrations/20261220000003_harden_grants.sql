-- Endurecimiento de privilegios (defensa en profundidad además de RLS).
-- Supabase otorga por defecto ALL sobre las tablas de `public` a anon y authenticated.
-- FamilyHub no permite DELETE físico desde clientes (se usa soft delete) y anon sólo lee feriados.
revoke all on all tables in schema public from anon;
grant select on public.holidays to anon;
revoke delete, truncate, references, trigger on all tables in schema public from authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke delete, truncate, references, trigger on tables from authenticated;
alter default privileges in schema public revoke execute on functions from anon, public;

-- Tablas internas nunca accesibles desde la API.
revoke all on all tables in schema private from anon, authenticated;
