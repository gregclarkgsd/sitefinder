-- Ordered immediately before the immutable 20261212192646 privilege check.
-- A fully provisioned upgrade is a no-op. Never restore revoked access on
-- an occupied installation; review that environment separately.
do $bootstrap$
begin
  if not exists (
    select 1
    from (values
      ('public.ccs_projects', array['SELECT','INSERT','UPDATE']),
      ('public.ccs_sync_runs', array['SELECT','INSERT','UPDATE']),
      ('public.ccs_project_schedule', array['SELECT','INSERT','UPDATE']),
      ('public.outreach_leads', array['SELECT','INSERT']),
      ('public.lead_tracking', array['SELECT']),
      ('public.project_notes', array['SELECT']),
      ('public.project_tasks', array['SELECT']),
      ('public.saved_projects', array['SELECT']),
      ('public.outreach_communications', array['SELECT']),
      ('public.outreach_suppressions', array['SELECT']),
      ('public.outreach_reply_outcomes', array['SELECT'])
    ) as required(tbl, permissions)
    cross join lateral unnest(permissions) as p(priv)
    where not has_table_privilege('service_role', tbl, priv)
  ) then
    return;
  end if;

  if to_regclass('public.tenants') is not null or exists (select from auth.users)
    or exists (select from public.ccs_projects) or exists (select from public.ccs_sync_runs)
    or exists (select from public.ccs_project_schedule) or exists (select from public.outreach_leads)
    or exists (select from public.lead_tracking) or exists (select from public.project_notes)
    or exists (select from public.project_tasks) or exists (select from public.saved_projects)
    or exists (select from public.outreach_communications) or exists (select from public.outreach_suppressions)
    or exists (select from public.outreach_reply_outcomes) then
    raise exception 'Incomplete service access on existing database; review grants manually';
  end if;
  if to_regclass('cron.job') is not null then
    if exists (select from cron.job) then
      raise exception 'Refusing bootstrap with installed jobs';
    end if;
  end if;

  grant select on public.lead_tracking, public.project_notes, public.project_tasks,
    public.saved_projects, public.outreach_communications, public.outreach_suppressions,
    public.outreach_reply_outcomes to service_role;
  grant select, insert, update on public.ccs_projects, public.ccs_sync_runs,
    public.ccs_project_schedule to service_role;
  grant select, insert on public.outreach_leads to service_role;
end
$bootstrap$;
