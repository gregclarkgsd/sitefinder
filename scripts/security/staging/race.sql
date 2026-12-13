-- Disposable sf_ci only. Persist these synthetic jobs until the private cluster
-- shuts down so independent database sessions can contend for the same rows.
do $$
begin
  if current_database()<>'sf_ci' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    or exists(select from auth.users) or exists(select from public.tenants) then
    raise exception 'Use an empty offline CI cluster';
  end if;
end $$;
\ir identity.sql
\ir research-actions.sql
\ir research.sql
\ir integrations.sql
\ir handoffs.sql
insert into auth.users(id) values('10000000-0000-4000-8000-000000000001'),('30000000-0000-4000-8000-000000000001');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into public.tenants(id,name,slug) values('20000000-0000-4000-8000-000000000001','Race','race');
insert into public.tenant_members(tenant_id,user_id,role)
  values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','admin');
insert into public.research_workers(tenant_id,user_id,expires_at)
  values('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',now()+interval '10 minutes');
insert into sitefinder_authz.research_targets select id,'race','Race','race.test' from public.tenants;
create table sitefinder_authz.claim_receipts(job uuid primary key, process int not null);
revoke all on sitefinder_authz.claim_receipts from public,anon,authenticated,service_role;
grant insert on sitefinder_authz.claim_receipts to authenticated;
-- Two projects with the same buyer, two lead IDs, one mailbox.
insert into auth.users(id) values('40000000-0000-4000-8000-000000000001');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into sitefinder_authz.provider_accounts(tenant_id,provider,account,enabled)
  select id,'attio','race',true from public.tenants union all
  select id,'gmail','race@example.test',true from public.tenants;
insert into sitefinder_authz.mail_allowances(tenant_id,account,rolling_limit)
  select id,'race@example.test',2 from public.tenants;
insert into public.outreach_mailbox_state(tenant_id,mailbox_email,connected_at)
  select id,'race@example.test',now() from public.tenants;
insert into sitefinder_authz.dispatchers(user_id,tenant_id,provider,account,expires_at)
  select '40000000-0000-4000-8000-000000000001',id,'gmail','race@example.test',now()+interval '10 minutes'
    from public.tenants;
insert into public.ccs_projects(tenant_id,project_id,project_name,payload_hash,site_closed)
  select id,n::text,'Race','fixture',false from public.tenants cross join generate_series(1,6) n;
insert into public.attio_sync_links(tenant_id,entity_type,source_key,project_id,attio_object_slug,attio_account,attio_record_id,sync_status)
  select tenant_id,'project',project_id,project_id,'projects','race',project_id,'synced' from public.ccs_projects;
insert into public.outreach_leads(id,tenant_id,project_id,project_name,recipient_email,sender_email,status,approved_by,
  approved_at,email_subject,email_body,attio_record_id,attio_project_record_id,attio_synced_at)
  select ('50000000-0000-4000-8000-00000000000'||project_id)::uuid,tenant_id,project_id,project_name,
    case project_id when '1' then 'Buyer@example.test' when '2' then 'buyer@example.test'
      else 'different-'||project_id||'@example.test' end,
    'race@example.test','approved','10000000-0000-4000-8000-000000000001',now(),'Subject','Body',project_id,project_id,now()
    from public.ccs_projects;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
select count(public.workspace_research_action('20000000-0000-4000-8000-000000000001','queue',
  gen_random_uuid(),
  '{"name":"Concurrent test","companies":[{"companyId":"race","companyName":"Race","domain":"race.test"}],
    "sources":{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}}'))
  from generate_series(1,12);

select sitefinder_authz.seal_handoff(tenant_id,id,'gmail',
    decode(public.workspace_handoff_preview(tenant_id,id)->>'digest','hex'))
  from public.outreach_leads;
