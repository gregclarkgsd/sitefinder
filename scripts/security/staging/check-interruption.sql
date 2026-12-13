-- A different connection must see the untouched legacy fixture.
set statement_timeout = '5s';
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline restore only'; end if;
  if to_regnamespace('recovery_review') is not null
    or exists(select from pg_attribute where attrelid='public.ccs_projects'::regclass
      and attname='tenant_id' and not attisdropped)
    or exists(select from auth.users) or exists(select from public.tenants)
    or exists(select from public.tenant_members) or exists(select from public.ccs_projects)
    or exists(select from public.project_notes) or exists(select from public.saved_projects)
    or exists(select from public.project_tasks) or exists(select from public.lead_tracking)
    or exists(select from public.outreach_communications) or exists(select from public.outreach_suppressions)
    or exists(select from public.outreach_leads) or exists(select from public.outreach_reply_outcomes)
    or exists(select from public.ccs_project_enrichment) or exists(select from public.attio_sync_links)
    then raise exception 'Partial recovery survived disconnect'; end if;
end $$;
