-- Operator only. A missing, mismatched or inactive account must abort.
\set ON_ERROR_STOP 1
begin;
set local lock_timeout = '3s';
select id as verified_user_id from auth.users
where id = :'user_id'::uuid and lower(email) = lower(:'user_email')
  and email_confirmed_at is not null and deleted_at is null
  and is_anonymous is false and (banned_until is null or banned_until <= now())
for share
\gset

select id as verified_tenant_id from public.tenants
where id = :'tenant_id'::uuid and slug = :'tenant_slug'
for share
\gset

-- An existing membership is an error, never an implicit role change.
insert into public.tenant_members (tenant_id, user_id, role)
values (:'verified_tenant_id', :'verified_user_id', :'member_role')
returning tenant_id, user_id, role;
commit;
