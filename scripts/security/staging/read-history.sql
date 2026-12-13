-- Private rehearsal only. No source functions, temp tables, auth reads or writes.
\set ON_ERROR_STOP on
begin isolation level repeatable read read only;
set local search_path = pg_catalog;
set local statement_timeout='15s';
set local lock_timeout='2s';
do $$ begin
  if current_database()<>'sf_history' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'sf_history_reader'
    or current_user<>session_user or current_setting('transaction_read_only')<>'on'
    or current_setting('transaction_isolation')<>'repeatable read'
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
    or exists(select from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
      and (has_table_privilege(c.oid,'delete,truncate,trigger')
        or has_any_column_privilege(c.oid,'insert,update')))
    or has_column_privilege('public.outreach_leads','email_body','select')
    or has_column_privilege('public.outreach_communications','body','select')
    or has_column_privilege('public.project_notes','note','select')
    or has_column_privilege('public.ccs_projects','project_name','select')
    then raise exception 'Not an isolated history reader'; end if;
  -- An orphaned call without either reference stays private and unassigned.
  -- A contradictory project/lead pair must stop the entire snapshot.
  if exists(
    select from (
      select project_id,outreach_lead_id from public.outreach_reply_outcomes
      union all select project_id,outreach_lead_id from public.outreach_communications
      where outreach_lead_id is not null
    ) e left join public.outreach_leads l on l.id=e.outreach_lead_id
    where l.id is null or l.project_id is distinct from e.project_id
  ) then raise exception 'History link mismatch'; end if;
end $$;

-- Same trim set as the register, including non-ASCII whitespace in C locale.
with trim_chars as (
  select U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff' as ws
), leads as materialized (
  select id,project_id,gen_random_uuid() as token,
    nullif(lower(btrim(recipient_email,ws)),'') as recipient,
    last_unsubscribe_at is not null as unsubscribed, status='suppressed' as suppressed,
    (sent_at is not null and isfinite(sent_at) and sent_at<=now()
      and nullif(btrim(gmail_message_id,ws),'') is not null) as paired,
    (sent_at is not null or gmail_message_id is not null or status in
      ('sent','replied','bounced','followup_due','sending','reconciliation_required')) as signal
  from public.outreach_leads cross join trim_chars
), blocked as (
  select lower(btrim(email,ws)) as recipient from public.outreach_suppressions cross join trim_chars
  union select recipient from leads where unsubscribed and recipient is not null
), projects as materialized (
  select project_id,gen_random_uuid() as token,
    (source_data is distinct from '{}'::jsonb or detail_data is not null or detail_error is not null) as raw,
    b.recipient is not null as marker_hold
  from public.ccs_projects cross join trim_chars
  left join blocked b on b.recipient=nullif(lower(btrim(marker_email,ws)),'')
),
-- Only controlled flags and fresh opaque references cross the source boundary.
evidence(kind,project_id,token,lead_id,flags) as (
  select 'project',project_id,token,null::uuid,jsonb_build_object('raw',raw,'markerHold',marker_hold) from projects
  union all
  select 'lead',l.project_id,l.token,null,jsonb_build_object('paired',paired,'incomplete',signal and not paired,
    'recipientHold',suppressed or unsubscribed or b.recipient is not null)
  from leads l left join blocked b using(recipient)
  union all
  select 'communication',project_id,gen_random_uuid(),outreach_lead_id,
    jsonb_build_object('partyHold',channel<>'note' and b.recipient is not null,'activity',case
      when occurred_at is null or not isfinite(occurred_at) or occurred_at>now() then 'unknown'
      when channel='phone' and status='logged' then 'call'
      when channel='email' and direction='inbound' and status in ('received','replied') then 'reply'
      when channel='email' and direction='outbound' and status in ('sent','delivered') then 'outbound'
      else 'unknown' end)
  from public.outreach_communications cross join trim_chars
  left join blocked b on b.recipient=nullif(lower(btrim(
    case when direction='inbound' then sender_email else recipient_email end,ws)),'')
  union all select 'reply',project_id,gen_random_uuid(),outreach_lead_id,'{}' from public.outreach_reply_outcomes
  union all select 'suppression',null,gen_random_uuid(),null,'{}' from public.outreach_suppressions
  union all select 'note',project_id,gen_random_uuid(),null,'{}' from public.project_notes
  union all select 'save',project_id,gen_random_uuid(),null,'{}' from public.saved_projects
  union all select 'task',project_id,gen_random_uuid(),null,'{}' from public.project_tasks
  union all select 'tracking',project_id,gen_random_uuid(),null,'{}' from public.lead_tracking
  union all select 'link',project_id,gen_random_uuid(),null,'{}' from public.attio_sync_links
  union all select 'enrichment',project_id,gen_random_uuid(),null,'{}' from public.ccs_project_enrichment
)
select jsonb_build_object('kind',e.kind,'token',e.token,'project',p.token,'lead',l.token,
  'missingParent',e.project_id is not null and p.token is null,'flags',e.flags)
from evidence e left join projects p using(project_id) left join leads l on l.id=e.lead_id;
rollback;
