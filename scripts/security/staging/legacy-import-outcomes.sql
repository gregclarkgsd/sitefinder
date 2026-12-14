-- Run only in the isolated legacy restore after its dispatch checks.
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from (values('anon'),('authenticated')) t(r)
      where has_function_privilege(r,'public.publish_legacy_catalogue(bigint,jsonb,jsonb)','execute'))
    then raise exception 'Offline private import only'; end if;
end $$;
update public.ccs_projects set outreach_disposition='manual_review',
  detail_data='{"Id":42,"SiteClosed":false}',detail_hash='old',detail_last_checked_at=now()-interval '1 day'
  where project_id='site42';
alter table public.ccs_project_schedule add constraint simulate_failure check(project_id<>'site44');
set local role service_role;
do $$
declare
  run_id bigint;
  batch jsonb;
  expected jsonb:='{"total":1445,"errors":1,"baseline":false,"added":1444,"changed":1}';
  old_site public.ccs_projects%rowtype;
  notes jsonb;
  history jsonb;
  result jsonb;
  prior_key text;
  invalid_detail jsonb;
begin
  select * into strict old_site from public.ccs_projects where project_id='site42';
  select jsonb_agg(n order by project_id) into notes from public.project_notes n;
  select jsonb_agg(c order by id) into history from public.outreach_communications c;
  insert into public.ccs_sync_runs(status) values('running') returning id into run_id;
  begin
    insert into public.ccs_sync_runs(status) values('running');
    raise exception 'Overlapping import admitted';
  exception when unique_violation then null;
  end;
  select jsonb_agg(jsonb_build_object('project_id','site'||n,'project_name','Sample '||n,
    'source_data',jsonb_build_object('Id','site'||n),'payload_hash','new',
    'site_closed',false,'site_end_date','2027-06-30','detail_hash','fresh',
    'detail_data',jsonb_build_object('Id',n,'SiteClosed',false),
    'marker_email','buyer'||n||'@example.test','detail_error',case when n=42 then 'not verified' end))
    into batch from generate_series(42,1487) n where n<>43;
  begin
    perform public.publish_legacy_catalogue(run_id,batch,expected);
    raise exception 'Missing simulated schedule failure';
  exception when check_violation then
    if sqlerrm not like '%simulate_failure%' then raise; end if;
  end;
  if exists(select from public.ccs_projects where project_id='site44')
    or exists(select from public.outreach_leads where project_id='site44')
    or not exists(select from public.ccs_project_schedule where project_id='site43' and is_active)
    or (select c from public.ccs_projects c where project_id='site42') is distinct from old_site
    or (select status from public.ccs_sync_runs where id=run_id)<>'running'
    then raise exception 'Partial publication'; end if;
  reset role;
  alter table public.ccs_project_schedule drop constraint simulate_failure;
  set local role service_role;
  -- A legacy note can survive without its parent, under the exact ID or
  -- another spelling. Neither should create a new project or queue entry.
  foreach prior_key in array array['site44','44',U&'\00a0SiTe0044\0009'] loop
    begin
      insert into public.project_notes(project_id,project_name,note,updated_by)
        select prior_key,'Old site','Retained history',updated_by
        from public.project_notes where project_id='site42';
      if not found then raise exception 'Missing historical author'; end if;
      perform public.publish_legacy_catalogue(run_id,batch,expected);
      raise exception 'Orphaned note was rediscovered as a new project';
    exception when raise_exception then
      if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
    end;
  end loop;
  for invalid_detail in select value from jsonb_array_elements(
    '[{"Id":45},{"Id":44,"SiteId":"site45"},{"Id":44,"SiteID":null},{},
      {"Id":44,"error":"unavailable"},{"Id":44,"Error":true}]') loop
    begin
      perform public.publish_legacy_catalogue(run_id,
        jsonb_set(batch,'{1,detail_data}',invalid_detail||'{"SiteClosed":false}'::jsonb),expected);
      raise exception 'Conflicting legacy detail accepted';
    exception when raise_exception then
      if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
    end;
  end loop;
  begin
    insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
      values(U&'\00a0SiTe0044\0009','Old job','fixture',false);
    perform public.publish_legacy_catalogue(run_id,batch,expected);
    raise exception 'Existing alias was rediscovered';
  exception when raise_exception then
    if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
  end;
  begin
    perform public.publish_legacy_catalogue(run_id,
      jsonb_set(jsonb_set(batch,'{1,project_id}','"site0044"'),'{1,source_data,Id}','"site0044"'),expected);
    raise exception 'Incoming alias was accepted';
  exception when raise_exception then
    if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
  end;
  begin
    prior_key:='site'||repeat('7',65);
    perform public.publish_legacy_catalogue(run_id,
      jsonb_set(jsonb_set(jsonb_set(batch,'{1,detail_data,Id}',to_jsonb(prior_key)),
        '{1,project_id}',to_jsonb(prior_key)),
        '{1,source_data,Id}',to_jsonb(prior_key)),expected);
    raise exception 'Project outside workspace identifier range was accepted';
  exception when raise_exception then
    if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
  end;
  result:=public.publish_legacy_catalogue(run_id,batch,expected);
  if result is distinct from expected||jsonb_build_object('run',run_id)
    or not exists(select from public.ccs_sync_runs where id=run_id and status='completed'
      and detail_errors=1 and detail_projects=1444 and new_projects=1444 and changed_projects=1)
    or not exists(select from public.ccs_projects where project_id='site42'
      and first_seen_at=old_site.first_seen_at and not discovered_after_baseline
      and outreach_disposition='manual_review' and marker_email is null
      and detail_last_checked_at=old_site.detail_last_checked_at and detail_data=old_site.detail_data)
    or (select count(*) from public.outreach_leads where project_id='site44' and status='queued')<>1
    or exists(select from public.ccs_project_schedule where project_id='site43' and is_active)
    or (select jsonb_agg(n order by project_id) from public.project_notes n) is distinct from notes
    or (select jsonb_agg(c order by id) from public.outreach_communications c) is distinct from history
    then raise exception 'Import reconciliation failed'; end if;
  begin
    perform public.publish_legacy_catalogue(run_id,batch,expected);
    raise exception 'Replayed publication';
  exception when no_data_found then null;
  end;
  -- Reimport identical data. No new lead, no changed discovery time.
  select * into strict old_site from public.ccs_projects where project_id='site44';
  insert into public.ccs_sync_runs(status) values('running') returning id into run_id;
  begin
    perform public.publish_legacy_catalogue(run_id,batch,expected);
    raise exception 'Accepted a stale preflight';
  exception when raise_exception then
    if sqlerrm<>'Incomplete or ambiguous import' then raise; end if;
  end;
  expected:=expected||'{"added":0,"changed":0}'::jsonb;
  result:=public.publish_legacy_catalogue(run_id,batch,expected);
  if result is distinct from expected||jsonb_build_object('run',run_id)
    or (select count(*) from public.outreach_leads where project_id='site44')<>1
    or not exists(select from public.ccs_projects where project_id='site44'
      and first_seen_at=old_site.first_seen_at and last_changed_at=old_site.last_changed_at
      and discovered_after_baseline)
    then raise exception 'Repeated import changed discovery or queue'; end if;

  -- Same marker and details after absence: one update, not another arrival.
  update public.ccs_projects set is_active=false where project_id='site44';
  insert into public.ccs_sync_runs(status) values('running') returning id into run_id;
  expected:=expected||'{"changed":1}'::jsonb;
  result:=public.publish_legacy_catalogue(run_id,batch,expected);
  if result is distinct from expected||jsonb_build_object('run',run_id)
    or (select count(*) from public.outreach_leads where project_id='site44')<>1
    or not exists(select from public.ccs_projects where project_id='site44'
      and is_active and first_seen_at=old_site.first_seen_at and last_changed_at>old_site.last_changed_at
      and discovered_after_baseline)
    then raise exception 'Returning site changed discovery or queue'; end if;
end $$;
