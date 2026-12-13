-- After restoring both teams, an empty control tenant must stay empty.
-- Use one simulated session throughout removal in both directions.
savepoint access_test;
do $$
declare
  observer uuid := gen_random_uuid();
  control uuid := gen_random_uuid();
  target uuid;
  sibling uuid;
  relation text;
  visible uuid[];
  expected uuid[];
begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or (select count(*) from public.tenants)<>2
    then raise exception 'Requires two fictional restored workspaces'; end if;
  insert into auth.users(id,email_confirmed_at) values(observer,now());
  insert into public.tenants(id,slug,name) values(control,'empty-control','Empty control');
  insert into public.tenant_members values(control,observer,'admin');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',observer)::text,true);
  for target in select id from public.tenants where id<>control loop
    select id into strict sibling from public.tenants where id not in (target,control);
    insert into public.tenant_members(tenant_id,user_id,role)
      values(target,observer,'viewer'),(sibling,observer,'viewer');
    for step in 0..2 loop
      if step>0 then
        delete from public.tenant_members where user_id=observer
          and tenant_id=case step when 1 then target else sibling end;
        if not found then raise exception 'Membership was not revoked'; end if;
      end if;
      expected := case step when 0 then array[least(target,sibling),greatest(target,sibling)]
        when 1 then array[sibling] else array[]::uuid[] end;
      set local role authenticated;
      if auth.uid() is distinct from observer or not sitefinder_authz.is_tenant_member(control,'admin')
        or (select count(*) from public.tenants)<>3-step
        then raise exception 'Unexpected control membership'; end if;
      foreach relation in array array['ccs_projects','project_notes','saved_projects','lead_tracking',
        'project_tasks','outreach_communications','outreach_suppressions'] loop
        execute format('select array(select tenant_id from public.%I order by tenant_id)',relation) into visible;
        if visible is distinct from expected then raise exception 'Restored visibility failed for % at %',relation,step; end if;
      end loop;
      update public.project_notes set note='viewer write', updated_by=observer;
      if found then raise exception 'Control admin could edit another team'; end if;
      reset role;
    end loop;
  end loop;
end $$;
rollback to access_test;
\echo Restored memberships revoked in both directions; empty control stayed empty
