-- Only for a fresh, private, synthetic legacy restore. Never apply to a service.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'sf_history' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>''
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from public.ccs_projects) or exists(select from auth.users)
    or exists(select from public.tenants) or exists(select from public.outreach_suppressions)
    then raise exception 'Expected empty synthetic history database'; end if;
end $$;
insert into auth.users(id,email,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001','fiction@example.test',now());
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline,source_data,marker_email)
  select 'fiction-'||n,'private site','fixture',false,'{"canary":true}',
    case n when 2 then U&'\202fLEFT@example.test\feff' else 'site-'||n||'@example.test' end
  from generate_series(1,2000) n;
-- Both exceed the register's key contract even without another spelling.
update public.ccs_projects set project_id='site'||repeat('7',65) where project_id='fiction-1996';
update public.ccs_projects set project_id='site0048' where project_id='fiction-1998';
update public.ccs_projects set project_id='42' where project_id='fiction-1999';
-- Keep links exact; the reader must dispute both aliases, not merge teams.
update public.ccs_projects set project_id=U&'\00a0SiTe0042\0009' where project_id='fiction-2000';
insert into public.outreach_suppressions(email,reason)
  values ('blocked@example.test','private'),('other@example.test','private');
insert into public.outreach_leads(project_id,project_name,recipient_email,status,sent_at,gmail_message_id,last_unsubscribe_at)
  select 'fiction-'||n,'private',addr,state,at_time,msg,removed from (values
    (1,'site-1@example.test','sent',now(),'private-id',null::timestamptz),
    (1,E'\tBlocked@example.test\n','queued',null,null,null),
    (3,'left@example.test','suppressed',now(),'prior-id',now()),
    (4,'LEFT@example.test','queued',null,null,null),
    (5,'time@example.test','sent',now(),null,null),
    (5,'id@example.test','sent',null,'only-id',null),
    (6,'future@example.test','sent',now()+interval '1 day','future-id',null),
    (7,'blank@example.test','sent',now(),U&'\00a0\000a',null),
    (8,null,'suppressed',null,null,now()),
    (9,'buyer@example.test','replied',now(),'another-id',null)
  ) l(n,addr,state,at_time,msg,removed);
insert into public.outreach_leads(project_id,project_name,recipient_email,status)
  select 'fiction-'||n,'private','buyer-'||n||'@example.test','queued'
  from generate_series(11,1910) n;
insert into public.outreach_communications(project_id,outreach_lead_id,direction,channel,status,occurred_at,body)
  select project_id,id,'inbound','email','received',now(),'private' from public.outreach_leads
  where project_id='fiction-9'
  union all select 'fiction-10',null,'internal','phone','logged',now(),'private'
  union all select null,null,'internal','phone','logged',now(),'private'
  union all select 'fiction-11',null,'internal','phone','logged',now()+interval '1 day','private';
insert into public.outreach_reply_outcomes(outreach_lead_id,project_id,provider_message_id,outcome,confidence,evidence)
  select id,project_id,'private','manual_review',0,'private' from public.outreach_leads
  where project_id='fiction-9';
-- Only the external party matters. Include a normal inbound message to
-- a mailbox matching the suppression and preserve it as a negative control.
update public.outreach_communications
  set direction='inbound',sender_email=U&'\202fSITE-1916@EXAMPLE.TEST\feff',recipient_email='team@example.test'
  where project_id='fiction-10' and channel='phone';
insert into public.outreach_communications(project_id,direction,channel,status,sender_email,recipient_email) values
  ('fiction-12','inbound','email','received',U&'\00a0OTHER@example.test\feff','team@example.test'),
  ('fiction-13','outbound','email','sent','team@example.test',E'\tLEFT@example.test\n'),
  ('fiction-14','inbound','email','received','unrelated@example.test','blocked@example.test');
update public.outreach_leads set status='suppressed' where project_id='fiction-15';
-- Suppressed on an unrelated lead, no separate opt-out row or timestamp.
update public.ccs_projects set marker_email=U&'\202fBUYER-15@EXAMPLE.TEST\feff'
  where project_id='fiction-25';
-- No leads or messages attached to these projects. The marker alone can
-- match an earlier send, an open lead or the sender of a separate reply.
-- Never treat a receiving team mailbox or blank marker as a buyer.
update public.ccs_projects p set marker_email=m.email
  from (values ('fiction-1911',U&'\202fBUYER-100@EXAMPLE.TEST\feff'),
    ('fiction-1912',E'\tBUYER-11@example.test\n'),
    ('fiction-1913','unrelated@example.test'),
    ('fiction-1914','team@example.test'), ('fiction-1915','  ')) m(site,email)
  where p.project_id=m.site;
insert into public.attio_sync_links(project_id,entity_type,source_key,attio_object_slug)
  values (null,'company','fiction-1','companies'),(null,'person','fiction-1','people'),
    ('fiction-1','project','fiction-1','projects');
insert into public.ccs_project_enrichment(project_id) values ('fiction-1');
insert into public.saved_projects(project_id,project_name,saved_by)
  select 'fiction-9','private',id from auth.users;
insert into public.project_notes(project_id,project_name,note,updated_by)
  select project_id,project_name,'private',saved_by from public.saved_projects;
insert into public.project_tasks(project_id,project_name,title,created_by,updated_by)
  select project_id,project_name,'private',saved_by,saved_by from public.saved_projects;
insert into public.lead_tracking(project_id,stage) values ('fiction-10','contacted');

-- Fictional bulk cohort, separate from the edge cases above. Project numbers
-- also appear as company/person source keys, never as inferred foreign keys.
insert into public.attio_sync_links(project_id,entity_type,source_key,attio_object_slug)
  select null,kind,'fiction-'||n,slug from generate_series(2,1751) n
  cross join (values ('company','companies'),('person','people')) v(kind,slug)
  union all select 'fiction-'||n,'project','fiction-'||n,'projects' from generate_series(100,1698) n;
insert into public.ccs_project_enrichment(project_id)
  select 'fiction-'||n from generate_series(100,1698) n;
update public.outreach_leads l set status='sent',sent_at=now(),gmail_message_id='receipt-'||n
  from generate_series(100,1499) n where l.project_id='fiction-'||n;
-- 80 secondary recipients opted out. Only 60 would be caught by checking
-- the site marker. Ten other projects have two independent send receipts.
insert into public.outreach_suppressions(email,reason)
  select 'alternate-'||n||'@example.test','private' from generate_series(100,179) n;
update public.ccs_projects p set marker_email='ALTERNATE-'||n||'@example.test'
  from generate_series(100,159) n where p.project_id='fiction-'||n;
insert into public.outreach_leads(project_id,project_name,recipient_email,status,sent_at,gmail_message_id)
  select 'fiction-'||n,'private','alternate-'||n||'@example.test',
    case when n<180 then 'queued' else 'sent' end,
    case when n>=180 then now() end,case when n>=180 then 'second-'||n end
  from generate_series(100,189) n;
-- A previous receipt and a later unresolved attempt can coexist. Keep
-- missing receipts and opt-outs independent of dispatch status.
update public.outreach_leads set status='reconciliation_required' where gmail_message_id='receipt-100';
update public.outreach_leads set send_claimed_at=now() where gmail_message_id='second-180';
update public.outreach_leads set send_error='private failure' where gmail_message_id='receipt-181';
update public.outreach_leads set status='sending' where project_id='fiction-1500';
update public.outreach_leads set status='failed' where project_id='fiction-1501';
-- A partial reply may exist only on the lead or only on its child record.
update public.outreach_leads set reply_message_id='private-reply' where gmail_message_id='receipt-182';
update public.outreach_leads set reply_outcome='negative' where project_id='fiction-1502';
update public.outreach_leads set status='replied',last_reply_at=sent_at where gmail_message_id='receipt-278';
-- A send receipt and a bounce can coexist. A future timestamp still
-- warrants review. Keep a suppressed address as a separate overlap.
update public.outreach_leads set status='bounced' where gmail_message_id='receipt-183';
update public.outreach_leads set last_bounce_at=now() where gmail_message_id in ('receipt-184','prior-id');
update public.outreach_leads set last_bounce_at=now()+interval '1 day' where project_id='fiction-1503';
-- A message alone can be the only signal. One has an exact lead link,
-- the other shares a project and recipient but has no lead reference.
insert into public.outreach_communications(project_id,outreach_lead_id,direction,channel,status,recipient_email,body)
  select project_id,case when gmail_message_id='receipt-185' then id end,
    'outbound','email','bounced',recipient_email,'private'
  from public.outreach_leads where gmail_message_id in ('receipt-185','receipt-186');
insert into public.outreach_communications(project_id,outreach_lead_id,direction,channel,status,occurred_at,body,created_by)
  select l.project_id,l.id,'inbound','email','received',now(),'private',null::uuid
  from generate_series(200,278) n join public.outreach_leads l on l.project_id='fiction-'||n
  union all select 'fiction-'||n,null,'internal','phone','logged',now(),'private',id
  from generate_series(279,502) n cross join auth.users;
insert into public.outreach_reply_outcomes(outreach_lead_id,project_id,provider_message_id,outcome,confidence,evidence)
  select l.id,l.project_id,'response-'||n,'manual_review',0,'private'
  from generate_series(200,278) n join public.outreach_leads l on l.project_id='fiction-'||n;

-- Reviewer decisions are separate from activity. These inputs exist only
-- in this disposable database; they are never a production grants recipe.
create schema history_input;
revoke all on schema history_input from public,anon,authenticated,service_role;
create table history_input.decisions(
  project_id text not null references public.ccs_projects(project_id),
  team text not null, reviewed boolean, source_allowed boolean
);
create table history_input.staff(actor uuid not null references auth.users(id), team text not null, reviewed boolean);
insert into history_input.decisions
  select 'fiction-'||n,case when n in (10,13) then 'beta' else 'alpha' end,
    n<>20,n<>21 from generate_series(9,24) n where n<>19;
insert into history_input.decisions values ('fiction-22','unmapped',true,true),
  ('42','alpha',true,true),(U&'\00a0SiTe0042\0009','beta',true,true);
-- A reviewed team and a known primary author cannot fill in a missing
-- secondary author on the same site.
insert into history_input.decisions
  select 'fiction-'||n,'alpha',true,true from generate_series(100,189) n;
update public.outreach_leads set created_by='10000000-0000-4000-8000-000000000001'
  where gmail_message_id in (select 'receipt-'||n from generate_series(180,189) n);
insert into auth.users(id,email,email_confirmed_at,banned_until) values
  ('10000000-0000-4000-8000-000000000002','second@example.test',now(),null),
  ('10000000-0000-4000-8000-000000000003','former@example.test',now(),now()+interval '1 day'),
  ('10000000-0000-4000-8000-000000000004','mixed@example.test',now(),null),
  ('10000000-0000-4000-8000-000000000005','other-staff@example.test',now(),null),
  ('10000000-0000-4000-8000-000000000006','alias@example.test',now(),null),
  ('10000000-0000-4000-8000-000000000007',U&'\00a0ALIAS@example.test\feff',now(),null);
insert into history_input.staff
  select id,case when email='second@example.test' then 'beta' else 'alpha' end,true from auth.users;
insert into history_input.staff select id,'beta',true from auth.users where email='mixed@example.test';
update public.outreach_leads set created_by='10000000-0000-4000-8000-000000000001'
  where project_id in ('fiction-9','fiction-11','fiction-12','fiction-16','fiction-17',
    'fiction-18','fiction-19','fiction-20','fiction-21','fiction-22','fiction-23','fiction-24');
update public.outreach_leads set updated_by='10000000-0000-4000-8000-000000000002'
  where project_id='fiction-16';
update public.outreach_leads set approved_by='10000000-0000-4000-8000-000000000003'
  where project_id='fiction-17';
update public.outreach_leads set created_by='10000000-0000-4000-8000-000000000004'
  where project_id='fiction-18';
update public.outreach_communications set created_by='10000000-0000-4000-8000-000000000001'
  where project_id in ('fiction-9','fiction-11','fiction-12','fiction-13');
update public.outreach_communications set created_by='10000000-0000-4000-8000-000000000002'
  where project_id='fiction-10';
update public.lead_tracking set updated_by='10000000-0000-4000-8000-000000000002',
  assigned_to='10000000-0000-4000-8000-000000000002',assigned_email='SECOND@example.test';
update public.project_tasks set assigned_email='fiction@example.test';
-- Both addresses are on the same team, but the assignment disagrees with
-- the ID. Also try an ambiguous email-only assignment and two CCS aliases.
insert into public.lead_tracking(project_id,stage,updated_by,assigned_to,assigned_email)
  select project_id,'reviewing',actor,assignee,email from (values
    ('fiction-23','10000000-0000-4000-8000-000000000001'::uuid,'other-staff@example.test'),
    ('fiction-24',null,'alias@example.test'),
    ('42',null,null),(U&'\00a0SiTe0042\0009',null,null)
  ) v(project_id,assignee,email)
  cross join lateral (select case when project_id=U&'\00a0SiTe0042\0009' then '10000000-0000-4000-8000-000000000002'
    else '10000000-0000-4000-8000-000000000001' end::uuid as actor) staff;

-- Only the non-login projection owner can inspect selected source columns.
-- The export login has no membership in that role and owns no source objects.
create role sf_history_reader login noinherit nobypassrls;
create role sf_mask_owner nologin noinherit nobypassrls;
alter role sf_history_reader set default_transaction_read_only=on;
revoke connect,temporary on database sf_history from public;
grant connect on database sf_history to sf_history_reader;
create schema history_export;
revoke all on schema history_export from public,anon,authenticated,service_role;
grant usage on schema history_export to sf_history_reader;
grant usage,create on schema history_export to sf_mask_owner;
grant usage on schema public to sf_mask_owner;
grant usage on schema history_input,auth to sf_mask_owner;
grant select(actor,team,reviewed) on history_input.staff to sf_mask_owner;
grant select(project_id,team,reviewed,source_allowed) on history_input.decisions to sf_mask_owner;
alter table history_input.staff enable row level security;
alter table history_input.decisions enable row level security;
create policy read_staff on history_input.staff for select to sf_mask_owner using (true);
create policy read_decisions on history_input.decisions for select to sf_mask_owner using (true);
grant select(id,email,email_confirmed_at,deleted_at,banned_until,is_anonymous) on auth.users to sf_mask_owner;
grant select(created_by,updated_by,approved_by) on public.outreach_leads to sf_mask_owner;
grant select(created_by) on public.outreach_communications to sf_mask_owner;
grant select(updated_by) on public.project_notes to sf_mask_owner;
grant select(saved_by) on public.saved_projects to sf_mask_owner;
grant select(created_by,updated_by,assigned_email) on public.project_tasks to sf_mask_owner;
grant select(updated_by,assigned_to,assigned_email) on public.lead_tracking to sf_mask_owner;
grant select(project_id,marker_email,source_data,detail_data,detail_error) on public.ccs_projects to sf_mask_owner;
grant select(id,project_id,recipient_email,status,sent_at,gmail_message_id,last_unsubscribe_at,send_claimed_at,send_error,
  reply_message_id,reply_outcome,last_reply_at,last_bounce_at)
  on public.outreach_leads to sf_mask_owner;
grant select(project_id,outreach_lead_id,channel,status,direction,occurred_at,sender_email,recipient_email)
  on public.outreach_communications to sf_mask_owner;
grant select(project_id,outreach_lead_id) on public.outreach_reply_outcomes to sf_mask_owner;
grant select(email,created_by) on public.outreach_suppressions to sf_mask_owner;
grant select(entity_type) on public.attio_sync_links to sf_mask_owner;
grant select(project_id) on public.saved_projects,public.project_notes,public.project_tasks,
  public.lead_tracking,public.attio_sync_links,public.ccs_project_enrichment to sf_mask_owner;
do $$ declare rel regclass;
begin
  foreach rel in array array[
    'public.ccs_projects','public.outreach_leads','public.outreach_communications',
    'public.outreach_reply_outcomes','public.outreach_suppressions','public.saved_projects',
    'public.project_notes','public.project_tasks','public.lead_tracking','public.attio_sync_links',
    'public.ccs_project_enrichment'
  ]::regclass[] loop
    if not (select relrowsecurity from pg_class where oid=rel) then raise exception 'Missing RLS'; end if;
    execute format('create policy synthetic_history_reader on %s for select to sf_mask_owner using (true)',rel);
  end loop;
end $$;

-- Record aggregate expectations as the fixture owner before switching
-- roles. The export role must not be able to choose its own baseline.
-- Fail if this owner is itself subject to row filtering.
set local row_security=off;
select
  (select count(*) from history_input.decisions) as decisions,
  (select count(*) from history_input.staff) as staff,
  (select count(*) from auth.users) as users,
  (select count(*) from public.ccs_projects) as ccs_projects,
  (select count(*) from public.outreach_leads) as outreach_leads,
  (select count(*) from public.outreach_communications) as outreach_communications,
  (select count(*) from public.outreach_reply_outcomes) as outreach_reply_outcomes,
  (select count(*) from public.outreach_suppressions) as outreach_suppressions,
  (select count(*) from public.project_notes) as project_notes,
  (select count(*) from public.saved_projects) as saved_projects,
  (select count(*) from public.project_tasks) as project_tasks,
  (select count(*) from public.lead_tracking) as lead_tracking,
  (select count(*) from public.attio_sync_links) as attio_sync_links,
  (select count(*) from public.ccs_project_enrichment) as ccs_project_enrichment
\gset reviewed_
set local row_security=on;
set local role sf_mask_owner;
set local search_path=pg_catalog;
\ir history-projection.sql
reset role;
revoke create on schema history_export from sf_mask_owner;
revoke all on history_export.masked from public,anon,authenticated,service_role;
grant select on history_export.masked to sf_history_reader;
commit;
