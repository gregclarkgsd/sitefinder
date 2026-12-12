-- Included inside isolation.sql's offline transaction with its two tenants.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' then raise exception 'Offline only'; end if;
  begin
    insert into public.research_workers(user_id,tenant_id,expires_at)
      select user_id,tenant_id,now()+interval '1 hour' from public.tenant_members limit 1;
    raise exception 'Member enrolled as worker';
  exception when foreign_key_violation then null;
  end;
end $$;
-- A legacy run and its task must stay invisible. Only a fresh, approved
-- workspace command can be claimed by this worker.
insert into sitefinder_authz.research_targets select id,'same',name,slug||'.test' from public.tenants;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
select public.workspace_research_action('20000000-0000-4000-8000-000000000001','queue',
  '11111111-1111-4111-8111-111111111111',
  '{"name":"Worker test","companies":[{"companyId":"same","companyName":"Alpha","domain":"alpha.test"}],
    "sources":{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}}');
reset role;
insert into auth.users(id) values('30000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into public.research_workers(user_id,tenant_id,expires_at)
  values('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',now()+interval '1 hour'),
        ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',now()-interval '1 hour');
\ir identity-test.sql
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
begin
  if exists(select from public.research_workers) then raise exception 'Human read bindings'; end if;
  update public.research_runs set status='running';
  if found then raise exception 'Human used worker update'; end if;
end $$;
set local "request.jwt.claims"='{"sub":"30000000-0000-4000-8000-000000000002"}';
do $$
begin
  if exists(select from public.research_runs) then raise exception 'Expired worker read'; end if;
end $$;
set local "request.jwt.claims"='{"sub":"30000000-0000-4000-8000-000000000001"}';
\if :{?emit_queue}
select 'QUEUE_FIXTURE:'||json_build_object(
  'run',(select row_to_json(r) from (select id,name,source,status,company_limit,configuration,created_at
    from public.research_runs where status='queued') r),
  'tasks',(select json_agg(q) from (select id,run_id,company_id,company_name,domain,status,created_at
    from public.research_tasks) q))::text;
\endif
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  r uuid;
  task uuid;
begin
  if (select count(*) from public.research_workers)<>1 or exists(select from public.ccs_projects)
    or exists(select from public.research_candidates) or exists(select from public.research_events)
    or exists(select from public.tenant_members) or exists(select from public.outreach_leads)
    then raise exception 'Worker read too broad'; end if;
  select id into strict task from public.research_tasks;
  update public.research_runs set status='running' where tenant_id=b;
  if found then raise exception 'Wrong tenant claim'; end if;
  update public.research_runs set status='running',updated_by=null where status='queued'
    returning id into strict r;
  update public.research_runs set status='running' where status='queued';
  if found then raise exception 'Duplicate claim'; end if;
  update public.research_tasks set status='running',updated_by=null where run_id=r and id=task;
  if not found then raise exception 'Task unavailable'; end if;
  insert into public.research_events(tenant_id,run_id,task_id,sequence,event_type,message)
    values(a,r,task,2,'run','Test') on conflict do nothing;
  insert into public.research_candidates(tenant_id,run_id,task_id,external_candidate_id,company_id,name,
    job_title,role_category,source_kind,source_url,confidence)
    values(a,r,task,'unique','same','Test','Test','test','test','https://example.test',0.1);
  begin
    insert into public.research_events(tenant_id,run_id,sequence,event_type,message) values(b,r,3,'run','Test');
    raise exception 'Worker inserted foreign event';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.research_candidates set review_status='approved';
    raise exception 'Worker approval';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.research_tasks set domain='changed.test';
    raise exception 'Worker changed approved target';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.research_workers set tenant_id=b;
    raise exception 'Worker reassigned self';
  exception when insufficient_privilege then null;
  end;
  if public.workspace_research_action(a,'control',r,'{"status":"paused"}') is not null
    then raise exception 'Worker issued human pause'; end if;
end $$;
reset role;
-- The original worker must lose access without needing to refresh its JWT.
savepoint claim_test;
update public.research_workers set binding_id=gen_random_uuid();
set local role authenticated;
do $$
begin
  if exists(select from public.research_runs) or exists(select from public.research_tasks) then
    raise exception 'Replacement inherited a prior claim'; end if;
  update public.research_runs set status='completed';
  if found then raise exception 'Replacement completed a prior claim'; end if;
end $$;
rollback to claim_test;
delete from sitefinder_authz.research_targets;
set local role authenticated;
do $$
begin
  if exists(select from public.research_runs) or exists(select from public.research_tasks) then
    raise exception 'Withdrawn target still available'; end if;
end $$;
rollback to claim_test;
set local role authenticated;
do $$
declare r uuid;
begin
  select id into strict r from public.research_runs where worker_binding is not null and started_at is not null;
  update public.research_runs set status='completed' where id=r;
  if not found then raise exception 'Completion denied'; end if;
  update public.research_tasks set status='failed' where run_id=r;
  if found then raise exception 'Stale progress accepted'; end if;
end $$;
reset role;
delete from public.research_workers;
set local role authenticated;
do $$
begin
  if exists(select from public.research_runs) then raise exception 'Revoked worker access'; end if;
end $$;
reset role;
