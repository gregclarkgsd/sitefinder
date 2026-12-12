do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Private socket only'; end if;
end $$;
savepoint session_checks;
-- Model an authenticated new signup before any workspace invitation.
insert into auth.users(id,email,email_confirmed_at)
  values ('10000000-0000-4000-8000-000000000004','unassigned@example.test',now());
insert into auth.sessions select id,id,now()+interval '10 minutes' from auth.users;
set local role authenticated;
do $$ declare actor text; invalid jsonb;
begin
  actor:='10000000-0000-4000-8000-000000000004';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'exp',floor(extract(epoch from now()))+300,'session_id',actor)::text,true);
  if not sitefinder_authz.session_current() or exists(select from public.tenant_members)
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    or exists(select from public.project_notes) or exists(select from public.research_workers)
    or exists(select from public.research_runs) or exists(select from public.workspace_refresh)
    then raise exception 'Unassigned account was not isolated'; end if;
  for i in 1..2 loop
    begin
      insert into public.tenant_members(tenant_id,user_id,role)
        values (('20000000-0000-4000-8000-00000000000'||i)::uuid,actor::uuid,'admin');
      raise exception 'Unassigned account could join a contractor';
    exception when insufficient_privilege then null;
    end;
    actor:='10000000-0000-4000-8000-00000000000'||i;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'exp',floor(extract(epoch from now()))+300,'session_id',actor)::text,true);
    if (select count(*) from public.project_notes)<>1 then raise exception 'Active session denied'; end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'exp',floor(extract(epoch from now()))+300,'session_id','10000000-0000-4000-8000-000000000003')::text,true);
    if exists(select from public.tenants) then raise exception 'Wrong session owner'; end if;
    foreach invalid in array array[
      '{}'::jsonb, '{"exp":null}'::jsonb, '{"exp":"9999999999"}'::jsonb, '{"exp":true}'::jsonb,
      '{"exp":9999999999999999999999}'::jsonb,
      jsonb_build_object('exp',floor(extract(epoch from statement_timestamp()))),
      jsonb_build_object('exp',floor(extract(epoch from statement_timestamp()))-1)
    ] loop
      perform set_config('request.jwt.claims',
        (jsonb_build_object('sub',actor,'session_id',actor)||invalid)::text,true);
      if sitefinder_authz.session_current() is not false or exists(select from public.project_notes)
        or exists(select from public.tenant_members) or exists(select from public.ccs_projects)
        then raise exception 'Invalid or expired bearer accepted'; end if;
    end loop;
  end loop;
end $$;
reset role;
update auth.sessions set not_after=now()-interval '1 second';
set local role authenticated;
do $$ declare actor text;
begin
  for i in 1..2 loop
    actor:='10000000-0000-4000-8000-00000000000'||i;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'exp',floor(extract(epoch from now()))+300,'session_id',actor)::text,true);
    if exists(select from public.tenant_members) or exists(select from public.ccs_projects)
      then raise exception 'Expired session visible'; end if;
  end loop;
end $$;
rollback to session_checks;
release savepoint session_checks;
