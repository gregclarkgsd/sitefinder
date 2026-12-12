-- Revoke only. No change to policies, business rows or service-role grants.
set local lock_timeout = '3s';
revoke truncate, references, trigger, maintain on table
  public.ccs_projects, public.ccs_sync_runs, public.lead_tracking,
  public.project_notes, public.project_tasks, public.saved_projects,
  public.outreach_communications, public.outreach_leads,
  public.outreach_suppressions, public.outreach_reply_outcomes
from public, anon, authenticated;

revoke insert, update, delete on table
  public.ccs_projects, public.ccs_sync_runs, public.outreach_reply_outcomes
from public, anon, authenticated;
revoke update, delete on table public.outreach_communications
from public, anon, authenticated;

do $$
declare
  target regclass;
begin
  foreach target in array array[
    'public.ccs_projects', 'public.ccs_sync_runs', 'public.lead_tracking',
    'public.project_notes', 'public.project_tasks', 'public.saved_projects',
    'public.outreach_communications', 'public.outreach_leads',
    'public.outreach_suppressions', 'public.outreach_reply_outcomes'
  ]::regclass[] loop
    if has_table_privilege('authenticated', target, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      or has_table_privilege('anon', target, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      or not has_table_privilege('authenticated',target,'SELECT')
      or not has_table_privilege('service_role',target,'SELECT') then
      raise exception 'Unexpected effective permissions on %',target;
    end if;
  end loop;
end $$;
