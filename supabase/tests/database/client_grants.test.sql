begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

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
select * from finish();
rollback;
