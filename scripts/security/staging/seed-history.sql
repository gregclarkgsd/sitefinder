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
insert into public.outreach_communications(project_id,direction,channel,status,sender_email,recipient_email) values
  ('fiction-12','inbound','email','received',U&'\00a0OTHER@example.test\feff','team@example.test'),
  ('fiction-13','outbound','email','sent','team@example.test',E'\tLEFT@example.test\n'),
  ('fiction-14','inbound','email','received','unrelated@example.test','blocked@example.test');
update public.outreach_leads set status='suppressed' where project_id='fiction-15';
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

-- Connect directly as an unprivileged fixture login, not SET ROLE from an owner.
create role sf_history_reader login noinherit;
alter role sf_history_reader set default_transaction_read_only=on;
revoke connect on database sf_history from public;
grant connect on database sf_history to sf_history_reader;
grant usage on schema public to sf_history_reader;
grant select(project_id,marker_email,source_data,detail_data,detail_error) on public.ccs_projects to sf_history_reader;
grant select(id,project_id,recipient_email,status,sent_at,gmail_message_id,last_unsubscribe_at)
  on public.outreach_leads to sf_history_reader;
grant select(project_id,outreach_lead_id,channel,status,direction,occurred_at,sender_email,recipient_email)
  on public.outreach_communications to sf_history_reader;
grant select(project_id,outreach_lead_id) on public.outreach_reply_outcomes to sf_history_reader;
grant select(email) on public.outreach_suppressions to sf_history_reader;
grant select(project_id) on public.saved_projects,public.project_notes,public.project_tasks,
  public.lead_tracking,public.attio_sync_links,public.ccs_project_enrichment to sf_history_reader;
do $$ declare rel regclass;
begin
  foreach rel in array array[
    'public.ccs_projects','public.outreach_leads','public.outreach_communications',
    'public.outreach_reply_outcomes','public.outreach_suppressions','public.saved_projects',
    'public.project_notes','public.project_tasks','public.lead_tracking','public.attio_sync_links',
    'public.ccs_project_enrichment'
  ]::regclass[] loop
    if not (select relrowsecurity from pg_class where oid=rel) then raise exception 'Missing RLS'; end if;
    execute format('create policy synthetic_history_reader on %s for select to sf_history_reader using (true)',rel);
  end loop;
end $$;
commit;
