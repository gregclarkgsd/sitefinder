-- Strictly nested in the disposable integration rehearsal.
savepoint simulate_dispatch;
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
insert into auth.users(id) values('40000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002'),('40000000-0000-4000-8000-000000000003');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into sitefinder_authz.dispatchers(user_id,tenant_id,provider,account,expires_at)
select ('40000000-0000-4000-8000-00000000000'||case when provider='attio' then 3
  when account='alpha@example.test' then 1 else 2 end)::uuid,tenant_id,provider,account,now()+interval '10 minutes'
  from sitefinder_authz.provider_accounts where provider='gmail' or account='alpha';

set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  item record;
  preview jsonb;
  fingerprint bytea;
begin
  if has_table_privilege('sitefinder_authz.handoffs','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('sitefinder_authz.dispatchers','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('sitefinder_authz.mail_allowances','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('sitefinder_authz.handoff_context(uuid,uuid,uuid)','EXECUTE')
    or has_function_privilege('anon','public.workspace_handoff_preview(uuid,uuid)','EXECUTE')
    then raise exception 'Unexpected handoff privilege'; end if;
  for item in select id,project_id from public.outreach_leads where status='approved' loop
    preview:=public.workspace_handoff_preview(a,item.id);
    if preview->>'provider' is distinct from (case when item.project_id='same' then 'gmail' else 'attio' end)
      then raise exception 'Wrong preview: %',preview; end if;
    fingerprint:=decode(preview->>'digest','hex');
    if sitefinder_authz.seal_handoff(a,item.id,preview->>'provider',decode('00','hex')) then
      raise exception 'Unreviewed state sealed'; end if;
    if not sitefinder_authz.seal_handoff(a,item.id,preview->>'provider',fingerprint) then
      raise exception 'Could not seal approved job'; end if;
    if sitefinder_authz.seal_handoff(a,item.id,preview->>'provider',fingerprint)
      or public.workspace_handoff_preview(a,item.id) is not null
      or sitefinder_authz.claim_handoff(a,item.id,preview->>'provider') is not null then
      raise exception 'Duplicate seal or human dispatch'; end if;
    perform set_config('test.'||(preview->>'provider'),item.id::text,true);
  end loop;
end $$;
reset role;
do $$ begin
  if (select count(*) from sitefinder_authz.handoffs where state='queued')<>2 then
    raise exception 'Incomplete handoff fixture'; end if;
end $$;

-- Rehearse independent changes after approval, then restore the original job.
savepoint change_after_review;
insert into public.outreach_suppressions(tenant_id,email,reason)
  values('20000000-0000-4000-8000-000000000001','same@example.test','Late opt-out');
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Late opt-out ignored'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from sitefinder_authz.handoffs where provider='gmail' and state='blocked') then
    raise exception 'Opt-out was not recorded'; end if;
end $$;
rollback to change_after_review;
update public.outreach_leads set email_body='Changed since approval' where id=current_setting('test.gmail')::uuid;
update public.outreach_leads set recipient_email='different@example.test' where id=current_setting('test.attio')::uuid;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Changed body ignored'; end if;
  perform set_config('request.jwt.claims','{"sub":"40000000-0000-4000-8000-000000000003"}',true);
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.attio')::uuid,'attio') is not null
    then raise exception 'Changed recipient ignored'; end if;
end $$;
rollback to change_after_review;
insert into public.outreach_communications(tenant_id,project_id,direction,channel,status,recipient_email,created_by)
  values('20000000-0000-4000-8000-000000000001','next','outbound','email','sent',
    'Same@example.test','10000000-0000-4000-8000-000000000001');
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Recent contact on another project ignored'; end if;
end $$;
rollback to change_after_review;
insert into auth.users(id) values('10000000-0000-4000-8000-000000000099');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into public.tenant_members(tenant_id,user_id,role)
  values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000099','admin');
update public.tenant_members set role='viewer' where user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Demoted approver still authorised'; end if;
end $$;
rollback to change_after_review;
update auth.users set banned_until=now()+interval '1 hour' where id='40000000-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Banned dispatcher retained binding'; end if;
end $$;
rollback to change_after_review;
update auth.users set deleted_at=now() where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000003"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.attio')::uuid,'attio') is not null
    then raise exception 'Deleted approver retained privileges'; end if;
end $$;
rollback to change_after_review;
update sitefinder_authz.provider_accounts set enabled=false where provider='attio';
update sitefinder_authz.provider_accounts set enabled=true where provider='attio';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Reconnected CRM did not invalidate email seal'; end if;
end $$;
rollback to change_after_review;
-- Revoking access or replacing a credential invalidates an existing seal.
update sitefinder_authz.dispatchers set binding_id=gen_random_uuid() where provider='gmail';
update sitefinder_authz.dispatchers set expires_at=now() where provider='attio';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$ begin
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.gmail')::uuid,'gmail') is not null
    then raise exception 'Rotated binding claimed stale intent'; end if;
  perform set_config('request.jwt.claims','{"sub":"40000000-0000-4000-8000-000000000003"}',true);
  if sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',current_setting('test.attio')::uuid,'attio') is not null
    then raise exception 'Expired binding claimed job'; end if;
end $$;
rollback to change_after_review;

set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000002"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  email uuid := current_setting('test.gmail')::uuid;
  crm uuid := current_setting('test.attio')::uuid;
  attempt uuid;
  other uuid;
begin
  if sitefinder_authz.claim_handoff(a,email,'gmail') is not null
    or sitefinder_authz.claim_handoff(b,email,'gmail') is not null
    then raise exception 'Other tenant claimed email'; end if;
  perform set_config('request.jwt.claims','{"sub":"40000000-0000-4000-8000-000000000001"}',true);
  if exists(select from public.outreach_leads) or exists(select from public.tenant_members)
    or sitefinder_authz.claim_handoff(a,crm,'attio') is not null then raise exception 'Dispatcher authority too broad'; end if;
  attempt:=sitefinder_authz.claim_handoff(a,email,'gmail');
  if attempt is null then raise exception 'No email claim'; end if;
  if sitefinder_authz.claim_handoff(a,email,'gmail') is not null then raise exception 'Second claim'; end if;
  if not sitefinder_authz.finish_handoff(a,attempt,null) then raise exception 'No timeout record'; end if;
  if sitefinder_authz.claim_handoff(a,email,'gmail') is not null then raise exception 'Blind retry'; end if;
  perform set_config('request.jwt.claims','{"sub":"40000000-0000-4000-8000-000000000002"}',true);
  if sitefinder_authz.finish_handoff(a,attempt,'wrong-tenant') or sitefinder_authz.finish_handoff(b,attempt,'wrong-tenant')
    then raise exception 'Other tenant supplied receipt'; end if;
  perform set_config('request.jwt.claims','{"sub":"40000000-0000-4000-8000-000000000003"}',true);
  if sitefinder_authz.finish_handoff(a,attempt,'wrong-provider') then raise exception 'Wrong provider receipt'; end if;
  other:=sitefinder_authz.claim_handoff(a,crm,'attio');
  if other is null or not sitefinder_authz.finish_handoff(a,other,'synthetic-crm-id')
    then raise exception 'CRM claim or receipt failed'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from sitefinder_authz.handoffs where provider='gmail' and state='uncertain') then
    raise exception 'Unknown delivery state was lost'; end if;
  perform set_config('test.late',(select claim_id::text from sitefinder_authz.handoffs where provider='gmail'),true);
end $$;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  attempt uuid := current_setting('test.late')::uuid;
begin
  if not sitefinder_authz.finish_handoff(a,attempt,'late-receipt') then raise exception 'Late confirmation rejected'; end if;
  if sitefinder_authz.finish_handoff(a,attempt,'changed-receipt') then raise exception 'Receipt rewritten'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from sitefinder_authz.handoffs where state='confirmed')<>2
    or exists(select from public.outreach_leads where sent_at is not null)
    or exists(select from public.outreach_communications where direction='outbound')
    then raise exception 'Ledger or business state mismatch'; end if;
end $$;
rollback to simulate_dispatch;
release savepoint simulate_dispatch;
