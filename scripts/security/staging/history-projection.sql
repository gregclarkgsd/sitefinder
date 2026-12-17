-- Fixture setup only: created by a column-limited NOLOGIN role. The view
-- uses that role's RLS policies, never an administrator or the caller's.
do $$ begin
  if current_database()<>'sf_history' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'sf_mask_owner'
    or exists(select from pg_roles where rolname=current_user and (rolsuper or rolbypassrls or rolcanlogin))
    then raise exception 'Isolated projection owner required'; end if;
end $$;
\set review_namespace history_export
\ir recovery-schema.sql
\unset review_namespace
grant execute on function history_export.reviewed_recovery_schema() to sf_history_reader;
create view history_export.masked (item) with (security_barrier=true) as
-- Even a direct query must yield only one fixed error on bad input.
with invalid as materialized (
  -- Compare all fourteen visible inputs, including the three private
  -- inputs with no exported rows. Bind the owner counts into this fixture
  -- view as integers; no counts or partial batch in the exported items.
  select case when history_export.reviewed_recovery_schema() is not true then 'Unreviewed recovery schema'
  when
    (select count(*) from history_input.decisions) <> :reviewed_decisions::bigint
    or
    (select count(*) from history_input.staff) <> :reviewed_staff::bigint
    or
    (select count(*) from auth.users) <> :reviewed_users::bigint
    or
    (select count(*) from public.ccs_projects) <> :reviewed_ccs_projects::bigint
    or
    (select count(*) from public.outreach_leads) <> :reviewed_outreach_leads::bigint
    or
    (select count(*) from public.outreach_communications) <> :reviewed_outreach_communications::bigint
    or
    (select count(*) from public.outreach_reply_outcomes) <> :reviewed_outreach_reply_outcomes::bigint
    or
    (select count(*) from public.outreach_suppressions) <> :reviewed_outreach_suppressions::bigint
    or
    (select count(*) from public.project_notes) <> :reviewed_project_notes::bigint
    or
    (select count(*) from public.saved_projects) <> :reviewed_saved_projects::bigint
    or
    (select count(*) from public.project_tasks) <> :reviewed_project_tasks::bigint
    or
    (select count(*) from public.lead_tracking) <> :reviewed_lead_tracking::bigint
    or
    (select count(*) from public.attio_sync_links) <> :reviewed_attio_sync_links::bigint
    or
    (select count(*) from public.ccs_project_enrichment) <> :reviewed_ccs_project_enrichment::bigint
    then 'Incomplete history source'
  when exists(
    select from (
      select project_id,outreach_lead_id from public.outreach_reply_outcomes
      union all select project_id,outreach_lead_id from public.outreach_communications
      where outreach_lead_id is not null
    ) e left join public.outreach_leads l on l.id=e.outreach_lead_id
    where l.id is null or l.project_id is distinct from e.project_id
  ) then 'History link mismatch'
  when exists(
    select email from public.outreach_suppressions
    group by email
    having count(*)<>1 or email is null or email<>lower(email)
      or email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or email ~ U&'[\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
  ) then 'History suppression needs review'
  when exists(select from public.attio_sync_links where entity_type is null
    or entity_type not in ('company','person','project','deal')) then 'History entity needs review'
  end as reason
),
-- Same trim set as the register, including non-ASCII whitespace in C locale.
trim_chars as (
  select U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff' as ws
), leads as materialized (
  select id,project_id,created_by,updated_by,approved_by,gen_random_uuid() as token,
    -- Preserve uncertain signals without exporting the address or time.
    -- Link only an exact child. A job or recipient match alone cannot
    -- attribute an unlinked bounce to one of several leads.
    (status='bounced' or last_bounce_at is not null or exists(
      select from public.outreach_communications c where c.status='bounced'
        and c.outreach_lead_id=l.id and c.project_id=l.project_id
    )) as bounce_review,
    -- A separate outcome row does not prove the reply time. Never export
    -- the category, timestamp, message key or evidence text.
    (case when status='replied' then
      last_reply_at is null or not isfinite(last_reply_at) or last_reply_at>now()
        or sent_at is null or last_reply_at<sent_at
        or nullif(btrim(gmail_message_id,ws),'') is null
      else reply_message_id is not null or reply_outcome is not null or last_reply_at is not null
        or exists(select from public.outreach_reply_outcomes o where o.outreach_lead_id=l.id)
      end) as reply_review,
    nullif(lower(btrim(recipient_email,ws)),'') as recipient,
    last_unsubscribe_at is not null as unsubscribed, status='suppressed' as suppressed,
    (sent_at is not null and isfinite(sent_at) and sent_at<=now()
      and nullif(btrim(gmail_message_id,ws),'') is not null) as paired,
    (sent_at is not null or gmail_message_id is not null or status in
      ('sent','replied','bounced','followup_due')) as signal,
    -- Never emit provider errors or timestamps. A previous send receipt
    -- is not evidence that a later attempt finished or is safe to retry.
    (send_claimed_at is not null or send_error is not null or
      status in ('sending','failed','reconciliation_required')) as dispatch_review
  from public.outreach_leads l cross join trim_chars
), blocked as (
  select lower(btrim(email,ws)) as recipient from public.outreach_suppressions cross join trim_chars
  union select recipient from leads where (unsubscribed or suppressed) and recipient is not null
), buyers as (
  -- Only within the single fictional legacy source, before masking. Never
  -- forward an address, a join key or the other project's activity.
  select recipient from leads where recipient is not null
  union
  select nullif(lower(btrim(case when direction='inbound' then sender_email
    else recipient_email end,ws)),'')
  from public.outreach_communications cross join trim_chars where channel in ('email','phone')
), references_seen as (
  -- Count spellings, not rows. An unlinked child or a review can be the
  -- only surviving evidence that a site has a second spelling.
  select project_id from public.ccs_projects
  union select project_id from history_input.decisions
  union select project_id from leads
  union select project_id from public.outreach_communications
  union select project_id from public.outreach_reply_outcomes
  union select project_id from public.saved_projects
  union select project_id from public.project_notes
  union select project_id from public.project_tasks
  union select project_id from public.lead_tracking
  union select project_id from public.attio_sync_links
  union select project_id from public.ccs_project_enrichment
), site_keys as (
  -- Only compare aliases for holds. Keep exact IDs for all ownership joins.
  select project_id, regexp_replace(lower(btrim(project_id,ws)), '^(site)?0*(?=[0-9]+$)', '') as site_key
  from references_seen cross join trim_chars where btrim(project_id,ws) ~* '^(site)?[0-9]+$'
), disputed_ids as (
  select project_id from site_keys where project_id !~ '^(site)?[1-9][0-9]{0,63}$' or site_key in (
    select site_key from site_keys group by site_key having count(*)>1
  )
), decisions as (
  select project_id,min(team) as team,case
    when count(*)<>1 or min(team) not in ('alpha','beta') then 'disputed'
    when not bool_and(reviewed is true) then 'unreviewed'
    when not bool_and(source_allowed is true) then 'restricted'
    else 'reviewed' end as decision
  from history_input.decisions group by project_id
), accounts as (
  select id,lower(btrim(email,ws)) as mailbox,
    (deleted_at is null and is_anonymous is false and isfinite(email_confirmed_at)
      and email_confirmed_at<=now() and (banned_until is null or (isfinite(banned_until) and banned_until<=now()))) is true as active
  from auth.users cross join trim_chars
), members as materialized (
  select a.*,s.team,count(*) over(partition by mailbox) as aliases
  from accounts a left join (
    select actor,case when count(*)=1 and bool_and(reviewed is true) then min(team) end as team
    from history_input.staff group by actor
  ) s on s.actor=a.id
), assignments as (
  select project_id,assigned_to,assigned_email from public.lead_tracking
  union all select project_id,null,assigned_email from public.project_tasks
), bad_assignments as (
  select distinct project_id from assignments cross join trim_chars
  left join members m on m.mailbox=lower(btrim(assigned_email,ws))
  where assigned_email is not null and
    (m.id is null or m.aliases<>1 or (assigned_to is not null and assigned_to<>m.id))
), actors(project_id,actor) as (
  -- Null primary authors count as missing even if a later editor is known.
  select project_id,created_by from leads
  union all select project_id,updated_by from leads where updated_by is not null
  union all select project_id,approved_by from leads where approved_by is not null
  union all select project_id,created_by from public.outreach_communications
  union all select project_id,saved_by from public.saved_projects
  union all select project_id,updated_by from public.project_notes
  union all select project_id,created_by from public.project_tasks
  union all select project_id,updated_by from public.project_tasks
  union all select project_id,updated_by from public.lead_tracking
  union all select project_id,assigned_to from assignments where assigned_to is not null
  union all
  select project_id,m.id
  from assignments cross join trim_chars
  left join members m on m.mailbox=lower(btrim(assigned_email,ws))
  where assigned_email is not null
), attribution as (
  select d.project_id,case
    when d.decision<>'reviewed' then d.decision
    when d.project_id in (select project_id from bad_assignments) then 'conflict'
    when bool_or(a.actor is not null and m.active is not true) then 'inactive'
    when bool_or(a.actor is not null and (m.team is distinct from d.team or m.aliases<>1
      or m.mailbox is null or m.mailbox !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or m.mailbox ~ U&'[\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]')) then 'conflict'
    when bool_or(a.actor is null) then 'missing'
    else 'consistent' end as result
  from decisions d left join actors a using(project_id) left join members m on a.actor=m.id
  group by d.project_id,d.decision
), projects as materialized (
  select project_id,gen_random_uuid() as token,
    case when project_id in (select project_id from disputed_ids)
      then 'disputed' else coalesce(attribution.result,'unreviewed') end as ownership,
    (source_data is distinct from '{}'::jsonb or detail_data is not null or detail_error is not null) as raw,
    b.recipient is not null as marker_hold, h.recipient is not null as buyer_history
  from public.ccs_projects cross join trim_chars
  left join blocked b on b.recipient=nullif(lower(btrim(marker_email,ws)),'')
  left join buyers h on h.recipient=nullif(lower(btrim(marker_email,ws)),'')
  left join attribution using(project_id)
),
-- Only controlled flags and fresh opaque references cross the source boundary.
evidence(kind,project_id,token,lead_id,flags) as (
  select 'project',project_id,token,null::uuid,jsonb_build_object('raw',raw,'markerHold',marker_hold,
    'ownership',ownership,'buyerHistory',buyer_history) from projects
  union all
  select 'lead',l.project_id,l.token,null,jsonb_build_object('paired',paired,
    'dispatchReview',dispatch_review,'replyReview',reply_review,
    'bounceReview',bounce_review,
    'incomplete',(signal or dispatch_review or reply_review or bounce_review) and not paired,
    'recipientHold',suppressed or unsubscribed or b.recipient is not null,'missingCreator',l.created_by is null)
  from leads l left join blocked b using(recipient)
  union all
  select 'communication',project_id,gen_random_uuid(),outreach_lead_id,
    jsonb_build_object('missingCreator',created_by is null,'bounceReview',status='bounced',
      'partyHold',channel<>'note' and b.recipient is not null,'activity',case
      when occurred_at is null or not isfinite(occurred_at) or occurred_at>now() then 'unknown'
      when channel='phone' and status='logged' then 'call'
      when channel='email' and direction='inbound' and status in ('received','replied') then 'reply'
      when channel='email' and direction='outbound' and status in ('sent','delivered') then 'outbound'
      else 'unknown' end)
  from public.outreach_communications cross join trim_chars
  left join blocked b on b.recipient=nullif(lower(btrim(
    case when direction='inbound' then sender_email else recipient_email end,ws)),'')
  union all select 'reply',project_id,gen_random_uuid(),outreach_lead_id,'{}' from public.outreach_reply_outcomes
  union all select 'suppression',null,gen_random_uuid(),null,
    jsonb_build_object('missingCreator',created_by is null) from public.outreach_suppressions
  union all select 'note',project_id,gen_random_uuid(),null,'{}' from public.project_notes
  union all select 'save',project_id,gen_random_uuid(),null,'{}' from public.saved_projects
  union all select 'task',project_id,gen_random_uuid(),null,'{}' from public.project_tasks
  union all select 'tracking',project_id,gen_random_uuid(),null,'{}' from public.lead_tracking
  union all select 'link',project_id,gen_random_uuid(),null,
    jsonb_build_object('entity',entity_type) from public.attio_sync_links
  union all select 'enrichment',project_id,gen_random_uuid(),null,'{}' from public.ccs_project_enrichment
), masked as materialized (
  select e.kind,e.token,p.token as project,l.token as lead,
    e.project_id is not null and p.token is null as "missingParent",e.flags
  from evidence e left join projects p using(project_id) left join leads l on l.id=e.lead_id
  where (select reason is null from invalid)
)
select jsonb_build_object('error',reason) from invalid where reason is not null
union all
select to_jsonb(m) from masked m
union all
-- Bind the full graph, including unassigned calls and each child relationship.
select jsonb_build_object('decisionDigest',encode(sha256(convert_to(
  string_agg(to_jsonb(m)::text,E'\n' order by token),
  'UTF8')),'hex')) from masked m having count(*)>0;
