-- Offline overlay. Never expose arbitrary Auth user lookups to API callers.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

create function sitefinder_authz.active_account(actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from auth.users u where u.id=actor and u.deleted_at is null
    and u.is_anonymous is false and isfinite(u.email_confirmed_at) and u.email_confirmed_at<=statement_timestamp()
    and (u.banned_until is null or (isfinite(u.banned_until) and u.banned_until<=statement_timestamp())))
$$;
revoke all on function sitefinder_authz.active_account(uuid) from public,anon,authenticated,service_role;

create function sitefinder_authz.active_caller()
returns boolean language sql stable security definer set search_path='' as $$
  select sitefinder_authz.active_account(auth.uid())
$$;
revoke all on function sitefinder_authz.active_caller() from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.active_caller() to authenticated;

-- Membership policies already call this function. Keep their role hierarchy
-- and deny stale sessions regardless of the role in the membership table.
create or replace function sitefinder_authz.is_tenant_member(t uuid, min_role text default 'viewer')
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.tenant_members m
    where m.tenant_id=t and m.user_id=auth.uid() and sitefinder_authz.active_account(m.user_id)
    and case m.role when 'admin' then 3 when 'member' then 2 when 'viewer' then 1 end
      >= case min_role when 'admin' then 3 when 'member' then 2 when 'viewer' then 1 end)
$$;
