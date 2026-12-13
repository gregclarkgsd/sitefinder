-- Synthetic two-login rehearsal only. Transaction ends before other tests.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from public.tenants)
    or exists(select from auth.users) or exists(select from public.ccs_projects)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Expected blank offline workspace overlay'; end if;
end $$;
create role sf_catalogue_writer nologin noinherit nobypassrls;
create role sf_alder_import login noinherit;
create role sf_birch_import login noinherit;
\ir ../../tenancy/import-ccs.sql
grant usage on schema sitefinder_authz to sf_alder_import,sf_birch_import;
grant execute on function sitefinder_authz.import_ccs(uuid,uuid,timestamptz,jsonb)
  to sf_alder_import,sf_birch_import;
insert into public.tenants(id,name,slug) values
  ('20000000-0000-4000-8000-000000000001','Alder','alder'),
  ('20000000-0000-4000-8000-000000000002','Birch','birch');
insert into sitefinder_authz.ccs_licences(tenant_id,importer,authorities,expires_at,enabled)
  select id,'sf_'||slug||'_import',array['sample'],now()+interval '1 day',true from public.tenants;
set session authorization sf_alder_import;
do $$ begin
  begin
    perform sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
      now()-interval '1 day','[{"Id":"1","Name":"Baseline","LaId":"sample"}]');
    raise exception 'Unreviewed history accepted for import';
  exception when insufficient_privilege then
    if sqlerrm<>'Source history review required' then raise; end if;
  end;
end $$;
reset session authorization;
insert into sitefinder_authz.ccs_history_holds(tenant_id,site_number)
  select id,case slug when 'alder' then '42' else '43' end from public.tenants;
update sitefinder_authz.ccs_licences set reviewed_hold_digest=sha256(convert_to(
  tenant_id::text||case importer when 'sf_alder_import' then ':42' else ':43' end,'UTF8'));
set session authorization sf_alder_import;
\ir import-login.sql
reset session authorization;
set session authorization sf_birch_import;
\ir import-login.sql
reset session authorization;

-- Same number of exclusions, but the wrong project. No partial writes.
update sitefinder_authz.ccs_history_holds set site_number='99' where site_number='42';
set session authorization sf_alder_import;
do $$ begin
  begin
    perform sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
      now(), '[{"Id":"42","Name":"Held","LaId":"sample"},{"Id":"44","Name":"Fresh","LaId":"sample"}]');
    raise exception 'Unreviewed replacement accepted';
  exception when insufficient_privilege then
    if sqlerrm<>'Source history review required' then raise; end if;
  end;
end $$;
reset session authorization;
do $$ begin
  if exists(select from unnest(array['anon','authenticated','service_role','sf_alder_import','sf_birch_import']) r
      where has_table_privilege(r,'sitefinder_authz.ccs_history_holds','select,insert,update,delete'))
    or (select count(*) from public.ccs_projects)<>4
    or (select count(*) from public.workspace_imports)<>6
    or exists(select from sitefinder_authz.ccs_licences where refreshed_at is distinct from now()-interval '1 day')
    or exists(select from public.tenants t where
      not exists(select from public.ccs_projects p where p.tenant_id=t.id and p.project_id='site1'
        and not discovered_after_baseline and project_name='Updated')
      or not exists(select from public.ccs_projects p where p.tenant_id=t.id and discovered_after_baseline
        and p.project_id=case t.slug when 'alder' then 'site43' else 'site42' end))
    or exists(select from public.outreach_leads) or exists(select from public.attio_sync_links)
    then raise exception 'Unexpected workspace publication after import'; end if;
end $$;
rollback;
\echo PASS: reviewed import and held project isolation for both logins
