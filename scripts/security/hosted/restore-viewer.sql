-- Staging test reset: only the original viewer, only after all sessions close.
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  observer uuid := '{viewer}';
begin
  if exists(select from auth.sessions) or (select count(*) from auth.users) not in (3,5)
    or exists(select from auth.users where email is null or email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$')
    or (select count(*) from public.tenants)<>2 or (select count(*) from public.tenant_members)<>3
    or not exists(select from public.tenants where id=a and slug='alder-test')
    or not exists(select from public.tenants where id=b and slug='birch-test')
    or not exists(select from auth.users where id=observer and email ~ '^sf-viewer-[a-f0-9]+@example\.test$')
    or not exists(select from public.tenant_members where tenant_id=b and user_id=observer and role='viewer')
    then raise exception 'Unexpected fixture state'; end if;
  insert into public.tenant_members(tenant_id,user_id,role) values(a,observer,'viewer');
end $$;
