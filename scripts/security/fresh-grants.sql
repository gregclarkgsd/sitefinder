-- Disposable, empty LOCAL replay only. Not a production migration.
-- Run after the historical schema exists, before the revoke-only assertion.
do $setup$
begin
  if exists (select from auth.users)
    or exists (select from public.ccs_projects)
    or exists (select from public.ccs_sync_runs)
    or exists (select from cron.job)
    or to_regclass('public.tenants') is not null then
    raise exception 'Expected an empty pre-membership rehearsal';
  end if;
  grant select on public.lead_tracking, public.project_notes, public.project_tasks,
    public.saved_projects, public.outreach_communications, public.outreach_suppressions,
    public.outreach_reply_outcomes to service_role;
  grant select, insert, update on public.ccs_projects, public.ccs_sync_runs,
    public.ccs_project_schedule to service_role;
  grant select, insert on public.outreach_leads to service_role;
end
$setup$;
