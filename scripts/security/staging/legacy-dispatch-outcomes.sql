-- Terminal-state tests in the same disposable database as the race.
do $$ begin
  if current_database()<>'sf_recovery' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
update legacy_dispatch.pending set reserved_at=now()-interval '3 days';
set local role service_role;
do $$
declare
  hold legacy_dispatch.pending%rowtype;
  other int;
begin
  select * into strict hold from legacy_dispatch.pending;
  other:=case when hold.project_id='dispatch1' then 2 else 1 end;
  if fixture.attempt(other) or public.finish_legacy_dispatch(hold.ticket,null)
    or public.finish_legacy_dispatch(hold.ticket,'missing')
    then raise exception 'Released an unresolved reservation'; end if;

  -- Definitive rejection: exact initial claim reset, matching ticket only.
  update public.outreach_leads set status='approved',send_claimed_at=null,updated_at=now()
    where id=hold.lead_id;
  if public.finish_legacy_dispatch(gen_random_uuid(),null) then raise exception 'Wrong ticket'; end if;
  if not public.finish_legacy_dispatch(hold.ticket,null) then raise exception 'Rejection failed'; end if;
  if public.finish_legacy_dispatch(hold.ticket,null) then raise exception 'Replayed rejection'; end if;

  -- Historical jobs without a private receipt are not selected. An
  -- incomplete delivery record must still block the entire mailbox.
  update public.outreach_leads set status='sent',sent_at=now()-interval '7 days'
    where id=hold.lead_id;
  if fixture.attempt(other) then raise exception 'Bypassed missing message ID'; end if;
  update public.outreach_leads set status='approved',sent_at=null where id=hold.lead_id;

  update public.ccs_projects set marker_email='replacement@example.test' where project_id='dispatch'||other;
  if fixture.attempt(other) then raise exception 'Missed replacement contact'; end if;
  update public.ccs_projects set marker_email='buyer'||other||'@example.test',main_contractor='New'
    where project_id='dispatch'||other;
  if fixture.attempt(other) then raise exception 'Missed replacement contractor'; end if;
  update public.ccs_projects set main_contractor='Example' where project_id='dispatch'||other;

  -- A late opt-out must still block inside the serialized policy check.
  insert into public.outreach_suppressions(email,reason,created_by)
    values('buyer'||other||'@example.test','synthetic',hold.actor);
  if fixture.attempt(other) then raise exception 'Missed suppression'; end if;
  delete from public.outreach_suppressions where email='buyer'||other||'@example.test';

  -- Simulate a follow-up after an older first send. The old receipt must
  -- not close the new reservation. Its first-touch time stays unchanged.
  update public.outreach_leads set sent_at=now()-interval '10 days',
    gmail_message_id='first',gmail_thread_id='thread',follow_up_step=1 where project_id='dispatch'||other;
  if fixture.attempt(other) then raise exception 'Legacy default allowed follow-up'; end if;
  begin
    insert into legacy_dispatch.receipts(lead_id,step,actor,approved_at,sender,recipient,project_id,message_id,thread_id,due_at,attio_id)
      select id,0,approved_by,approved_at,sender_email,recipient_email,project_id,'first','thread',now()-interval '5 days','other'
      from public.outreach_leads where project_id='dispatch'||other;
    if fixture.attempt(other) then raise exception 'Receipt was for a different Attio project'; end if;
    raise sqlstate 'SF001'; -- discard the deliberately mismatched fixture
  exception when sqlstate 'SF001' then null;
  end;
  insert into legacy_dispatch.receipts(lead_id,step,actor,approved_at,sender,recipient,project_id,message_id,thread_id,due_at,attio_id)
    select id,0,approved_by,approved_at,sender_email,recipient_email,project_id,'first','thread',now()-interval '5 days','fictional'
    from public.outreach_leads where project_id='dispatch'||other;
  update public.outreach_leads set gmail_thread_id='other' where project_id='dispatch'||other;
  if fixture.attempt(other) then raise exception 'Missed changed thread'; end if;
  update public.outreach_leads set gmail_thread_id='thread',follow_up_enabled=false where project_id='dispatch'||other;
  if fixture.attempt(other) then raise exception 'Missed withdrawn sequence'; end if;
  update public.outreach_leads set follow_up_enabled=true where project_id='dispatch'||other;
  if fixture.attempt(other) is not true then raise exception 'Expected replacement'; end if;
  select * into strict hold from legacy_dispatch.pending;
  update public.outreach_leads set status='sent',send_claimed_at=null,
    gmail_message_id='second',next_follow_up_at=now()+interval '120 hours',updated_at=now() where id=hold.lead_id;
  if public.finish_legacy_dispatch(hold.ticket,'second') or public.finish_legacy_dispatch(hold.ticket,null)
    then raise exception 'Missing communication allowed release'; end if;
  insert into public.outreach_communications(project_id,outreach_lead_id,direction,channel,status,
      provider,provider_message_id,sender_email,recipient_email,occurred_at,created_by)
    values(hold.project_id,hold.lead_id,'outbound','email','sent','gmail','second',
      hold.sender,hold.recipient,now(),hold.actor);
  if public.finish_legacy_dispatch(hold.ticket,'first') then raise exception 'Stale message'; end if;
  update public.outreach_leads set attio_record_id='other',attio_project_record_id='other' where id=hold.lead_id;
  if public.finish_legacy_dispatch(hold.ticket,'second') then raise exception 'Closed against a different CRM project'; end if;
  update public.outreach_leads set attio_record_id='fictional',attio_project_record_id='fictional' where id=hold.lead_id;
  if not public.finish_legacy_dispatch(hold.ticket,'second') then raise exception 'Receipt rejected'; end if;
  if public.finish_legacy_dispatch(hold.ticket,'second') then raise exception 'Replayed message'; end if;
  if not exists(select from legacy_dispatch.receipts where lead_id=hold.lead_id and step=1
    and message_id='second' and due_at=now()+interval '120 hours') then raise exception 'Missing next step'; end if;
  if exists(select from legacy_dispatch.pending) then raise exception 'Remaining reservation'; end if;
  select substring(project_id from '[0-9]+$')::int into strict other
    from public.outreach_leads where status='sending' order by project_id limit 1;
  if fixture.attempt(other) is not false then raise exception 'Exceeded last slot'; end if;
end $$;
