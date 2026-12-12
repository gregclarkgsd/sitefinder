begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select ok(not exists (
  select from pg_class where relnamespace='public'::regnamespace and relkind='r'
  and (has_table_privilege('authenticated',oid,'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
    or has_table_privilege('anon',oid,'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN'))
), 'browser roles have no structural or maintenance privileges');
select ok(not exists (
  select from pg_class where relnamespace='public'::regnamespace and relkind='r'
  and (has_table_privilege('anon',oid,'INSERT,UPDATE,DELETE')
    or has_any_column_privilege('anon',oid,'INSERT,UPDATE'))
), 'anonymous clients cannot write business data');
select ok(not exists (
  select from pg_class where relnamespace='public'::regnamespace and relkind='r'
  and relname in ('ccs_projects','ccs_sync_runs','outreach_reply_outcomes')
  and has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE')
), 'feed and outcome imports are read-only to the browser');
select ok(has_table_privilege('authenticated','public.project_notes','INSERT')
  and has_table_privilege('authenticated','public.project_tasks','UPDATE'),
  'normal project work retains required grants');
select ok(has_table_privilege('authenticated','public.outreach_communications','INSERT')
  and not has_table_privilege('authenticated','public.outreach_communications','UPDATE,DELETE'),
  'communication history remains append-only');
select ok(has_table_privilege('anon','public.ccs_project_schedule','SELECT')
  and has_table_privilege('service_role','public.ccs_projects','INSERT'),
  'existing schedule reader and feed importer retain required grants');
select ok(not exists (
  select from unnest(array['ccs_projects','ccs_sync_runs','ccs_project_schedule']) as t(tbl)
  cross join unnest(array['SELECT','INSERT','UPDATE']) as p(priv)
  where not has_table_privilege('service_role', 'public.' || tbl, priv)
), 'importer can read, insert and update each feed table');
select ok(has_table_privilege('service_role','public.outreach_leads','SELECT')
  and has_table_privilege('service_role','public.outreach_leads','INSERT'),
  'invoker trigger can check and queue new leads');
select ok(not exists (
  select from unnest(array['ccs_projects','ccs_sync_runs','lead_tracking','project_notes',
    'project_tasks','saved_projects','outreach_leads','outreach_communications',
    'outreach_suppressions','outreach_reply_outcomes']) as t(tbl)
  where has_table_privilege('anon', 'public.' || tbl, 'SELECT')
    or has_any_column_privilege('anon', 'public.' || tbl, 'SELECT')
), 'bootstrap does not expose private project or outreach records anonymously');
select * from finish();
rollback;
