-- Disposable, network-disabled local workspace fixture only. Not a hosted migration.
do $$ begin
  if current_database()<>'postgres' or inet_server_addr() is not null
     or not exists(select from pg_roles where rolname='sf_rest')
     or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
     or (select count(*) from public.tenants)<>2
     or (select count(*) from public.tenants where (id,slug) in
       (('20000000-0000-4000-8000-000000000001','alder-test'),
        ('20000000-0000-4000-8000-000000000002','birch-test')))<>2
     or (select count(*) from auth.users)<>5 or exists(select from auth.sessions)
     or (select count(*) from public.tenant_members)<>4
     then raise exception 'Expected idle local workspace fixture'; end if;
end $$;

create table public.workspace_personal_views (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  workspace_role text not null check (workspace_role in ('member','admin')),
  revision uuid not null default gen_random_uuid(),
  entries jsonb not null check (jsonb_typeof(entries)='array' and jsonb_array_length(entries)<=20
    and octet_length(entries::text)<=65536),
  primary key(tenant_id,user_id,workspace_role),
  foreign key(tenant_id,user_id) references public.tenant_members(tenant_id,user_id) on delete cascade
);
alter table public.workspace_personal_views enable row level security;
alter table public.workspace_personal_views force row level security;
revoke all on public.workspace_personal_views from public,anon,authenticated,service_role;
grant select,insert(tenant_id,workspace_role,entries),update(entries) on public.workspace_personal_views to authenticated;
-- The same predicate applies to old and new rows. No caller-supplied user or revision.
create policy private_register_views on public.workspace_personal_views for all to authenticated
  using ((select sitefinder_authz.session_current()) and user_id=(select auth.uid())
    and exists(select 1 from public.tenant_members m where m.tenant_id=workspace_personal_views.tenant_id
      and m.user_id=(select auth.uid()) and m.role=workspace_personal_views.workspace_role));
create function sitefinder_authz.rotate_views_revision() returns trigger
  language plpgsql security invoker set search_path='' as $$
begin
  new.revision=gen_random_uuid();
  return new;
end $$;
revoke all on function sitefinder_authz.rotate_views_revision() from public,anon,authenticated,service_role;
create trigger fresh_revision before update on public.workspace_personal_views
  for each row execute function sitefinder_authz.rotate_views_revision();
