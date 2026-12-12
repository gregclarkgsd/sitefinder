-- Nested in integration-isolation.sql. Simulate both principals independently.
savepoint connection;
do $$ begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  proof bytea := sha256(convert_to('browser-a','UTF8'));
begin
  if has_function_privilege('sitefinder_authz.consume_connection(text,text,text)','EXECUTE')
    or sitefinder_authz.request_connection(a,'beta@example.test',proof) is not null
    or sitefinder_authz.request_connection(b,'beta@example.test',proof) is not null
    then raise exception 'Unexpected callback access'; end if;
  perform set_config('test.old',sitefinder_authz.request_connection(a,'alpha@example.test',proof),true);
  perform set_config('test.current',sitefinder_authz.request_connection(a,'alpha@example.test',proof),true);
end $$;
reset role;
savepoint pending;
set local role sf_callback_test;
do $$
declare n text := current_setting('test.current');
begin
  if has_table_privilege('public.outreach_oauth_states','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('public.outreach_mailbox_state','SELECT,INSERT,UPDATE,DELETE')
    or sitefinder_authz.consume_connection(current_setting('test.old'),'browser-a','alpha@example.test') is not null
    or sitefinder_authz.consume_connection(n,'browser-b','alpha@example.test') is not null
    then raise exception 'Stale or wrong-browser callback'; end if;
  if sitefinder_authz.consume_connection(n,'browser-a','Alpha@example.test') is distinct from
    '{"workspace":"20000000-0000-4000-8000-000000000001","returnTo":"/settings/mailboxes","previewOnly":true}'::jsonb
    then raise exception 'Callback routing failed'; end if;
  if sitefinder_authz.consume_connection(n,'browser-a','alpha@example.test') is not null
    then raise exception 'Replayed callback'; end if;
end $$;
rollback to pending;
set local role sf_callback_test;
do $$ begin
  if sitefinder_authz.consume_connection(current_setting('test.current'),'browser-a','beta@example.test') is not null
    then raise exception 'Wrong mailbox'; end if;
  if sitefinder_authz.consume_connection(current_setting('test.current'),'browser-a','alpha@example.test') is not null
    then raise exception 'Failed verification left usable state'; end if;
end $$;
rollback to pending;
update public.outreach_oauth_states set created_at=now()-interval '6 minutes',expires_at=now()-interval '1 minute';
set local role sf_callback_test;
do $$ begin
  if sitefinder_authz.consume_connection(current_setting('test.current'),'browser-a','alpha@example.test') is not null
    then raise exception 'Expired state accepted'; end if;
end $$;
rollback to pending;
update auth.users set banned_until=now()+interval '1 hour' where id='10000000-0000-4000-8000-000000000001';
set local role sf_callback_test;
do $$ begin
  if sitefinder_authz.consume_connection(current_setting('test.current'),'browser-a','alpha@example.test') is not null
    then raise exception 'Banned admin accepted'; end if;
end $$;
rollback to pending;
update sitefinder_authz.provider_accounts set enabled=false where provider='gmail';
update sitefinder_authz.provider_accounts set enabled=true where provider='gmail';
set local role sf_callback_test;
do $$ begin
  if sitefinder_authz.consume_connection(current_setting('test.current'),'browser-a','alpha@example.test') is not null
    then raise exception 'Replaced binding accepted'; end if;
end $$;
rollback to pending;
rollback to connection;
release savepoint connection;
