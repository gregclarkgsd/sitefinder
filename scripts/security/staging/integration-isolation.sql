-- Requires the synthetic contractors, same project ID and same suppressed
-- address from isolation.sql. Tests run only in that rollback transaction.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' then raise exception 'Offline only'; end if;
end $$;
insert into sitefinder_authz.provider_accounts(tenant_id,provider,account,enabled)
  select id,'attio',slug,true from public.tenants union all
  select id,'gmail',slug||'@example.test',true from public.tenants;
insert into sitefinder_authz.mail_allowances(tenant_id,account,rolling_limit)
  select tenant_id,account,1 from sitefinder_authz.provider_accounts where provider='gmail';
insert into public.outreach_mailbox_state(tenant_id,mailbox_email,connected_at)
  select id,slug||'@example.test',now() from public.tenants;
update public.ccs_projects set site_closed=false;
insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,sender_email,
  status,approved_by,approved_at,email_subject,email_body)
  select t.id,'same','Synthetic','same@example.test',t.slug||'@example.test',
    'approved',a.user_id,now(),'Test','Test'
  from public.tenants t join public.tenant_members a on a.tenant_id=t.id and a.role='admin';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
begin
  begin
    update public.attio_sync_links set attio_account='beta' where tenant_id=a;
    raise exception 'Foreign Attio link';
  exception when foreign_key_violation then null; end;
  begin
    update public.outreach_mailbox_state set mailbox_email='beta@example.test' where tenant_id=a;
    raise exception 'Foreign Gmail mailbox';
  exception when foreign_key_violation then null; end;
  begin
    insert into sitefinder_authz.provider_accounts values(b,'gmail','alpha@example.test',true);
    raise exception 'Shared provider identity';
  exception when unique_violation then null; end;
end $$;
-- Use a separate project for the first Attio handoff (no existing link).
insert into public.ccs_projects(tenant_id,project_id,project_name,payload_hash,site_closed)
  select id,'next','Next','fixture',false from public.tenants;
insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,approved_by,approved_at)
  select tenant_id,'next','Next','new@example.test','approved',user_id,now()
  from public.tenant_members where role='admin';
update public.attio_sync_links x set attio_account=t.slug,attio_record_id='same-id',sync_status='synced'
  from public.tenants t where t.id=x.tenant_id;
update public.outreach_leads set attio_record_id='same-id',attio_project_record_id='same-id',attio_synced_at=now()
  where recipient_email='same@example.test';
insert into public.outreach_suppressions(tenant_id,email,reason)
  values('20000000-0000-4000-8000-000000000002','same@example.test','fixture');
select set_config('test.beta_lead',id::text,true) from public.outreach_leads
  where tenant_id='20000000-0000-4000-8000-000000000002' and project_id='next';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  foreign_lead uuid := current_setting('test.beta_lead')::uuid;
begin
  if sitefinder_authz.preview_handoff(a,foreign_lead)<>'blocked'
    or sitefinder_authz.preview_handoff(b,foreign_lead)<>'blocked'
    then raise exception 'Foreign handoff'; end if;
  if sitefinder_authz.preview_handoff(a,(select id from public.outreach_leads where project_id='next'))<>'preview_attio'
    or sitefinder_authz.preview_handoff(a,(select id from public.outreach_leads where recipient_email='same@example.test'))<>'preview_gmail'
    then raise exception 'Expected own preview'; end if;
  begin
    perform 1 from sitefinder_authz.provider_accounts;
    raise exception 'Account registry exposed';
  exception when insufficient_privilege then null; end;
end $$;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000002"}';
do $$
begin
  if exists(select from public.outreach_leads where recipient_email='same@example.test'
    and sitefinder_authz.preview_handoff(tenant_id,id)<>'blocked')
    then raise exception 'Suppression bypass'; end if;
end $$;
reset role;
\ir both-providers.sql
\ir handoff-test.sql
\ir connection-test.sql
\ir inbound-test.sql
update public.outreach_leads set sender_email='beta@example.test' where tenant_id='20000000-0000-4000-8000-000000000001';
update public.outreach_leads set approved_by='10000000-0000-4000-8000-000000000002' where project_id='next';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
begin
  if exists(select from public.outreach_leads where sitefinder_authz.preview_handoff(tenant_id,id)<>'blocked')
    then raise exception 'Foreign sender or approver accepted'; end if;
end $$;
reset role;
