-- Emergency stop exercise only in the isolated handler fixture. Leave
-- inbound processing and provider reconciliation to the incident owner;
-- this is NOT an operational pause script or a production migration.
set local lock_timeout='2s';
set local statement_timeout='10s';
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or to_regclass('public.tenants') is not null
    or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    or (select count(*) from auth.users)<>1
    or not exists(select from legacy_dispatch.pending where prior_message='fixture-receipt')
    then raise exception 'Expected the private, interrupted dispatch fixture'; end if;
end $$;

-- Acquire the write barrier before classifying anything. Fail without a
-- partial freeze if a writer is still active. Do not remove tickets/RPCs.
lock table public.ccs_sync_runs, public.ccs_projects, public.ccs_project_schedule,
  public.outreach_leads, public.outreach_communications, public.outreach_suppressions,
  public.outreach_mailbox_state, legacy_dispatch.pending, legacy_dispatch.receipts
  in access exclusive mode nowait;
revoke all on all functions in schema public from public,anon,authenticated,service_role;
revoke all on all tables in schema public,legacy_dispatch from public,anon,authenticated,service_role;
revoke all on all sequences in schema public,legacy_dispatch from public,anon,authenticated,service_role;
revoke all on schema legacy_dispatch from public,anon,authenticated,service_role;
-- The frozen public schedule is the sole remaining application read.
grant select on public.ccs_project_schedule to anon,authenticated;
