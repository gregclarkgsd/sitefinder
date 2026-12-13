-- Rehearse handoff after transfer and before rollback. No live input.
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
    or exists(select from pg_temp.transfer x join pg_temp.feed_review r on r.project=x.project_id
      join public.tenants t on t.id=x.ownership
      where not case t.slug when 'alpha' then r.alder when 'beta' then r.birch else false end)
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
\set expected 20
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
