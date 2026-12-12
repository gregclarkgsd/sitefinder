-- Staging-only contract, after the two fixtures. No service keys or outbound jobs.
do $$
begin
  if (select count(*) from public.tenants)<>2 or
     (select count(*) from public.tenants where (id,slug) in
        (('20000000-0000-4000-8000-000000000001','alder-test'),
         ('20000000-0000-4000-8000-000000000002','birch-test')))<>2 or
     (select count(*) from public.tenant_members)<>4 or
     (select count(*) from auth.users)<>3 or
     exists(select from auth.users where email is null or email !~ '^sf-(alpha|beta|viewer)-[a-f0-9]+@example\.test$') or
     exists(select from auth.sessions) or exists(select from storage.buckets) or
     exists(select from pg_policies where schemaname='storage') or
     exists(select from pg_publication_tables where pubname='supabase_realtime') or
     exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    then raise exception 'Expected isolated staging baseline'; end if;
end $$;

-- An unexpired user token alone must not survive sign-out.
create function sitefinder_authz.session_current()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from auth.sessions s where s.user_id=auth.uid()
    and s.id=(auth.jwt()->>'session_id')::uuid and (s.not_after is null or s.not_after>statement_timestamp()))
$$;
revoke all on function sitefinder_authz.session_current() from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.session_current() to authenticated;

-- UPDATE and INSERT must both validate authorship. Keep only one SELECT path.
drop policy edit_notes on public.project_notes;
create policy write_notes on public.project_notes for insert to authenticated
  with check (sitefinder_authz.is_tenant_member(tenant_id,'member') and updated_by=(select auth.uid()));
create policy change_notes on public.project_notes for update to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id,'member'))
  with check (sitefinder_authz.is_tenant_member(tenant_id,'member') and updated_by=(select auth.uid()));
create policy remove_notes on public.project_notes for delete to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id,'member'));

-- Private, operator-seeded text files. No write, overwrite or delete policy.
create policy synthetic_sitefinder_files on storage.objects for select to authenticated
  using (bucket_id='sitefinder-phase-zero' and exists (
    select from public.tenant_members m where m.user_id=(select auth.uid())
      and m.tenant_id::text=split_part(name,'/',1)));

-- Only an opaque refresh hint, never project rows or delete payloads.
create table public.workspace_refresh (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id)
);
create index refresh_tenant on public.workspace_refresh(tenant_id);
alter table public.workspace_refresh enable row level security;
revoke all on public.workspace_refresh from public,anon,authenticated,service_role;
grant select,insert(tenant_id) on public.workspace_refresh to authenticated;
create policy read_refresh on public.workspace_refresh for select to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id));
create policy request_refresh on public.workspace_refresh for insert to authenticated
  with check (sitefinder_authz.is_tenant_member(tenant_id,'member'));
alter publication supabase_realtime add table public.workspace_refresh;
