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
\ir import-setup.sql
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

-- A valid replacement can preserve both total and active counts. A delta
-- does not contain all historical sites and cannot correct this silently.
savepoint swapped_key;
update public.ccs_projects set project_id='site99'
  where tenant_id='20000000-0000-4000-8000-000000000001' and project_id='site43';
set session authorization sf_alder_import;
do $$ begin
  begin
    perform sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
      now()-interval '1 hour','[{"Id":"1","Name":"Would overwrite","LaId":"sample"},
        {"Id":"44","Name":"Would add","LaId":"sample"}]');
    raise exception 'Same-count catalogue substitution was accepted';
  exception when insufficient_privilege then
    if sqlerrm<>'Stored project references require reconciliation' then raise; end if;
  end;
end $$;
reset session authorization;
do $$ begin
  if (select count(*) from public.ccs_projects where is_active)<>4
    or not exists(select from public.ccs_projects where project_id='site99')
    or exists(select from public.ccs_projects where project_name like 'Would %')
    or (select count(*) from public.workspace_imports)<>6
    or exists(select from sitefinder_authz.ccs_licences where refreshed_at<>now()-interval '1 day')
    then raise exception 'Rejected delta changed the catalogue or receipt'; end if;
end $$;
set session authorization sf_birch_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000002',gen_random_uuid(),
  now()-interval '1 hour','[{"Id":"44","Name":"Other team","LaId":"sample"}]');
reset session authorization;
rollback to swapped_key;
\echo 'PASS same-count site substitution blocked, prior receipt retained and other workspace unaffected'

-- The latest batch can be smaller than the retained register. Make sure
-- a lost older key is detected even if this delta would recreate it.
savepoint missing_older;
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '3 hours','[{"Id":"1","Name":"Updated","LaId":"sample"}]');
reset session authorization;
do $$ begin
  if exists(select from sitefinder_authz.ccs_licences
      where catalogue_digest is distinct from sha256(convert_to(tenant_id::text||':'||last_batch::text||
        case importer when 'sf_alder_import' then ':site1,site43' else ':site1,site42' end,'UTF8')))
    or exists(select from unnest(array['anon','authenticated','service_role','sf_alder_import','sf_birch_import']) r
      where has_column_privilege(r,'sitefinder_authz.ccs_licences','catalogue_digest','select,update'))
    then raise exception 'Incorrect or exposed catalogue digest'; end if;
end $$;
delete from public.ccs_projects where project_id='site43';
set session authorization sf_alder_import;
do $$ begin
  begin
    perform sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
      now()-interval '2 hours','[{"Id":"43","Name":"Recreated","LaId":"sample"}]');
    raise exception 'Missing older project silently recreated';
  exception when insufficient_privilege then
    if sqlerrm<>'Stored project references require reconciliation' then raise; end if;
  end;
end $$;
reset session authorization;
do $$ begin
  if exists(select from public.ccs_projects where project_id='site43')
    or (select count(*) from public.workspace_imports)<>7
    then raise exception 'Rejected recovery advanced the import'; end if;
end $$;
rollback to missing_older;
\echo 'PASS private catalogue digest covers omitted prior publications and refuses silent recreation'

-- Simulate an extra write after the planned rows have been selected.
-- This invoker-only trigger exists within this fixture savepoint only.
savepoint extra_write;
create function sitefinder_authz.fixture_extra_site() returns trigger
language plpgsql set search_path='' as $$
begin
  insert into public.ccs_projects(tenant_id,project_id,project_name,local_authority,payload_hash,discovered_after_baseline)
    values(new.tenant_id,'site98','Unplanned',new.local_authority,'fixture',true);
  raise notice 'Simulated additional catalogue row';
  return new;
end $$;
create trigger fixture_extra_site after insert on public.ccs_projects
  for each row when (new.project_id='site44') execute function sitefinder_authz.fixture_extra_site();
set session authorization sf_alder_import;
do $$ begin
  begin
    perform sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
      now()-interval '1 hour','[{"Id":"44","Name":"Planned","LaId":"sample"}]');
    raise exception 'Extra project accepted alongside planned row';
  exception when insufficient_privilege then
    if sqlerrm<>'Stored project references require reconciliation' then raise; end if;
  end;
end $$;
reset session authorization;
do $$ begin
  if exists(select from public.ccs_projects where project_id in ('site44','site98'))
    or (select count(*) from public.workspace_imports)<>6
    or exists(select from sitefinder_authz.ccs_licences where refreshed_at<>now()-interval '1 day')
    then raise exception 'Unexpected project or receipt survived failed publication'; end if;
end $$;
rollback to extra_write;
\echo 'PASS unplanned write and planned publication both rolled back before receipt'

-- A rename followed by an identical import keeps the original reason.
do $$ begin
  if (select count(*) from public.ccs_projects where project_id='site1'
        and last_change_evidence=jsonb_build_object('at',last_changed_at,'kinds',array['name']))<>2
     or exists(select from public.ccs_projects where project_id<>'site1' and last_change_evidence is not null)
    then raise exception 'New or unchanged site replaced change evidence'; end if;
end $$;

savepoint optional_facts;
-- Keep prior receipt dates out of this calendar-boundary example.
update sitefinder_authz.ccs_licences set refreshed_at='2024-06-01T00:00:00Z'
  where importer='sf_alder_import';
set session authorization sf_alder_import;
do $$
declare
  team uuid:='20000000-0000-4000-8000-000000000001';
  marker jsonb:='{"Id":"1","Name":"Updated","LaId":"sample","SiteId":1}';
  invalid jsonb;
  batch jsonb;
begin
  for invalid in select value from jsonb_array_elements(
    '[{"held":true},{"SiteID":2},{"SiteId":null},{"SiteID":["1"]}]') loop
    begin
      perform sitefinder_authz.import_ccs(team,gen_random_uuid(),'2024-07-01T23:01Z',
        jsonb_build_array(marker||invalid));
      raise exception 'Held or ambiguous source accepted';
    exception when raise_exception then
      if sqlerrm<>'Invalid or out-of-territory CCS marker' then raise; end if;
    end;
  end loop;
  select jsonb_agg(marker||item||jsonb_build_object('Id',(900+i)::text,'SiteId',900+i))
    into batch from jsonb_array_elements('[
      {"ProjectType":"Éducation","PublicationDate":"2024-07-02"},
      {"ProjectType":"Health & care","PublicationDate":"2024-07-03"},
      {"ProjectType":"Unknown","PublicationDate":"2024-02-29"},
      {"ProjectType":"Housing ","PublicationDate":"2024-02-30"},
      {"ProjectType":"Private@example.test","PublicationDate":"2024-07-01T02:00Z"},
      {"ProjectType":["Retail"],"PublicationDate":20240701},
      {"ProjectType":"Office\nBlock","PublicationDate":"yesterday"},
      {"ProjectType":null,"LastVisitDate":"2024-01-01","Sector":"Retail"}
    ]') with ordinality as t(item,i);
  perform sitefinder_authz.import_ccs(team,gen_random_uuid(),'2024-07-01T23:15Z',batch);
  perform sitefinder_authz.import_ccs(team,gen_random_uuid(),'2024-07-01T23:20Z',
    jsonb_build_array(marker||'{"PublicationDate":"2024-02-29"}'));
end $$;
reset session authorization;
do $$ begin
  if (select count(*) from public.ccs_projects where source_data ? 'ProjectType')<>2
    or (select count(*) from public.ccs_projects where source_data ? 'PublicationDate')<>3
    or not exists(select from public.ccs_projects where project_id='site901'
      and source_data @> '{"ProjectType":"Éducation","PublicationDate":"2024-07-02"}')
    or not exists(select from public.ccs_projects where project_id='site902'
      and source_data->>'ProjectType'='Health & care' and not source_data ? 'PublicationDate')
    or not exists(select from public.ccs_projects where project_id='site903'
      and source_data->>'PublicationDate'='2024-02-29' and not source_data ? 'ProjectType')
    or not exists(select from public.ccs_projects where project_id='site1' and not discovered_after_baseline
      and last_change_evidence->'kinds'='["publication"]')
    then raise exception 'Optional source facts lost or inferred'; end if;
end $$;
set session authorization sf_alder_import;
do $$
declare
  team uuid:='20000000-0000-4000-8000-000000000001';
  marker jsonb:='[{"Id":"1","Name":"Updated","LaId":"sample","PublicationDate":"2024-02-29","ProjectType":"Retail"}]';
begin
  if sitefinder_authz.import_ccs(team,gen_random_uuid(),'2024-07-01T23:25Z',marker)
      <> '{"baseline":false,"accepted":1,"new":0,"changed":1,"withheld":0}'::jsonb
    then raise exception 'Type correction did not change the old job'; end if;
  if sitefinder_authz.import_ccs(team,gen_random_uuid(),'2024-07-01T23:30Z',marker)
      <> '{"baseline":false,"accepted":1,"new":0,"changed":0,"withheld":0}'::jsonb
    then raise exception 'Type replay counted twice'; end if;
end $$;
reset session authorization;
do $$ begin
  if not exists(select from public.ccs_projects where project_id='site1' and not discovered_after_baseline
    and source_data->>'ProjectType'='Retail' and last_change_evidence->'kinds'='["project_type"]')
    then raise exception 'Type replay replaced change reason'; end if;
end $$;
rollback to optional_facts;
\echo 'PASS optional marker facts, UK capture day, held and conflicting aliases, type correction and replay'

savepoint classified;
update sitefinder_authz.ccs_licences set site_details=true where importer='sf_alder_import';
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '4 hours','[{"Id":"1","Name":"Updated","LaId":"sample","MainContractorId":10,
    "Detail":{"Id":"1","LaId":"sample","SiteClosed":false,"SiteManagerFirstName":"Old","SiteEndDate":"2027-01-01"}}]');
reset session authorization;
do $$ begin
  if not exists(select from public.ccs_projects where project_id='site1'
      and last_change_evidence=jsonb_build_object('at',last_changed_at,'kinds',array['contractor','details_added']))
    then raise exception 'Detail arrival reported a contact change'; end if;
end $$;
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '3 hours','[{"Id":"1","Name":"Updated","LaId":"sample","MainContractorId":11,"Client":"Other",
    "Detail":{"Id":"1","LaId":"sample","SiteClosed":true,"SiteManagerPhone":"example","SiteEndDate":"2027-03-01"}}]');
reset session authorization;
do $$ begin
  if not exists(select from public.ccs_projects where project_id='site1' and tenant_id='20000000-0000-4000-8000-000000000001'
      and last_change_evidence=jsonb_build_object('at',last_changed_at,'kinds',array['contractor','client','status','programme','contact']))
    or not exists(select from public.ccs_projects where project_id='site1' and tenant_id='20000000-0000-4000-8000-000000000002'
      and last_change_evidence=jsonb_build_object('at',last_changed_at,'kinds',array['name']))
    then raise exception 'Unexpected change evidence or workspace overlap'; end if;
end $$;
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '2 hours','[{"Id":"1","Name":"Updated","LaId":"sample","MainContractorId":12,"Client":"Other"}]');
reset session authorization;
do $$ begin
  if not exists(select from public.ccs_projects where project_id='site1'
      and last_change_evidence=jsonb_build_object('at',last_changed_at,'kinds',array['contractor','details_unavailable']))
    then raise exception 'Missing detail reported an invented change'; end if;
end $$;
rollback to classified;

-- Both teams recover the same inactive site with identical source fields.
-- A return changes the existing row once, without queuing new outreach.
savepoint inactive_pair;
create temporary table prior_sites as select * from public.ccs_projects where project_id='site1';
update public.ccs_projects set is_active=false where project_id='site1';
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '1 hour','[{"Id":"site1","Name":"Updated","LaId":"sample"}]');
reset session authorization;
set session authorization sf_birch_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000002',gen_random_uuid(),
  now()-interval '1 hour','[{"Id":"1","Name":"Updated","LaId":"sample"}]');
reset session authorization;
do $$ begin
  if (select count(distinct p.tenant_id) from public.ccs_projects p
      join prior_sites old using(tenant_id,project_id)
      join public.workspace_imports i on i.tenant_id=p.tenant_id and i.captured_at=now()-interval '1 hour'
      where p.is_active and p.first_seen_at=old.first_seen_at and not p.discovered_after_baseline
        and p.last_changed_at>old.last_changed_at and p.payload_hash=old.payload_hash
        and p.last_change_evidence=jsonb_build_object('at',p.last_changed_at,'kinds',array['returned'])
        and i.changed_projects=1 and i.new_projects=0 and i.accepted=1)<>2
    or exists(select from public.outreach_leads) or exists(select from public.attio_sync_links)
    then raise exception 'Returning site not counted once for each contractor'; end if;
end $$;
rollback to inactive_pair;
\echo 'PASS latest source change categories, replay, unavailable detail and both returning sites'

-- A later restore must not give a baseline site another history.
do $$
declare team uuid; spelling text; violated text;
begin
  for team in select id from public.tenants loop
    foreach spelling in array array['1','site0001',U&'\00a0SiTe01\0009','0'] loop
      begin
        insert into public.ccs_projects(tenant_id,project_id,project_name,payload_hash,discovered_after_baseline)
          values(team,spelling,'Duplicate','fixture',false);
        raise exception 'Workspace accepted a second or noncanonical site key';
      exception when unique_violation or check_violation then
        get stacked diagnostics violated = constraint_name;
        if violated is distinct from (case when spelling='1' then 'workspace_ccs_number'
            else 'workspace_ccs_key' end) then raise; end if;
      end;
    end loop;
  end loop;
end $$;

\ir register-integrity.sql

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
