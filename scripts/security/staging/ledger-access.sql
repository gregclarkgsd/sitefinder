-- Historical single-company policies only. Test effective grants separately
-- from what a role can actually see after row filtering.
begin isolation level repeatable read read only;
set local search_path = pg_catalog;
do $$ begin
  if current_database() not in ('sf_ci','sf_recovery') or inet_server_addr() is not null
     or current_setting('listen_addresses') <> ''
     or exists (select from pg_extension where extname in ('pg_net','pg_cron'))
     then raise exception 'Offline fixture only'; end if;
  if exists (select from pg_class where relnamespace='public'::regnamespace
      and relkind in ('r','p') and not relrowsecurity)
     then raise exception 'Public table without RLS'; end if;
  if exists (
    select from (values ('anon'),('authenticated')) as client(who)
    where has_table_privilege(who, 'public.ccs_project_schedule',
      'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    or has_table_privilege(who,'public.ccs_projects',
      'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))
    then raise exception 'Unexpected project or schedule access'; end if;
  if exists (
    select from (values ('public.ccs_projects'), ('public.ccs_project_schedule'),
      ('public.ccs_sync_runs')) as importer(tbl)
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) as required(priv)
    where not has_table_privilege('service_role',tbl,priv))
    then raise exception 'Importer access incomplete'; end if;
  if (select array_agg(tablename::text order by tablename) from pg_publication_tables
      where pubname='supabase_realtime' and schemaname='public') is distinct from
      array['research_candidates','research_events','research_runs','research_tasks']
    then raise exception 'Unexpected research publication'; end if;
end $$;
set local role anon;
select count(*) from public.ccs_project_schedule;
reset role;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001","email":"operator@example.test"}';
select count(*) from public.ccs_projects;
select count(*) from public.project_notes;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001","email":"fixture@gsdecorating.com"}';
select count(*) from public.ccs_projects;
select count(*) from public.project_notes;
select count(*) from public.outreach_leads;
select count(*) from public.outreach_suppressions;
select count(*) from public.outreach_communications;
rollback;
