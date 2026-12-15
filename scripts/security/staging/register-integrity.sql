-- Included by import-recovery.sql in its blank, socket-only transaction.
-- Exercise real importer logins, then write as an authenticated user.
savepoint personal_review;
\ir identity.sql
\ir ../../tenancy/register-reviews.sql
insert into auth.users(id,email,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001','one@example.test',now()),
  ('10000000-0000-4000-8000-000000000002','two@example.test',now()),
  ('10000000-0000-4000-8000-000000000003','both@example.test',now());
insert into public.tenant_members(tenant_id,user_id,role) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','admin'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','admin'),
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','member'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','viewer');

set local role authenticated;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000003"}';
insert into public.workspace_register_reviews(tenant_id,captured_at) values
  ('20000000-0000-4000-8000-000000000001',now()-interval '1 day');
reset role;
set session authorization sf_alder_import;
select sitefinder_authz.import_ccs('20000000-0000-4000-8000-000000000001',gen_random_uuid(),
  now()-interval '1 hour','[{"Id":"1","Name":"Updated","LaId":"sample"},
    {"Id":"43","Name":"South","LaId":"sample"}]');
reset session authorization;

savepoint broken;
update public.ccs_projects set is_active=false where project_id='site43';
set local role authenticated;
do $$ begin
  begin
    insert into public.workspace_register_reviews(tenant_id,captured_at) values
      ('20000000-0000-4000-8000-000000000001',now()-interval '1 hour');
    raise exception 'Incomplete register was acknowledged';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.workspace_register_reviews)<>1 or
      not exists(select from public.workspace_register_reviews where captured_at=now()-interval '1 day')
    then raise exception 'Prior personal review changed'; end if;
end $$;
reset role;
rollback to broken;
\echo 'PASS missing active project prevented review and preserved earlier receipt'
update public.ccs_projects set project_id='site55' where project_id='site43';
set local role authenticated;
do $$ begin
  begin
    insert into public.workspace_register_reviews(tenant_id,captured_at) values
      ('20000000-0000-4000-8000-000000000001',now()-interval '1 hour');
    raise exception 'Different active set acknowledged';
  exception when insufficient_privilege then
    if sqlerrm<>'Review unavailable' then raise; end if;
  end;
end $$;
reset role;
rollback to broken;
\echo 'PASS same-sized replacement prevented personal review'
set local role authenticated;
do $$ begin
  if has_column_privilege(current_user,'public.workspace_imports','active_digest','select')
    or has_function_privilege(current_user,'sitefinder_authz.check_register_review()','execute')
    then raise exception 'Private review check exposed'; end if;
  begin
    insert into public.workspace_register_reviews(tenant_id,captured_at) values
      ('20000000-0000-4000-8000-000000000002',now()-interval '1 day');
    raise exception 'Viewer saved review';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.workspace_register_reviews(tenant_id,captured_at) values
      ('20000000-0000-4000-8000-000000000001',now()-interval '2 days');
    raise exception 'Superseded capture accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.workspace_register_reviews(tenant_id,captured_at) values
  ('20000000-0000-4000-8000-000000000001',now()-interval '1 hour');
do $$ begin
  if (select count(*) from public.workspace_register_reviews)<>2
    then raise exception 'Member could not recover both receipts'; end if;
end $$;
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000001"}';
do $$ begin
  if exists(select from public.workspace_register_reviews)
    then raise exception 'Administrator read member review'; end if;
  begin
    insert into public.workspace_register_reviews(tenant_id,captured_at) values
      ('20000000-0000-4000-8000-000000000002',now()-interval '1 day');
    raise exception 'Unrelated administrator saved review';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.workspace_register_reviews(tenant_id,captured_at) values
  ('20000000-0000-4000-8000-000000000001',now()-interval '1 hour');
set local "request.jwt.claims"='{"sub":"10000000-0000-4000-8000-000000000002"}';
insert into public.workspace_register_reviews(tenant_id,captured_at) values
  ('20000000-0000-4000-8000-000000000002',now()-interval '1 day');
reset role;
delete from public.tenant_members where tenant_id='20000000-0000-4000-8000-000000000001'
  and user_id='10000000-0000-4000-8000-000000000003';
do $$ begin
  if (select count(*) from public.workspace_register_reviews)<>2
    or exists(select from public.workspace_register_reviews where user_id='10000000-0000-4000-8000-000000000003')
    then raise exception 'Personal receipt retention failure'; end if;
end $$;
\echo 'PASS earlier and viewer saves denied, two administrators and one member restored, private checks and membership removal verified'
rollback to personal_review;
