-- Private socket rehearsal only. All accounts, claims and evidence roll back.
do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Private socket only'; end if;
end $$;
savepoint evidence_test;
insert into auth.sessions select id,id,now()+interval '10 minutes' from auth.users;
select set_config('fixture.worker',user_id::text,true) from public.research_workers
  where tenant_id='20000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ declare
  t uuid := '20000000-0000-4000-8000-000000000001';
  admin uuid := '10000000-0000-4000-8000-000000000001';
  bot uuid := current_setting('fixture.worker')::uuid;
  r uuid := gen_random_uuid();
  expiry bigint := floor(extract(epoch from now()))+300;
  p jsonb := jsonb_build_object('run_id',r,'sequence',1,'event_type','run','message','Receipt test');
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin,'exp',expiry,'session_id',admin)::text,true);
  if public.workspace_research_action(t,'queue',r,
      '{"name":"Receipt test","companies":[{"companyId":"same","companyName":"Alder","domain":"alder.test"}],
        "sources":{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}}') is null
    then raise exception 'Queue refused'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',bot,'exp',expiry,'session_id',bot)::text,true);
  update public.research_runs set status='running',updated_by=null where id=r;
  begin
    perform public.workspace_research_evidence(t,'event',p||'{"message":""}');
    raise exception 'Invalid evidence accepted';
  exception when check_violation then null;
  end;
  if exists(select from sitefinder_authz.evidence_receipts) or
     public.workspace_research_evidence(t,'event',p||'{"review_status":"approved"}') is not false
    then raise exception 'Invalid submission left a receipt'; end if;
  if public.workspace_research_evidence(t,'event',p) is not true then raise exception 'Event not saved'; end if;
  if public.workspace_research_evidence(t,'event',p) is not true or
    (select count(*) from sitefinder_authz.evidence_receipts)<>1 then raise exception 'Retry failed'; end if;
  perform set_config('fixture.event',p::text,true);
end $$;
reset role;
update public.research_workers set binding_id=gen_random_uuid();
set local role authenticated;
do $$ begin
  if exists(select from sitefinder_authz.evidence_receipts) or
     public.workspace_research_evidence('20000000-0000-4000-8000-000000000001','event',
       current_setting('fixture.event')::jsonb) is not false then raise exception 'Receipt inherited'; end if;
end $$;
reset role;
rollback to evidence_test;
release savepoint evidence_test;
