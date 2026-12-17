-- Optional synthetic projection after register-history.sql. Run atomically
-- on idle Site Finder Staging only. No importer, writer, triggers or workers.
do $$
begin
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.ccs_projects)<>2
    or (select count(*) from public.ccs_projects p join public.tenants t on t.id=p.tenant_id
      where p.project_id='42' and p.is_active and p.discovered_after_baseline
        and p.first_seen_at < p.detail_last_checked_at and p.detail_last_checked_at <= now()
        and (t.id,t.slug,p.project_name) in (
          ('20000000-0000-4000-8000-000000000001','alder-test','Alder Mill'),
          ('20000000-0000-4000-8000-000000000002','birch-test','Birch Hall')))<>2
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or (select count(*) from public.tenant_members)<>4
    or (select count(*) from public.tenant_members m join auth.users u on u.id=m.user_id
        join public.tenants t on m.tenant_id=t.id
        where (m.role='admin' and t.slug='alder-test' and u.email like 'sf-alpha-%')
           or (m.role='admin' and t.slug='birch-test' and u.email like 'sf-beta-%')
           or (m.role='viewer' and u.email like 'sf-viewer-%'))<>4
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status in ('running','queued'))
    or to_regprocedure('sitefinder_authz.session_current()') is null
    then raise exception 'Expected idle synthetic staging with register history'; end if;
end $$;

-- Only the read columns used by lastImport() and reviewedThrough().
create table public.workspace_imports (
  tenant_id uuid not null references public.tenants(id),
  captured_at timestamptz not null,
  imported_at timestamptz not null check (imported_at >= captured_at),
  baseline boolean not null,
  accepted integer not null check (accepted>0),
  new_projects integer not null check (new_projects between 0 and accepted),
  changed_projects integer not null check (changed_projects between 0 and accepted-new_projects),
  primary key(tenant_id,captured_at)
);
create table public.workspace_register_reviews (
  tenant_id uuid not null,
  user_id uuid not null,
  captured_at timestamptz not null,
  primary key(tenant_id,user_id,captured_at),
  foreign key(tenant_id,user_id) references public.tenant_members(tenant_id,user_id) on delete cascade,
  foreign key(tenant_id,captured_at) references public.workspace_imports(tenant_id,captured_at)
);
create index workspace_review_source on public.workspace_register_reviews(tenant_id,captured_at);
alter table public.workspace_imports enable row level security;
alter table public.workspace_register_reviews enable row level security;
revoke all on public.workspace_imports,public.workspace_register_reviews from public,anon,authenticated,service_role;
grant select on public.workspace_imports,public.workspace_register_reviews to authenticated;
create policy own_imports on public.workspace_imports for select to authenticated
  using ((select sitefinder_authz.session_current()) and sitefinder_authz.is_tenant_member(tenant_id));
create policy my_reviews on public.workspace_register_reviews for select to authenticated
  using ((select sitefinder_authz.session_current()) and user_id=(select auth.uid())
    and sitefinder_authz.is_tenant_member(tenant_id,'member'));

-- Anchor to recorded fixture times, never the day the walkthrough is run.
-- One earlier snapshot, then the import in which job 42 first appeared.
insert into public.workspace_imports
  select tenant_id,first_seen_at-interval '2 days',first_seen_at-interval '1 day',true,1,0,0
    from public.ccs_projects
  union all
  select tenant_id,first_seen_at-interval '1 minute',first_seen_at,false,1,1,0
    from public.ccs_projects;
insert into public.workspace_register_reviews
  select m.tenant_id,m.user_id,i.captured_at
  from public.tenant_members m join public.tenants t on t.id=m.tenant_id
    join public.workspace_imports i on i.tenant_id=m.tenant_id
  where m.role='admin' and i.baseline=(t.slug='alder-test');
notify pgrst,'reload schema';
