-- Blank disposable PostgreSQL only. Never point at a Supabase project.
\set ON_ERROR_STOP 1
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key, email text, email_confirmed_at timestamptz,
  deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
\i :migration

insert into auth.users (id,email,email_confirmed_at) values
  ('10000000-0000-0000-0000-000000000001','one@example.test',now()),
  ('10000000-0000-0000-0000-000000000002','two@example.test',now()),
  ('10000000-0000-0000-0000-000000000003','three@example.test',null);
insert into public.tenants (id,name,slug) values
  ('20000000-0000-0000-0000-000000000001','First','first'),
  ('20000000-0000-0000-0000-000000000002','Second','second');
insert into public.tenant_members (tenant_id,user_id,role) values
  ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','admin'),
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','viewer'),
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','admin');

do $$
begin
  if has_any_column_privilege('anon','public.tenants','select,insert,update')
    or has_any_column_privilege('anon','public.tenant_members','select,insert,update')
    or has_schema_privilege('anon','sitefinder_authz','usage')
    or has_table_privilege('authenticated','public.tenant_members','insert,truncate') then
    raise exception 'unexpected client privileges';
  end if;
  begin
    delete from auth.users where email='one@example.test';
    raise exception 'orphaned tenant';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;
do $$
begin
  if exists (select from public.tenants) or exists (select from public.tenant_members) then
    raise exception 'missing identity can see data';
  end if;
end $$;
set local "request.jwt.claim.sub" = '10000000-0000-0000-0000-000000000001';
do $$
begin
  if (select count(*) from public.tenants) <> 2 then raise exception 'dual access missing'; end if;
  update public.tenants set name='Updated' where slug='first';
  if not found then raise exception 'own rename blocked'; end if;
  update public.tenants set name='Unexpected' where slug='second';
  if found then raise exception 'viewer renamed tenant'; end if;
  update public.tenant_members set role='admin' where role='viewer';
  if found then raise exception 'viewer promoted self'; end if;
  begin
    update public.tenant_members set role='member' where role='admin';
    raise exception 'last admin demoted';
  exception when check_violation then null;
  end;
end $$;

set local "request.jwt.claim.sub" = '10000000-0000-0000-0000-000000000002';
do $$
begin
  if (select count(*) from public.tenants) <> 1 or exists (select from public.tenants where slug='first')
    or (select count(*) from public.tenant_members) <> 2 then
    raise exception 'cross-tenant read';
  end if;
  delete from public.tenant_members where role='viewer';
  if not found then raise exception 'admin could not revoke access'; end if;
end $$;
set local "request.jwt.claim.sub" = '10000000-0000-0000-0000-000000000001';
do $$
begin
  if exists (select from public.tenants where slug='second')
    or (select count(*) from public.tenant_members) <> 1 then
    raise exception 'revocation did not take effect';
  end if;
end $$;
reset role;
rollback;
