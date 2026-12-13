-- Synthetic staging only, once after register-history.sql and before worker activation.
-- One tracked trade per workspace project for this pilot. Never source from CCS JSON.
do $$
begin
  if to_regclass('public.lead_tracking') is null
    or (select count(*) from public.tenants)<>2
    or (select count(*) from public.ccs_projects)<>2
    or (select count(*) from public.ccs_projects p join public.tenants t on t.id=p.tenant_id
      where p.project_id='42' and (p.tenant_id,t.slug,p.project_name) in (
        ('20000000-0000-4000-8000-000000000001','alder-test','Alder Mill'),
        ('20000000-0000-4000-8000-000000000002','birch-test','Birch Hall')))<>2
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status in ('running','queued'))
    or exists(select from pg_trigger where tgrelid='public.ccs_projects'::regclass and not tgisinternal)
    or to_regprocedure('sitefinder_authz.session_current()') is null
    then raise exception 'Expected idle synthetic projects only'; end if;
end $$;

create table public.project_package_evidence (
  tenant_id uuid not null, project_id text not null,
  primary key (tenant_id,project_id),
  foreign key (tenant_id,project_id) references public.ccs_projects(tenant_id,project_id),
  trade text not null check (length(btrim(trade)) between 1 and 80),
  stage text not null check (stage in ('Tender','Live')),
  stage_source text not null check (length(btrim(stage_source)) between 1 and 160),
  awarded_to text check (length(btrim(awarded_to)) between 1 and 120),
  check ((stage='Live') = (awarded_to is not null)),
  quote_status text check (quote_status in ('Pricing','Returned')),
  priced_for text check (length(btrim(priced_for)) between 1 and 120),
  quote_source text check (length(btrim(quote_source)) between 1 and 160),
  check (num_nonnulls(quote_status,priced_for,quote_source) in (0,3)),
  trade_start_quarter text check (trade_start_quarter ~ '^[1-9][0-9]{3}-Q[1-4]$'),
  programme_source text check (length(btrim(programme_source)) between 1 and 160),
  check ((trade_start_quarter is null) = (programme_source is null)),
  buyer text check (length(btrim(buyer)) between 1 and 120),
  buyer_source text check (length(btrim(buyer_source)) between 1 and 160),
  check ((buyer is null) = (buyer_source is null))
);
alter table public.project_package_evidence enable row level security;
revoke all on public.project_package_evidence from public,anon,authenticated,service_role;
grant select on public.project_package_evidence to authenticated;
create policy read_package on public.project_package_evidence for select to authenticated
  using ((select sitefinder_authz.session_current()) and sitefinder_authz.is_tenant_member(tenant_id));

insert into public.project_package_evidence (tenant_id,project_id,trade,stage,stage_source)
  values ('20000000-0000-4000-8000-000000000001','42','Decorating','Tender','Tender bulletin · 4 Dec 2026');
insert into public.project_package_evidence
  (tenant_id,project_id,trade,stage,stage_source,awarded_to,quote_status,priced_for,
   quote_source,trade_start_quarter,programme_source,buyer,buyer_source)
  values ('20000000-0000-4000-8000-000000000002','42','Roofing','Live','Client award notice · 10 Dec 2026',
    'Fenbrook Build','Returned','Hillmere Projects','Returned quote · 18 Nov 2026',
    '2027-Q2','Roofing programme · 11 Dec 2026','Robin Vale · Project QS','Buying team confirmation · 11 Dec 2026');
notify pgrst,'reload schema';
