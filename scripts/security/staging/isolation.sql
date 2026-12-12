-- Isolated synthetic fixtures. No imported contact details or real identities.
\set ON_ERROR_STOP 1
begin;
\ir identity.sql
\ir research-actions.sql
\ir research.sql
\ir integrations.sql
\ir handoffs.sql
\ir connection.sql
\ir inbound.sql
do $$
begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' then raise exception 'Offline only'; end if;
  if exists(select from pg_class where relnamespace='public'::regnamespace and relkind='r'
    and (not relrowsecurity or has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      or has_table_privilege('authenticated',oid,'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
      or has_table_privilege('service_role',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))) then
    raise exception 'Unexpected staging grants';
  end if;
  if exists(select from pg_policies where schemaname='public' and
    (qual ilike '%auth.jwt%' or with_check ilike '%auth.jwt%')) then
    raise exception 'Unexpected claim-based policies';
  end if;
end $$;
insert into auth.users(id,email) values
  ('10000000-0000-4000-8000-000000000001','one@example.test'),
  ('10000000-0000-4000-8000-000000000002','two@example.test'),
  ('10000000-0000-4000-8000-000000000003','both@example.test');
update auth.users set email_confirmed_at=now() where email_confirmed_at is null;
insert into public.tenants(id,name,slug) values
  ('20000000-0000-4000-8000-000000000001','Alpha','alpha'),
  ('20000000-0000-4000-8000-000000000002','Beta','beta');
insert into public.tenant_members(tenant_id,user_id,role) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','admin'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','admin'),
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','member'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','viewer');

do $$
declare
  t uuid;
  actor uuid;
  lead uuid;
  run uuid;
  task uuid;
begin
  for t,actor in select tenant_id,user_id from public.tenant_members where role='admin' loop
    insert into public.ccs_projects(tenant_id,project_id,project_name,payload_hash) values(t,'same','Shared site','fixture');
    if exists(select from public.outreach_leads where tenant_id=t) then raise exception 'Automatic outreach'; end if;
    insert into public.project_notes(tenant_id,project_id,project_name,note,updated_by) values(t,'same','Shared site',t::text,actor);
    insert into public.saved_projects(tenant_id,project_id,project_name,saved_by) values(t,'same','Shared site',actor);
    insert into public.lead_tracking(tenant_id,project_id,updated_by) values(t,'same',actor);
    insert into public.project_tasks(tenant_id,project_id,project_name,title,created_by,updated_by)
      values(t,'same','Shared site','Review',actor,actor);
    insert into public.ccs_project_enrichment(tenant_id,project_id) values(t,'same');
    insert into public.attio_sync_links(tenant_id,entity_type,source_key,project_id,attio_object_slug)
      values(t,'project','same','same','projects');
    insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status)
      values(t,'same','Shared site','test@example.test','skipped') returning id into lead;
    insert into public.outreach_communications(tenant_id,project_id,outreach_lead_id,channel,direction)
      values(t,'same',lead,'note','internal');
    insert into public.outreach_reply_outcomes(tenant_id,project_id,outreach_lead_id,provider_message_id,outcome,confidence,evidence)
      values(t,'same',lead,'fixture','manual_review',0.5,'test');
    insert into public.outreach_suppressions(tenant_id,email,reason) values(t,'test@example.test','test');
    insert into public.research_runs(tenant_id,name,company_limit) values(t,'Test',1) returning id into run;
    insert into public.research_tasks(tenant_id,run_id,company_id,company_name,domain)
      values(t,run,'same','Company','example.test') returning id into task;
    insert into public.research_events(tenant_id,run_id,task_id,sequence,event_type,message)
      values(t,run,task,1,'run','Test');
    insert into public.research_candidates(tenant_id,run_id,task_id,external_candidate_id,company_id,name,
      job_title,role_category,source_kind,source_url,confidence)
      values(t,run,task,'fixture','same','Test','Test','test','test','https://example.test',0.1);
  end loop;
end $$;

-- Foreign keys must block cross-company joins even for the staging owner.
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
begin
  begin
    update public.outreach_communications set outreach_lead_id=(select id from public.outreach_leads where tenant_id<>a)
      where tenant_id=a;
    raise exception 'Cross-tenant communication accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.research_candidates set task_id=(select id from public.research_tasks where tenant_id<>a)
      where tenant_id=a;
    raise exception 'Cross-tenant research accepted';
  exception when foreign_key_violation then null;
  end;
end $$;

set local role authenticated;
do $$
declare
  i int;
  label text;
  expected uuid;
  visible int;
  matching int;
  checked int;
begin
  for i in 1..2 loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub','10000000-0000-4000-8000-00000000000'||i)::text,true);
    expected := ('20000000-0000-4000-8000-00000000000'||i)::uuid;
    checked := 0;
    for label in select relname from pg_class where relnamespace='public'::regnamespace and relkind='r'
      and relname not in ('tenants','tenant_members','research_workers') and has_table_privilege(oid,'SELECT') loop
      execute format('select count(*), count(*) filter(where tenant_id=$1) from public.%I',label)
        into visible, matching using expected;
      if visible<>1 or matching<>1 then raise exception 'Read boundary failed for %',label; end if;
      checked := checked+1;
    end loop;
    if checked<>15 then raise exception 'Expected 15 readable business tables, saw %',checked; end if;
    delete from public.project_notes where tenant_id<>expected;
    if found then raise exception 'Cross-company delete'; end if;
    update public.project_notes set note='Edited',updated_by=auth.uid() where tenant_id=expected;
    if not found then raise exception 'Own write blocked'; end if;
    begin
      update public.project_notes set updated_by='10000000-0000-4000-8000-000000000003';
      raise exception 'Actor forgery accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000003"}';
do $$
declare changed int;
begin
  if (select count(*) from public.project_notes)<>2 then raise exception 'Dual access failed'; end if;
  update public.project_notes set note='Allowed',updated_by=auth.uid();
  get diagnostics changed=row_count;
  if changed<>1 or not exists(select from public.project_notes where note='Allowed'
    and tenant_id='20000000-0000-4000-8000-000000000001') then raise exception 'Viewer write'; end if;
  begin
    update public.project_notes set tenant_id='20000000-0000-4000-8000-000000000002';
    raise exception 'Tenant reassignment accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.outreach_mailbox_state;
    raise exception 'Browser access to mailbox secrets';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.outreach_oauth_states;
    raise exception 'Browser access to OAuth state';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
\ir research-actions-test.sql
delete from public.tenant_members where user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
do $$
begin
  if exists(select from public.project_notes) then raise exception 'Stale membership'; end if;
  perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","user_metadata":{"role":"admin"}}',true);
  if exists(select from public.ccs_projects) then raise exception 'Untrusted metadata accepted'; end if;
end $$;
reset role;
\ir research-isolation.sql
\ir integration-isolation.sql
rollback;
