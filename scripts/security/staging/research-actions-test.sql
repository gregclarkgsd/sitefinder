-- Roll back this scenario before testing the original isolation fixtures.
savepoint research_actions;
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
  if has_function_privilege('anon','public.workspace_research_action(uuid,text,uuid,jsonb)','EXECUTE')
    or has_function_privilege('service_role','public.workspace_research_action(uuid,text,uuid,jsonb)','EXECUTE')
    then raise exception 'Unexpected API function grants'; end if;
end $$;
insert into sitefinder_authz.research_targets select id,'same',name,slug||'.test' from public.tenants;
update public.research_candidates set email_status='public_email_found',crm_comparison='missing_from_both',confidence=0.8
  where tenant_id='20000000-0000-4000-8000-000000000001';
-- Force an error on the final row and prove nothing becomes claimable.
create function pg_temp.reject_event() returns trigger language plpgsql as $$
begin
  if new.sequence=0 and new.run_id='55555555-5555-4555-8555-555555555555' then
    raise exception 'Fixture failure' using errcode='23514';
  end if;
  return new;
end $$;
create trigger fixture_fail before insert on public.research_events for each row execute function pg_temp.reject_event();

set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000003"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  r uuid := '11111111-1111-4111-8111-111111111111';
  f uuid := '55555555-5555-4555-8555-555555555555';
  q jsonb := '{"name":"Test request","companies":[{"companyId":"same","companyName":"Alpha","domain":"alpha.test"}],
    "sources":{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}}';
  qb jsonb := replace(replace(q::text,'alpha.test','beta.test'),'Alpha','Beta')::jsonb;
  c uuid;
begin
  if public.workspace_research_action(b,'queue',r,qb) is not null
    or public.workspace_research_action(a,'queue',r,qb) is not null
    or public.workspace_research_action(a,'queue',r,q||'{"user_id":"other"}') is not null
    or public.workspace_research_action(a,'queue',r,jsonb_set(q,'{sources,apollo}','true')) is not null
    or public.workspace_research_action(a,'queue',r,jsonb_set(q,'{companies}',(q->'companies')||(q->'companies'))) is not null
    then raise exception 'Unauthorised queue accepted'; end if;
  begin
    perform public.workspace_research_action(a,'queue',f,q);
    raise exception 'Missing fixture error';
  exception when check_violation then null; end;
  if exists(select from public.research_runs where id=f) or exists(select from public.research_tasks where run_id=f)
    then raise exception 'Partial queue visible'; end if;
  if public.workspace_research_action(a,'queue',r,q)->>'status' is distinct from 'queued' then raise exception 'Queue rejected'; end if;
  if not exists(select from public.research_tasks where run_id=r and id='e9424203-7bcf-4718-9a25-8ddbf48c1816'
      and created_by=auth.uid() and tenant_id=a)
    or not exists(select from public.research_events where run_id=r and sequence=0 and created_by=auth.uid())
    then raise exception 'Incomplete queue or task ID drift'; end if;
  if public.workspace_research_action(b,'control',r,'{"status":"paused"}') is not null
    or public.workspace_research_action(a,'control',r,'{"status":"running"}') is not null
    then raise exception 'Foreign control or unclaimed run start'; end if;
  if public.workspace_research_action(a,'control',r,'{"status":"paused"}')->>'status' is distinct from 'paused'
    then raise exception 'Pause'; end if;
  if public.workspace_research_action(a,'control',r,'{"status":"running"}')->>'status' is distinct from 'queued'
    then raise exception 'Resume must return to queue'; end if;
  if public.workspace_research_action(a,'control',r,'{"status":"stopping"}')->>'status' is distinct from 'cancelled'
    then raise exception 'Stop must cancel unclaimed work'; end if;
  select id into strict c from public.research_candidates where tenant_id=a;
  if public.workspace_research_action(b,'review',c,'{"decision":"approved"}') is not null
    or public.workspace_research_action(a,'review',c,'{"decision":"approved","actor":"other"}') is not null
    then raise exception 'Invalid review'; end if;
  if public.workspace_research_action(a,'review',c,'{"decision":"approved"}')->>'decision' is distinct from 'approved'
    then raise exception 'Review rejected'; end if;
  if not exists(select from public.research_candidates where id=c and reviewed_by=auth.uid())
    then raise exception 'Review missing or wrong actor'; end if;
  if public.workspace_research_action(a,'review',c,'{"decision":"rejected"}') is not null then
    raise exception 'Terminal review overwritten'; end if;
  perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002"}',true);
  if public.workspace_research_action(a,'queue',r,q) is not null
    or public.workspace_research_action(b,'review',c,'{"decision":"investigate"}') is not null
    or public.workspace_research_action(b,'review',(select id from public.research_candidates),'{"decision":"approved"}') is not null
    then raise exception 'Unrelated user or ineligible candidate approved'; end if;
end $$;
reset role;
rollback to research_actions;
release savepoint research_actions;
