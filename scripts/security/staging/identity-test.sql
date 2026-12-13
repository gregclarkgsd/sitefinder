-- Within research-isolation.sql only. The same subject and memberships
-- survive throughout, so these checks exercise account state, not rotation.
savepoint account_changes;
do $$ begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
update auth.users set banned_until=now()+interval '1 hour' where id='10000000-0000-4000-8000-000000000001';
update auth.users set email_confirmed_at=null where id='10000000-0000-4000-8000-000000000002';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
begin
  if has_function_privilege('sitefinder_authz.active_account(uuid)','EXECUTE') or
    exists(select from public.tenants) or exists(select from public.ccs_projects) or
    exists(select from public.tenant_members) or public.workspace_research_action(
      '20000000-0000-4000-8000-000000000001','queue','11111111-1111-4111-8111-111111111112',
      '{"name":"Blocked","companies":[{"companyId":"same","companyName":"Alpha","domain":"alpha.test"}],
        "sources":{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}}') is not null
    then raise exception 'Banned member retained privileges'; end if;
  perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002"}',true);
  if exists(select from public.tenants) then raise exception 'Unconfirmed member retained privileges'; end if;
  perform set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000001"}',true);
  if not exists(select from public.research_workers) or exists(select from public.research_runs)
    then raise exception 'Binding did not respect requester ban'; end if;
end $$;
rollback to account_changes;
update auth.users set is_anonymous=true where id='10000000-0000-4000-8000-000000000001';
update auth.users set deleted_at=now() where id='30000000-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$ begin
  if exists(select from public.tenants) then raise exception 'Anonymous membership accepted'; end if;
  perform set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000001"}',true);
  if exists(select from public.research_workers) or exists(select from public.research_runs)
    then raise exception 'Deleted worker retained binding'; end if;
end $$;
rollback to account_changes;
update auth.users set email_confirmed_at='-infinity' where id='10000000-0000-4000-8000-000000000001';
update auth.users set banned_until='-infinity' where id='10000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ declare actor uuid;
begin
  foreach actor in array array['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002']::uuid[]
  loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
    if exists(select from public.tenants) or exists(select from public.ccs_projects)
      then raise exception 'Non-finite account date accepted'; end if;
  end loop;
end $$;
rollback to account_changes;
release savepoint account_changes;
