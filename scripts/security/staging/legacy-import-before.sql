-- Reproduce the original API's separate commits in the disposable restore.
do $$ begin
  if current_database()<>'sf_before' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline restore only'; end if;
end $$;
set role service_role;
insert into public.ccs_sync_runs(status) values('running'),('running');
insert into public.ccs_projects(project_id,project_name,payload_hash,marker_email)
  values('site44','First import','fictional','buyer44@example.test');
do $$ begin
  begin
    insert into public.ccs_project_schedule(project_id) values(null);
    raise exception 'Expected schedule failure';
  exception when not_null_violation then null;
  end;
  if (select count(*) from public.ccs_sync_runs where status='running')<>2
      or not exists(select from public.ccs_projects where project_id='site44')
      or not exists(select from public.outreach_leads where project_id='site44')
      or exists(select from public.ccs_project_schedule where project_id='site44')
    then raise exception 'Did not reproduce mixed state'; end if;
end $$;
