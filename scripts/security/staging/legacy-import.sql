-- Candidate only. Apply in one transaction in the offline legacy restore.
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or to_regclass('public.tenants') is not null
    or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    then raise exception 'Disposable legacy restore only'; end if;
end $$;

-- Includes inserts from older callers. A stranded run needs investigation,
-- never a time-based takeover while another worker could still be writing.
create unique index ccs_one_running_import on public.ccs_sync_runs(status) where status='running';

create function public.publish_legacy_catalogue(p_run bigint,p_rows jsonb,p_expected jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  started timestamptz;
  ws constant text := U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff';
  observed timestamptz;
  active int;
  total int;
  failures int;
  added int;
  changed int;
  initial boolean;
begin
  select started_at into strict started from public.ccs_sync_runs
    where id=p_run and status='running' and completed_at is null for update;
  if exists(select from public.ccs_sync_runs where id>p_run)
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<1
    then raise exception 'Missing catalogue or superseded run'; end if;
  select count(*) filter (where is_active),count(*)=0 into active,initial from public.ccs_projects;
  -- Use database time for both projections and the run, even if an Edge
  -- clock is a few seconds behind the run's database-generated start time.
  observed:=clock_timestamp();
  if observed<started then raise exception 'Invalid run time'; end if;
  with batch as (
    select * from jsonb_populate_recordset(null::public.ccs_projects,p_rows)
  )
  select count(*),count(*) filter(where b.detail_error is not null),
    count(*) filter(where old.project_id is null and not initial),
    count(*) filter(where old.project_id is not null and (not old.is_active or old.payload_hash<>b.payload_hash
      or (b.detail_error is null and old.detail_hash is not null and b.detail_hash is not null
          and old.detail_hash<>b.detail_hash)))
    into total,failures,added,changed
  from batch b left join public.ccs_projects old using(project_id)
  where b.project_id ~ '^(site)?[1-9][0-9]{0,63}$' and b.source_data->>'Id'=b.project_id
    and (b.detail_error is not null or (b.site_closed is not null and b.detail_hash is not null
      and b.detail_data->'SiteClosed'=to_jsonb(b.site_closed)
      and b.detail_data ?| array['Id','SiteId','SiteID']
      and not exists(select from jsonb_each(b.detail_data) entry where
        (entry.key in ('Id','SiteId','SiteID') and (
          jsonb_typeof(entry.value) not in ('string','number')
          or regexp_replace(b.detail_data->>entry.key,'^site','','i') is distinct from regexp_replace(b.project_id,'^site','')
          or (jsonb_typeof(entry.value)='number' and entry.value>'9007199254740991'::jsonb)))
        or (entry.key in ('error','Error') and entry.value not in ('null'::jsonb,'false'::jsonb,'""'::jsonb,'0'::jsonb)))));
  if total<>jsonb_array_length(p_rows) or failures=total or (active>=20 and 2*total<active)
    or p_expected is distinct from jsonb_build_object('total',total,'errors',failures,
      'baseline',initial,'added',added,'changed',changed)
    or (select count(distinct regexp_replace(x->>'project_id','^site',''))
        from jsonb_array_elements(p_rows) x)<>total
    -- An orphan reference can be the last evidence of a previous approach.
    -- Resolve only exact IDs backed by an existing project. Numeric aliases
    -- veto publication; they never establish a link or transfer history.
    or exists(
      with prior as (
        select project_id from public.ccs_projects
        union select project_id from public.ccs_project_schedule
        union select project_id from public.outreach_leads
        union select project_id from public.outreach_communications
        union select project_id from public.outreach_reply_outcomes
        union select project_id from public.saved_projects
        union select project_id from public.project_notes
        union select project_id from public.project_tasks
        union select project_id from public.lead_tracking
        union select project_id from public.attio_sync_links
        union select project_id from public.ccs_project_enrichment
      )
      select from jsonb_array_elements(p_rows) x join prior r
        on regexp_replace(lower(btrim(r.project_id,ws)),'^(site)?0*(?=[0-9]+$)','')
          =regexp_replace(x->>'project_id','^site','')
      left join public.ccs_projects c on c.project_id=r.project_id
      where c.project_id is null or r.project_id<>x->>'project_id')
    then raise exception 'Incomplete or ambiguous import'; end if;

  -- Whitelist imported columns. Never replace the team's disposition,
  -- discovery history, or the last verified detail on a failed lookup.
  insert into public.ccs_projects as c (
    project_id,project_name,main_contractor,client,local_authority,latitude,longitude,
    first_seen_at,last_seen_at,last_changed_at,discovered_after_baseline,is_active,
    payload_hash,source_data,address,site_manager_name,site_manager_job_title,site_manager_phone,
    marker_email,site_start_date,site_end_date,site_closed,summary,last_visit_date,
    detail_hash,detail_last_checked_at,detail_error,detail_data)
  select project_id,project_name,main_contractor,client,local_authority,latitude,longitude,
    observed,observed,observed,not initial,true,payload_hash,source_data,address,
    case when detail_error is null then site_manager_name end,
    case when detail_error is null then site_manager_job_title end,
    case when detail_error is null then site_manager_phone end,
    case when detail_error is null then marker_email end,
    site_start_date,site_end_date,site_closed,summary,last_visit_date,
    case when detail_error is null then detail_hash end,
    case when detail_error is null then observed end,detail_error,
    case when detail_error is null then detail_data end
    from jsonb_populate_recordset(null::public.ccs_projects,p_rows)
  on conflict(project_id) do update set
    project_name=excluded.project_name,main_contractor=excluded.main_contractor,
    client=excluded.client,local_authority=excluded.local_authority,
    latitude=excluded.latitude,longitude=excluded.longitude,last_seen_at=observed,is_active=true,
    last_changed_at=case when not c.is_active or c.payload_hash<>excluded.payload_hash or
      (c.detail_hash is not null and excluded.detail_hash is not null and c.detail_hash<>excluded.detail_hash)
      then observed else c.last_changed_at end,
    payload_hash=excluded.payload_hash,source_data=excluded.source_data,
    address=excluded.address,site_manager_name=excluded.site_manager_name,
    site_manager_job_title=excluded.site_manager_job_title,site_manager_phone=excluded.site_manager_phone,
    marker_email=excluded.marker_email,site_start_date=excluded.site_start_date,
    site_end_date=excluded.site_end_date,site_closed=excluded.site_closed,
    summary=excluded.summary,last_visit_date=excluded.last_visit_date,detail_error=excluded.detail_error,
    detail_hash=coalesce(excluded.detail_hash,c.detail_hash),
    detail_last_checked_at=coalesce(excluded.detail_last_checked_at,c.detail_last_checked_at),
    detail_data=coalesce(excluded.detail_data,c.detail_data);

  update public.ccs_projects c set is_active=false where c.is_active
    and c.project_id not in (select x->>'project_id' from jsonb_array_elements(p_rows) x);
  insert into public.ccs_project_schedule(project_id,site_start_date,site_end_date,site_closed,is_active,updated_at)
    select project_id,site_start_date,site_end_date,site_closed,true,observed
    from public.ccs_projects where is_active
    on conflict(project_id) do update set
      site_start_date=excluded.site_start_date,site_end_date=excluded.site_end_date,
      site_closed=excluded.site_closed,is_active=true,updated_at=observed;
  update public.ccs_project_schedule s set is_active=false,updated_at=observed where s.is_active
    and not exists(select from public.ccs_projects c where c.project_id=s.project_id and c.is_active);
  if (select count(*) from public.ccs_projects where is_active)<>total
    or (select count(*) from public.ccs_project_schedule where is_active)<>total
    or exists(select from public.ccs_projects c left join public.ccs_project_schedule s using(project_id)
      where c.is_active and (s.is_active is not true or c.last_seen_at<>observed or s.updated_at<>observed
        or (c.site_start_date,c.site_end_date,c.site_closed) is distinct from
            (s.site_start_date,s.site_end_date,s.site_closed)))
    then raise exception 'Catalogue and schedule disagree'; end if;
  update public.ccs_sync_runs set status='completed',completed_at=clock_timestamp(),
    total_projects=total,new_projects=added,changed_projects=changed,
    detail_projects=total-failures,detail_errors=failures where id=p_run and status='running';
  if not found then raise exception 'Import no longer running'; end if;
  return jsonb_build_object('run',p_run,'total',total,'added',added,'changed',changed,
    'errors',failures,'baseline',initial);
end $$;
revoke execute on function public.publish_legacy_catalogue(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.publish_legacy_catalogue(bigint,jsonb,jsonb) to service_role;
