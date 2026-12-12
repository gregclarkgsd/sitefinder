-- Test doubles only. Run in a new disposable cluster, never on Supabase.
do $$
begin
  if current_database() not in ('sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' then raise exception 'Offline only'; end if;
end $$;
-- Local, blank cluster only. No credentials, external services or network extensions.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema extensions;
create publication supabase_realtime;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,
  deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false);
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
grant usage on schema auth, extensions to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
