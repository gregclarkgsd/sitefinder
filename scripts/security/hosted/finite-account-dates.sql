-- Existing, idle Alder/Birch staging only. Run atomically, never on production.
do $$ begin
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.tenants where slug in ('alder-test','birch-test'))<>2
    or (select count(*) from public.tenant_members)<>4
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status in ('running','queued'))
    or not exists(select from pg_proc where oid='sitefinder_authz.active_account(uuid)'::regprocedure
      and not prosecdef and provolatile='s' and prosrc=$previous$
  select exists(select from auth.users u where u.id=actor and u.deleted_at is null
    and u.is_anonymous is false and u.email_confirmed_at<=statement_timestamp()
    and (u.banned_until is null or u.banned_until<=statement_timestamp()))
$previous$)
    then raise exception 'Expected idle synthetic staging with reviewed account rule'; end if;
end $$;

create or replace function sitefinder_authz.active_account(actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from auth.users u where u.id=actor and u.deleted_at is null
    and u.is_anonymous is false and isfinite(u.email_confirmed_at) and u.email_confirmed_at<=statement_timestamp()
    and (u.banned_until is null or (isfinite(u.banned_until) and u.banned_until<=statement_timestamp())))
$$;

do $$ begin
  if not exists(select from pg_proc where oid='sitefinder_authz.active_account(uuid)'::regprocedure
    and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='dacc9c9c6ed3fc0332a6a392e16c35d72ea85ef50c529b7edc312bc78a4051ea'
    and not prosecdef and provolatile='s')
    or exists(select from pg_roles where rolname in ('anon','authenticated','service_role')
      and has_function_privilege(oid,'sitefinder_authz.active_account(uuid)','execute'))
    or exists(select from auth.users where not sitefinder_authz.active_account(id))
    then raise exception 'Unexpected fixture access after account update'; end if;
end $$;
