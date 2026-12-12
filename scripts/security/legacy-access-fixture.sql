-- Disposable cluster only. Supply the path of the reviewed migration with -v migration=...
-- Bootstrap exact role names in a blank local PostgreSQL 15+ database, never Supabase.
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.ccs_project_schedule(id int);
alter table public.ccs_project_schedule enable row level security;
create policy schedule_read on public.ccs_project_schedule for select to anon, authenticated using (true);
insert into public.ccs_project_schedule values (1);
grant all on public.ccs_project_schedule to anon, authenticated, service_role;
-- Clean schema first.
\i :migration
do $fixture$
declare name text;
begin
  foreach name in array array[
    'agent_definitions','agent_tasks','applications','clients','communications',
    'compliance','contacts','documents','invoices','projects','variations','workforce',
    '_p3_batch_scratch','_p3_co7','_p3_hist_scratch','_p3_send_batch'
  ] loop
    execute format('create table public.%I (id int)', name);
    if left(name,1)<>'_' then
      execute format('alter table public.%I enable row level security',name);
      execute format('create policy %I on public.%I for select to anon using (true)','anon_read_'||name,name);
    end if;
  end loop;
  foreach name in array array[
    'v_aged_by_contractor','v_commercial_opportunities','v_profitability_dashboard',
    'v_programme_risks','v_relationship_health'
  ] loop
    execute format('create view public.%I as select * from public.projects',name);
  end loop;
end $fixture$;
create function public.set_updated_at() returns trigger language plpgsql as 'begin return new; end';
grant all on all tables in schema public to anon, authenticated, service_role;
-- Legacy layout, then replay.
\i :migration
\i :migration
do $verify$
declare
  r record;
  client text;
  checked int := 0;
begin
  for r in select * from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v') loop
    checked := checked+1;
    if r.relkind='r' and not r.relrowsecurity then raise exception 'RLS disabled: %',r.relname; end if;
    if r.relkind='v' and not coalesce('security_invoker=true'=any(r.reloptions),false) then
      raise exception 'View bypass: %',r.relname;
    end if;
    foreach client in array array['anon','authenticated'] loop
      if has_table_privilege(client,r.oid,'SELECT') <> (r.relname='ccs_project_schedule')
        or has_table_privilege(client,r.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'Unexpected % access to %',client,r.relname;
      end if;
    end loop;
    if not has_table_privilege('service_role',r.oid,'SELECT') then raise exception 'Service access lost'; end if;
  end loop;
  if checked<>22 or exists(select from pg_policies where schemaname='public' and policyname like 'anon_read_%') then
    raise exception 'Incomplete legacy coverage';
  end if;
  if not exists(select from pg_proc where oid='public.set_updated_at()'::regprocedure
    and 'search_path=pg_catalog, pg_temp'=any(proconfig)) then raise exception 'Trigger path'; end if;
end $verify$;
set local role anon;
select 1/count(*) as schedule_visible from public.ccs_project_schedule;
set local role service_role;
insert into public._p3_batch_scratch values (1);
rollback;
