-- Separate synthetic all-held scenario, inside transfer-test.sql.
do $$
declare actor uuid; team uuid;
begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or (select count(*) from pg_temp.transfer)<>11070
    or (select count(*) from pg_temp.transfer where kind='project')<>2027
    or (select count(*) from pg_temp.transfer where kind='link' and project_id is null)<>3502
    or exists(select from pg_temp.transfer where kind='project'
      and payload->'source_data' is distinct from '{"held":true}'::jsonb)
    or exists(select from pg_temp.transfer where (hold is null)=(ownership is null)
      or (kind<>'suppression' and hold is null))
    or (select count(*) from pg_temp.transfer where kind='suppression' and hold is null)<>2
    or (select count(*) from pg_temp.transfer where kind='suppression' and hold is not null)<>87
    or (select count(*) from pg_temp.transfer where kind='lead' and hold='lead opt-out')<>44
    or (select count(*) from public.outreach_suppressions)<>2
    or (select count(*) from public.tenant_members)<>2
    or exists(select from public.ccs_projects) or exists(select from public.project_notes)
    or exists(select from public.saved_projects) or exists(select from public.project_tasks)
    or exists(select from public.lead_tracking) or exists(select from public.outreach_communications)
    or exists(select from public.attio_sync_links) or exists(select from public.ccs_project_enrichment)
    or exists(select from public.outreach_leads) or exists(select from public.outreach_reply_outcomes)
    or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Raw project, dependent history or opt-out reconciliation failed'; end if;
  for actor,team in select user_id,tenant_id from public.tenant_members loop
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
    if auth.uid() is distinct from actor or exists(select from public.ccs_projects)
      or exists(select from public.outreach_leads)
      or (select array_agg(tenant_id) from public.outreach_suppressions) is distinct from array[team]
      then raise exception 'Unexpected all-held contractor view'; end if;
    reset role;
  end loop;
end $$;
