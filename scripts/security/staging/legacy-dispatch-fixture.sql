-- Already in the private disposable restore, no external access.
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
  if exists(select from (values('anon'),('authenticated')) t(who)
     where has_schema_privilege(who,'legacy_dispatch','usage')
       or has_table_privilege(who,'legacy_dispatch.pending','select,insert,update,delete')
       or has_table_privilege(who,'legacy_dispatch.receipts','select,insert,update,delete')
       or has_function_privilege(who,'public.legacy_followup_queue()','execute')
       or has_function_privilege(who,'public.reserve_legacy_dispatch(uuid,timestamptz,timestamptz,text,timestamptz,uuid,timestamptz,text,text,boolean,timestamptz,text,text)','execute')
       or has_function_privilege(who,'public.finish_legacy_dispatch(uuid,text)','execute'))
    then raise exception 'Client access to reservation'; end if;
end $$;
-- This fixed policy mailbox is ONLY a string in a detached test database.
insert into public.outreach_mailbox_state(mailbox_email,connected_by,connected_at,gmail_history_id,watch_expiration)
  select 'sam.projects@gsdecorating.com',id,now(),'123',now()+interval '1 hour' from auth.users;
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select 'dispatch'||n,'Fictional '||n,'fixture',false from generate_series(1,4) n;
update public.ccs_projects set marker_email='buyer'||right(project_id,1)||'@example.test',
  site_manager_name='Fixture',main_contractor='Example',site_closed=false,
  detail_last_checked_at=now(),last_seen_at=now() where project_id like 'dispatch%';
insert into public.outreach_leads(project_id,project_name,status,recipient_email,sender_email,
  approved_by,updated_by,approved_at,updated_at,send_claimed_at,attio_record_id)
  select 'dispatch'||n,'Fictional '||n,'sending','buyer'||n||'@example.test',mailbox_email,
    connected_by,connected_by,now(),now(),now(),'fictional'
  from public.outreach_mailbox_state cross join generate_series(1,4) n;
update public.outreach_leads set recipient_name='Fixture',company_name='Example',
  attio_project_record_id=attio_record_id,attio_synced_at=now()
  where project_id like 'dispatch%';
insert into public.outreach_communications(project_id,direction,channel,status,recipient_email,
  sender_email,occurred_at,created_by)
  select 'site43','outbound','email','sent','other'||n||'@example.test',
    case when n=59 then upper(mailbox_email) else mailbox_email end,now(),connected_by
  from public.outreach_mailbox_state cross join generate_series(1,59) n;
create function fixture.attempt(n int,day_start timestamptz default date_trunc('day',now(),'Europe/London'))
returns boolean language sql security invoker set search_path='' as $$
  select public.reserve_legacy_dispatch(l.id,l.send_claimed_at,l.updated_at,l.sender_email,
    day_start,l.updated_by,m.connected_at,l.project_id,l.recipient_email,l.follow_up_enabled,
    case when l.follow_up_step>0 then now()-interval '5 days' end,'123','fictional') is not null
  from public.outreach_leads l join public.outreach_mailbox_state m on m.mailbox_email=l.sender_email
  where l.project_id='dispatch'||n;
$$;
grant usage on schema fixture to service_role;
set local role service_role;
do $$ begin
  if fixture.attempt(1,now()-interval '2 days') then raise exception 'Stale day'; end if;
  update public.outreach_leads set attio_project_record_id='other' where project_id='dispatch1';
  if fixture.attempt(1) then raise exception 'Conflicting CRM link'; end if;
  update public.outreach_leads set attio_record_id='other' where project_id='dispatch1';
  if fixture.attempt(1) then raise exception 'Replaced CRM link'; end if;
  update public.outreach_leads set attio_record_id='fictional',attio_project_record_id='fictional'
    where project_id='dispatch1';
  update public.outreach_mailbox_state set watch_expiration=now()+interval '25 seconds';
  if fixture.attempt(1) then raise exception 'Short watch'; end if;
  update public.outreach_mailbox_state set watch_expiration='infinity';
  if fixture.attempt(1) then raise exception 'Infinite watch'; end if;
  update public.outreach_mailbox_state set watch_expiration=now()+interval '1 hour',gmail_history_id='124';
  if fixture.attempt(1) then raise exception 'Changed cursor'; end if;
  update public.outreach_mailbox_state set gmail_history_id='123',last_error='hold';
  if fixture.attempt(1) then raise exception 'Mailbox error'; end if;
  update public.outreach_mailbox_state set last_error=null;
  if (select count(*) from public.outreach_leads l where l.project_id like 'dispatch%'
      and (public.phase3_presend_check(array[l.id],l.sender_email,false,'test',0)->>'pass')::boolean)<>4
    then raise exception 'Expected four concurrent preflight passes at 59'; end if;
end $$;
