-- Rehearse handoff after transfer and before rollback. No live input.
set local time zone 'UTC';
create temp table feed_review (
  project text primary key, site text not null check(site ~ '^9[0-9]{23}$'),
  alder boolean not null, birch boolean not null, check(alder or birch)
) on commit drop;
revoke all on feed_review from public,anon,authenticated,service_role;
insert into feed_review select * from jsonb_to_recordset(:'feed_scope'::jsonb)
  as r(project text,site text,alder boolean,birch boolean);
\unset feed_scope
\if :{?swap_mapping}
  -- Preserve both reviewed site sets and counts; break only the binding.
  with pair as (
    select min(site) as a,max(site) as b from pg_temp.feed_review where alder and not birch
  )
  update pg_temp.feed_review set site=case site when a then b else a end
    from pair where site in (a,b);
\endif
select encode(sha256(convert_to(string_agg(project||':'||site||':'||alder::int||':'||birch::int,
  ',' order by project collate "C"),'UTF8')),'hex') = :'feed_mapping_digest' as mapping_ok
from pg_temp.feed_review
\gset
\if :mapping_ok
\else
  do $$ begin raise exception 'Recovery mapping changed'; end $$;
\endif
do $$ begin
  if current_database()<>'sf_restore' or current_setting('listen_addresses')<>''
    or exists(with refs as (
        select project_id from pg_temp.transfer where project_id is not null
        union select project_id from pg_temp.decisions
      ) select from refs full join pg_temp.feed_review r on r.project=refs.project_id
        where r.project is null or refs.project_id is null)
    or exists(select from pg_temp.feed_review group by site having
      count(*)>1 and not bool_and(alder and birch))
    -- A quarantine clears ownership, not the original candidate scopes.
    -- Check every decision (even a veto) and every actual destination.
    -- Without a mapped decision, both fictional teams must exclude the
    -- site. Never silently add a hold to another contractor's list.
    or exists(with candidates as (
        select project_id,tenant_id from pg_temp.decisions
        union select project_id,ownership from pg_temp.transfer
          where project_id is not null and ownership is not null
      )
      select from pg_temp.feed_review r
      left join candidates c on c.project_id=r.project
      left join public.tenants t on t.id=c.tenant_id
      where not case t.slug when 'alpha' then r.alder when 'beta' then r.birch
        else r.alder and r.birch end)
    then raise exception 'Incomplete or incompatible recovery scope'; end if;
end $$;
insert into sitefinder_authz.ccs_licences
  (tenant_id,importer,authorities,expires_at,enabled,site_details,reviewed_hold_digest)
  values ('20000000-0000-4000-8000-000000000001','sf_alder_import','{sample}',
    now()+interval '1 day',true,true,decode(:'feed_alder_digest','hex')),
    ('20000000-0000-4000-8000-000000000002','sf_birch_import','{sample}',
    now()+interval '1 day',true,true,decode(:'feed_birch_digest','hex'));
insert into sitefinder_authz.ccs_history_holds(tenant_id,site_number)
  select distinct t.id,r.site from pg_temp.feed_review r cross join public.tenants t
    where (t.slug='alpha' and r.alder) or (t.slug='beta' and r.birch);
-- Generate each provider batch independently of the destination hold table.
-- Only a synthetic marker and an unrelated new job reach the import login.
select jsonb_agg(jsonb_build_object('Id','site'||site,'Name','Old','LaId','sample',
  'Detail',jsonb_build_object('Id',site,'SiteClosed',false,'LaId','sample'))
  order by site) filter(where alder) as alder_delta,
  jsonb_agg(jsonb_build_object('Id',site,'Name','Old','LaId','sample',
  'Detail',jsonb_build_object('Id','site'||site,'SiteClosed',false,'LaId','sample'))
  order by site) filter(where birch) as birch_delta
from (select distinct site,alder,birch from pg_temp.feed_review) f
\gset
set session authorization sf_alder_import;
\set delta :alder_delta
\set team '20000000-0000-4000-8000-000000000001'
\set fresh '8001'
\set expected 21
\ir recovery-delta.sql
reset session authorization;
set session authorization sf_birch_import;
\set delta :birch_delta
\set team '20000000-0000-4000-8000-000000000002'
\set fresh '8002'
\set expected 12
\ir recovery-delta.sql
reset session authorization;
do $$ begin
  if (select count(*) from public.workspace_imports)<>4
    or (select count(*) from public.ccs_projects)<>6
    or exists(select from public.outreach_leads) or exists(select from sitefinder_authz.handoffs)
    or exists(select from public.attio_sync_links)
    then raise exception 'Unexpected publication after recovery'; end if;
end $$;

-- Age the fictional baseline so it predates the 30-day catch-up window.
-- Let the normal import log a different change to the same ID per team.
update public.ccs_projects set first_seen_at=now()-interval '45 days'
  where project_id='site7000' and not discovered_after_baseline;
set session authorization sf_alder_import;
-- Two changes to the listing, including a new ID behind the same name.
-- The subsequent classification must preserve exactly the second timestamp.
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '4 hours','[{"Id":"7000","Name":"Baseline","LaId":"sample","MainContractor":"Alder Build","MainContractorId":10}]');
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '3 hours','[{"Id":"7000","Name":"Baseline","LaId":"sample","MainContractor":"Alder Build","MainContractorId":11}]');
reset session authorization;
select last_changed_at as contractor_event from public.ccs_projects
  where project_id='site7000' and tenant_id='20000000-0000-4000-8000-000000000001'
    and last_changed_at=last_contractor_change_at and last_change_evidence->'kinds'='["contractor"]'::jsonb
\gset
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '2 hours','[{"Id":"7000","Name":"Baseline","LaId":"sample","MainContractor":"Alder Build","MainContractorId":11,
    "ProjectType":"Education","PublicationDate":"2024-02-29"}]');
reset session authorization;
select project_id as preserved_site from public.ccs_projects where project_id='site7000'
  and last_contractor_change_at=:'contractor_event'::timestamptz and last_changed_at>last_contractor_change_at
\gset
set session authorization sf_birch_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000002',gen_random_uuid(),
  now()-interval '2 hours','[{"Id":"7000","Name":"Birch House","LaId":"sample",
    "ProjectType":"Health & care","PublicationDate":"2024-03-05"}]');
reset session authorization;
do $$ begin
  if (select count(*) from public.workspace_imports where accepted=1 and new_projects=0
    and changed_projects=1 and not baseline)<>4 or
    (select count(*) from public.ccs_projects where last_contractor_change_at is not null)<>1
    then raise exception 'Missing change receipts or contractor history crossed workspace'; end if;
end $$;
