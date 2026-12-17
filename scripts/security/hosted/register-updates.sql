-- Temporary fixture for ONLY the two fictional sites in Site Finder Staging.
-- Run as a single statement. Flip install to false for guarded removal.
-- The original staging schema has no change column. Never backfill a real one.
do $$
declare
  install constant boolean := true;
  tag constant text := 'sitefinder:synthetic-change-test:v1';
  birch constant uuid := '20000000-0000-4000-8000-000000000002';
  affected integer;
begin
  lock table public.ccs_projects in access exclusive mode nowait;
  lock table public.tenants,public.tenant_members,public.workspace_imports,
    public.workspace_register_reviews in share row exclusive mode nowait;
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.ccs_projects)<>2
    or (select count(*) from public.tenant_members)<>4
    or (select count(*) from auth.users)<>5
    or (select count(distinct split_part(email,'-',2)) from auth.users
      where email ~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')<>5
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status not in ('completed','failed','cancelled'))
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or to_regclass('public.outreach_mailbox_state') is not null
    or exists(select from pg_trigger where not tgisinternal
      and tgrelid in ('public.ccs_projects'::regclass,'public.workspace_imports'::regclass))
    or exists(select from pg_constraint where contype='f' and confdeltype not in ('a','r')
      and confrelid='public.workspace_imports'::regclass)
    or exists(select from pg_class where not relrowsecurity and oid in
      ('public.ccs_projects'::regclass,'public.workspace_imports'::regclass,
       'public.workspace_register_reviews'::regclass))
    or (select count(*) from public.workspace_imports)<>(case when install then 4 else 5 end)
    or (select count(*) from public.workspace_register_reviews)<>2
    or (select count(distinct t.id) from public.ccs_projects p join public.tenants t on t.id=p.tenant_id
      join public.workspace_imports i on i.tenant_id=t.id and i.imported_at=p.first_seen_at
        and not i.baseline and i.new_projects=1 and i.accepted=1
      join public.workspace_imports b on b.tenant_id=t.id and b.baseline and b.imported_at<p.first_seen_at
      join public.workspace_register_reviews r on r.tenant_id=t.id
        and r.captured_at=case when t.id=birch then i.captured_at else b.captured_at end
      join public.tenant_members m on m.tenant_id=t.id and m.user_id=r.user_id and m.role='admin'
      join auth.users u on u.id=m.user_id
      where p.project_id='42' and p.is_active and p.discovered_after_baseline
        and p.first_seen_at<p.detail_last_checked_at and p.detail_last_checked_at<=now()
        and (t.id,t.slug,p.project_name,split_part(u.email,'-',2)) in (
          ('20000000-0000-4000-8000-000000000001','alder-test','Alder Mill','alpha'),
          (birch,'birch-test','Birch Hall','beta')))<>2
    then raise exception 'Expected idle synthetic review pair'; end if;

  if install then
    alter table public.ccs_projects add column last_changed_at timestamptz;
    execute format('comment on column public.ccs_projects.last_changed_at is %L',tag);
    -- Simulate one later source change at the previously seeded Birch check.
    update public.ccs_projects set last_changed_at=case when tenant_id=birch
      then detail_last_checked_at else first_seen_at end;
    insert into public.workspace_imports(tenant_id,captured_at,imported_at,baseline,
      accepted,new_projects,changed_projects)
      select tenant_id,last_changed_at,last_changed_at,false,1,0,1
      from public.ccs_projects where tenant_id=birch;
  else
    if not exists(select from pg_attribute where attrelid='public.ccs_projects'::regclass
        and attname='last_changed_at' and atttypid='timestamptz'::regtype
        and not attnotnull and not atthasdef and attacl is null
        and not exists(select from pg_depend d where d.refclassid='pg_class'::regclass
          and d.refobjid=attrelid and d.refobjsubid=attnum)
        and col_description(attrelid,attnum)=tag)
      or exists(select from public.ccs_projects where last_changed_at is distinct from
        case when tenant_id=birch then detail_last_checked_at else first_seen_at end)
      then raise exception 'Unexpected synthetic change history'; end if;
    delete from public.workspace_imports i using public.ccs_projects p
      where p.tenant_id=birch and i.tenant_id=p.tenant_id
        and i.captured_at=p.last_changed_at and i.imported_at=p.last_changed_at
        and not i.baseline and i.accepted=1 and i.new_projects=0 and i.changed_projects=1;
    get diagnostics affected = row_count;
    if affected<>1 then raise exception 'Unexpected synthetic receipt'; end if;
    alter table public.ccs_projects drop column last_changed_at restrict;
  end if;
  notify pgrst,'reload schema';
end $$;
