-- One provider thread ID, author and message ID reused by two tenants.
savepoint replies;
do $$ begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
insert into auth.users(id,email_confirmed_at) values('50000000-0000-4000-8000-000000000001',now()),
  ('50000000-0000-4000-8000-000000000002',now());
insert into sitefinder_authz.mail_readers(user_id,tenant_id,account,generation,expires_at)
  select replace(tenant_id::text,'20000000-','50000000-')::uuid,tenant_id,account,generation,now()+interval '10 minutes'
    from sitefinder_authz.provider_accounts where provider='gmail';
do $$ begin
  begin
    update sitefinder_authz.mail_readers set expires_at='infinity';
    raise exception 'Unbounded mailbox access';
  exception when check_violation then null;
  end;
end $$;
update public.outreach_leads set status='sent',sent_at=now(),gmail_thread_id='shared',
  follow_up_enabled=true,next_follow_up_at=now()+interval '1 day',
  gmail_message_id='original',recipient_email='buyer@example.test' where project_id='same' and status='approved';
-- Force a suppression failure; neither history nor lead state may commit.
savepoint fail_optout;
alter table public.outreach_suppressions add constraint simulate_failure check(source<>'gmail-reply') not valid;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000001"}';
do $$ begin
  begin
    perform sitefinder_authz.record_reply('alpha@example.test','shared','failed','buyer@example.test','opt_out');
    raise exception 'Suppression failure not exercised';
  exception when check_violation then null;
  end;
end $$;
reset role;
do $$ begin
  if exists(select from public.outreach_communications where direction='inbound')
    or exists(select from public.outreach_leads where recipient_email='buyer@example.test' and status<>'sent')
    then raise exception 'Partial reply survived failure'; end if;
end $$;
rollback to fail_optout;
-- A shared thread across two projects in the same mailbox is ambiguous.
update public.outreach_leads set sender_email='alpha@example.test',gmail_thread_id='shared'
  where project_id='next' and tenant_id='20000000-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.record_reply('alpha@example.test','shared','ambiguous','buyer@example.test','reply')<>'hold'
    then raise exception 'Ambiguous thread accepted'; end if;
end $$;
rollback to fail_optout;
release savepoint fail_optout;
-- A late opt-out during an ambiguous follow-up must protect this buyer
-- without erasing the open claim or changing another workspace.
savepoint late_stop;
update public.outreach_leads set status='reconciliation_required',send_claimed_at=now(),send_error='pending'
  where gmail_thread_id='shared';
do $$ declare
  x record;
  seen int:=0;
begin
  for x in select * from sitefinder_authz.mail_readers loop
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',x.user_id)::text,true);
    if sitefinder_authz.record_reply(x.account,'shared','late','buyer@example.test','opt_out')<>'recorded'
      or sitefinder_authz.record_reply(x.account,'shared','late','buyer@example.test','opt_out')<>'duplicate'
      then raise exception 'Lost late opt-out'; end if;
    reset role;
    seen:=seen+1;
    if (select count(*) from public.outreach_suppressions where email='buyer@example.test')<>seen
      or not exists(select from public.outreach_suppressions where tenant_id=x.tenant_id and email='buyer@example.test')
      or not exists(select from public.outreach_leads where tenant_id=x.tenant_id and gmail_thread_id='shared'
        and status='reconciliation_required' and send_claimed_at=now() and send_error='pending'
        and last_unsubscribe_at is not null and last_reply_at is null and not follow_up_enabled and next_follow_up_at is null)
      then raise exception 'Late opt-out boundary'; end if;
  end loop;
  if seen<>2 then raise exception 'Missing readers'; end if;
end $$;
rollback to late_stop;
release savepoint late_stop;
savepoint missing_receipt;
update public.outreach_leads set gmail_message_id=U&'\202f\feff' where gmail_thread_id='shared';
do $$ declare x record;
begin
  for x in select * from sitefinder_authz.mail_readers loop
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',x.user_id)::text,true);
    if sitefinder_authz.record_reply(x.account,'shared','stop','buyer@example.test','opt_out')<>'hold'
      or sitefinder_authz.record_reply(x.account,'shared','ordinary','buyer@example.test','reply')<>'hold'
      then raise exception 'Attributed reply without send evidence'; end if;
    reset role;
    if not exists(select from public.outreach_suppressions where tenant_id=x.tenant_id and email='buyer@example.test')
      or exists(select from public.outreach_communications where direction='inbound')
      then raise exception 'Missing stop or invented reply'; end if;
  end loop;
end $$;
rollback to missing_receipt;
release savepoint missing_receipt;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.record_reply('alpha@example.test','shared','reply','buyer@example.test','reply')<>'hold'
    then raise exception 'Admin claimed reader identity'; end if;
end $$;
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000001"}';
do $$ declare
  m text := 'alpha@example.test';
  a text := 'buyer@example.test';
begin
  if exists(select from public.outreach_leads) or exists(select from public.tenant_members)
    or sitefinder_authz.record_reply('beta@example.test','shared','reply',a,'reply')<>'hold'
    or sitefinder_authz.record_reply(m,'missing','reply',a,'reply')<>'hold'
    or sitefinder_authz.record_reply(m,'shared','reply','wrong@example.test','reply')<>'hold'
    then raise exception 'Reader authority too broad'; end if;
  if sitefinder_authz.record_reply(m,'shared','reply',a,'opt_out')<>'recorded'
    then raise exception 'No opt out'; end if;
  if sitefinder_authz.record_reply(m,'shared','reply',a,'opt_out')<>'duplicate'
    or sitefinder_authz.record_reply(m,'shared','reply',a,'reply')<>'hold'
    then raise exception 'Duplicate or conflicting reply'; end if;
  if sitefinder_authz.record_reply(m,'shared','later',a,'reply')<>'recorded'
    then raise exception 'Missing subsequent reply'; end if;
  perform set_config('request.jwt.claims','{"sub":"50000000-0000-4000-8000-000000000002"}',true);
  if sitefinder_authz.record_reply('beta@example.test','shared','reply',a,'reply')<>'recorded'
    then raise exception 'Other account could not use same message ID'; end if;
end $$;
reset role;
do $$ declare
  a uuid := '20000000-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.outreach_communications where direction='inbound')<>3
    or exists(select from public.outreach_leads where gmail_thread_id='shared'
      and (follow_up_enabled or next_follow_up_at is not null or last_reply_at is null))
    or (select count(*) from public.outreach_suppressions where email='buyer@example.test')<>1
    or not exists(select from public.outreach_suppressions where tenant_id=a and email='buyer@example.test')
    or not exists(select from public.outreach_leads where tenant_id=a and status='suppressed' and last_unsubscribe_at is not null)
    or not exists(select from public.outreach_leads where tenant_id<>a and status='replied' and last_unsubscribe_at is null)
    then raise exception 'Reply history or workspace isolation failed'; end if;
end $$;
update sitefinder_authz.provider_accounts set enabled=false where provider='gmail';
update sitefinder_authz.provider_accounts set enabled=true where provider='gmail';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.record_reply('alpha@example.test','shared','new','buyer@example.test','reply')<>'hold'
    then raise exception 'Old reader after reconnection'; end if;
end $$;
rollback to replies;
release savepoint replies;
