-- Offline candidate against the frozen single-company schema, not a migration.
-- Never install this in workspace mode or expose the private table via REST.
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or to_regclass('public.tenants') is not null
    or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    then raise exception 'Disposable legacy restore only'; end if;
end $$;

create schema legacy_dispatch;
revoke all on schema legacy_dispatch from public, anon, authenticated;
grant usage on schema legacy_dispatch to service_role;
create table legacy_dispatch.pending (
  sender text primary key check (sender=lower(trim(sender)) and sender<>''),
  ticket uuid unique not null default gen_random_uuid(),
  lead_id uuid unique not null,
  claimed_at timestamptz not null,
  prior_message text,
  claimed_step integer not null,
  approved_at timestamptz not null,
  follow_requested boolean not null,
  actor uuid not null,
  project_id text not null,
  attio_id text not null,
  recipient text not null,
  reserved_at timestamptz not null default clock_timestamp()
);
alter table legacy_dispatch.pending enable row level security;
revoke all on legacy_dispatch.pending from public, anon, authenticated, service_role;
grant select,insert,delete on legacy_dispatch.pending to service_role;

-- No backfill from legacy checkbox defaults. Only a confirmed submission
-- with a matching communication can establish the next step. Retain the
-- final receipt too, so restoring a prior public row cannot replay a step.
create table legacy_dispatch.receipts (
  lead_id uuid not null,
  step integer not null check(step between 0 and 2),
  actor uuid not null,
  approved_at timestamptz not null,
  sender text not null,
  recipient text not null,
  project_id text not null,
  attio_id text not null,
  message_id text not null,
  thread_id text,
  due_at timestamptz,
  primary key (lead_id,step),
  unique(sender,message_id)
);
alter table legacy_dispatch.receipts enable row level security;
revoke all on legacy_dispatch.receipts from public,anon,authenticated,service_role;
grant select,insert on legacy_dispatch.receipts to service_role;

-- Filter before applying the batch limit. A historical flag without a
-- receipt stays visible in the held count but never starts a dispatch.
create function public.legacy_followup_queue()
returns jsonb language sql stable security invoker set search_path='' as $$
  with due as (
    select l.id,l.follow_up_step,l.gmail_message_id,l.updated_at,l.next_follow_up_at,
      r.lead_id is not null and not exists (
        select from legacy_dispatch.receipts prior where prior.lead_id=l.id and prior.step>l.follow_up_step
      ) and not exists (
        select from legacy_dispatch.pending p where p.sender=lower(l.sender_email) or p.lead_id=l.id
      ) as eligible
    from public.outreach_leads l left join legacy_dispatch.receipts r
      on r.lead_id=l.id and r.step=l.follow_up_step and r.due_at=l.next_follow_up_at
      and r.sender=lower(l.sender_email) and r.actor=l.approved_by and r.approved_at=l.approved_at
      and r.recipient=lower(l.recipient_email) and r.project_id=l.project_id
      and r.attio_id=l.attio_record_id and r.attio_id=l.attio_project_record_id and l.attio_sync_error is null
      and r.message_id=l.gmail_message_id and r.thread_id=l.gmail_thread_id
    where l.status in ('sent','followup_due') and l.follow_up_enabled
      and l.follow_up_step between 0 and 1 and l.next_follow_up_at<=statement_timestamp()
  ), batch as (
    select * from due where eligible order by next_follow_up_at,id limit 20
  )
  select jsonb_build_object(
    'total',count(*),'held',count(*) filter(where not eligible),
    'batch',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'follow_up_step',follow_up_step,'gmail_message_id',gmail_message_id,'updated_at',updated_at
    ) order by next_follow_up_at,id) from batch),'[]'::jsonb)
  ) from due
$$;
revoke execute on function public.legacy_followup_queue() from public,anon,authenticated;
grant execute on function public.legacy_followup_queue() to service_role;

-- One in-flight request per mailbox, not a transaction held across Gmail.
-- Never age out a pending ticket, including at midnight or on a worker crash.
create function public.reserve_legacy_dispatch(p_lead uuid,p_claim timestamptz,p_version timestamptz,
  p_sender text,p_day timestamptz,p_actor uuid,p_connected timestamptz,p_project text,p_recipient text,
  p_follow boolean,p_due timestamptz,p_history text,p_attio text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  r public.outreach_leads%rowtype;
  token uuid;
  policy jsonb;
  used bigint;
begin
  if current_setting('transaction_isolation')<>'read committed' or
      p_day is distinct from date_trunc('day',clock_timestamp(),'Europe/London')
      or p_sender is null or p_sender<>lower(trim(p_sender))
      or p_claim is null or p_claim<clock_timestamp()-interval '2 minutes'
      or p_claim>clock_timestamp()+interval '5 seconds'
    then return null; end if;
  if not pg_try_advisory_xact_lock(73914,hashtext(p_sender)) then return null; end if;
  if exists(select from legacy_dispatch.pending where sender=p_sender or lead_id=p_lead)
    then return null; end if;
  select * into r from public.outreach_leads where id=p_lead and status='sending'
    and send_claimed_at=p_claim and updated_at=p_version and approved_by=p_actor
    and approved_at is not null and updated_by=p_actor and lower(sender_email)=p_sender
    and project_id=p_project and nullif(trim(recipient_email),'')=p_recipient and send_error is null
    and last_reply_at is null and last_bounce_at is null and last_unsubscribe_at is null
    and reply_message_id is null and reply_outcome is null
    and attio_record_id=p_attio and attio_project_record_id=p_attio
    and p_attio ~ '^[^[:space:]]+$' and attio_sync_error is null
    and isfinite(attio_synced_at) and attio_synced_at<=clock_timestamp() for update nowait;
  if not found or exists(select from public.outreach_suppressions
      where lower(trim(email))=lower(trim(r.recipient_email)))
    then return null; end if;

  -- Recheck the listed contact inside the reservation transaction. Fail
  -- closed on a concurrent catalogue write; no lock survives the RPC.
  perform 1 from public.ccs_projects c where c.project_id=r.project_id
    and c.is_active and not c.site_closed and c.outreach_disposition='open'
    and c.detail_error is null and c.detail_last_checked_at=c.last_seen_at
    and lower(c.marker_email)=lower(r.recipient_email)
    and lower(trim(c.site_manager_name)) is not distinct from lower(trim(r.recipient_name))
    and lower(trim(coalesce(c.main_contractor,c.client)))=nullif(lower(trim(r.company_name)),'')
    for share nowait;
  if not found then return null; end if;

  if r.follow_up_enabled is distinct from p_follow or r.follow_up_step not between 0 and 2 or
      exists(select from legacy_dispatch.receipts where lead_id=p_lead and step>=r.follow_up_step)
    then return null; end if;
  if r.follow_up_step=0 then
    if p_due is not null or r.sent_at is not null or r.gmail_message_id is not null
      or r.gmail_thread_id is not null then return null; end if;
  elsif not p_follow or not exists (
    select from legacy_dispatch.receipts where lead_id=p_lead and step=r.follow_up_step-1
      and actor=p_actor and approved_at=r.approved_at and project_id=p_project and attio_id=p_attio
      and recipient=lower(p_recipient) and sender=p_sender
      and message_id=r.gmail_message_id and thread_id=r.gmail_thread_id
      and due_at=p_due and due_at<=clock_timestamp()
  ) then return null; end if;

  -- A competing receipt may have committed since the Edge policy check.
  policy:=public.phase3_presend_check(array[p_lead],p_sender,false,'reserve_legacy_dispatch',0);
  if policy->'pass' is distinct from 'true'::jsonb or policy->'daily_cap' is distinct from '60'::jsonb
    or policy->>'sender_email' is distinct from p_sender
    or (policy->>'london_day_start')::timestamptz is distinct from p_day
    then return null; end if;
  -- Count every email including follow-ups, and also initial sends with
  -- no corresponding communication at their recorded send time.
  select count(*) into used from (
    select 1 from public.outreach_communications c where lower(trim(c.sender_email))=p_sender
      and direction='outbound' and channel='email' and status='sent' and occurred_at>=p_day
    union all
    select 1 from public.outreach_leads l where lower(trim(l.sender_email))=p_sender
      and sent_at>=p_day and not exists(select from public.outreach_communications c
        where c.outreach_lead_id=l.id and lower(trim(c.sender_email))=p_sender
        and c.direction='outbound' and c.channel='email' and c.status='sent' and c.occurred_at=l.sent_at)
  ) deliveries;
  if used>=60 or p_day<>date_trunc('day',clock_timestamp(),'Europe/London') then return null; end if;
  -- Bind the reservation to the checkpoint checked against the Gmail
  -- profile. Refuse an in-flight mailbox change rather than waiting.
  perform 1 from public.outreach_mailbox_state where mailbox_email=p_sender
    and connected_by=p_actor and connected_at=p_connected and is_active
    and isfinite(connected_at) and connected_at<=clock_timestamp()
    and last_error is null and isfinite(watch_expiration)
    and watch_expiration>clock_timestamp()+interval '30 seconds'
    and gmail_history_id=p_history and p_history ~ '^[1-9][0-9]*$'
    for share nowait;
  if not found then return null; end if;
  insert into legacy_dispatch.pending(sender,lead_id,claimed_at,actor,project_id,recipient,prior_message,claimed_step,approved_at,follow_requested,attio_id)
    values(p_sender,p_lead,p_claim,p_actor,r.project_id,lower(r.recipient_email),r.gmail_message_id,r.follow_up_step,r.approved_at,p_follow,p_attio)
    on conflict do nothing returning ticket into token;
  return token;
end $$;

-- A null message is only for a definitive rejection after the exact
-- pre-claim state has been restored. Unknown outcomes never call finish.
create function public.finish_legacy_dispatch(p_ticket uuid,p_message text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  pending legacy_dispatch.pending%rowtype;
  lead public.outreach_leads%rowtype;
begin
  -- Tickets are immutable. The final conditional DELETE arbitrates two
  -- finishers; the service has no UPDATE grant on this table.
  select * into pending from legacy_dispatch.pending where ticket=p_ticket;
  if not found then return false; end if;
  select * into lead from public.outreach_leads where id=pending.lead_id
    and project_id=pending.project_id and lower(sender_email)=pending.sender
    and attio_record_id=pending.attio_id and attio_project_record_id=pending.attio_id and attio_sync_error is null
    and lower(recipient_email)=pending.recipient and updated_by=pending.actor
    and approved_by=pending.actor and send_claimed_at is null and send_error is null
    and approved_at=pending.approved_at and follow_up_enabled=pending.follow_requested
    and updated_at>=pending.claimed_at for update nowait;
  if not found then return false; end if;
  if p_message is null then
    if lead.status not in ('approved','sent','followup_due') or
      lead.gmail_message_id is distinct from pending.prior_message or
      lead.follow_up_step<>greatest(0,pending.claimed_step-1) or
      (lead.status='approved' and (lead.gmail_message_id is not null or lead.sent_at is not null)) or
      (lead.status<>'approved' and (lead.sent_at is null or lead.sent_at>=pending.claimed_at
        or lead.gmail_message_id is null or lead.next_follow_up_at is null)) or
      exists(select from public.outreach_communications where outreach_lead_id=lead.id
        and direction='outbound' and occurred_at>=pending.claimed_at)
      then return false; end if;
  elsif p_message='' or p_message=pending.prior_message or lead.status<>'sent'
    or lead.follow_up_step<>pending.claimed_step or lead.gmail_message_id is distinct from p_message
    or not exists(select from public.outreach_communications where outreach_lead_id=lead.id
      and direction='outbound' and channel='email' and status='sent' and provider='gmail'
      and provider_message_id=p_message and occurred_at>=pending.claimed_at
      and sender_email=pending.sender and recipient_email=pending.recipient
      and created_by=pending.actor and project_id=pending.project_id)
    then return false;
  end if;
  if p_message is not null then
    if pending.follow_requested and pending.claimed_step<2 then
      if nullif(trim(lead.gmail_thread_id),'') is null or lead.next_follow_up_at is null
        or lead.next_follow_up_at<pending.claimed_at+interval '120 hours'
        then return false; end if;
    elsif lead.next_follow_up_at is not null then return false;
    end if;
    insert into legacy_dispatch.receipts(lead_id,step,actor,approved_at,sender,recipient,
      project_id,message_id,thread_id,due_at,attio_id)
      values(lead.id,pending.claimed_step,pending.actor,pending.approved_at,pending.sender,
        pending.recipient,pending.project_id,p_message,lead.gmail_thread_id,lead.next_follow_up_at,pending.attio_id);
  end if;
  delete from legacy_dispatch.pending where ticket=p_ticket;
  return found;
end $$;
revoke execute on function public.reserve_legacy_dispatch(uuid,timestamptz,timestamptz,text,timestamptz,uuid,timestamptz,text,text,boolean,timestamptz,text,text),
  public.finish_legacy_dispatch(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_legacy_dispatch(uuid,timestamptz,timestamptz,text,timestamptz,uuid,timestamptz,text,text,boolean,timestamptz,text,text),
  public.finish_legacy_dispatch(uuid,text) to service_role;
