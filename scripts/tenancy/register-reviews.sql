-- Optional, offline only, after the full tenant overlay and import-ccs.sql.
-- Personal review receipts are immutable. A slow laptop can never overwrite
-- newer progress. Deleting a membership discards that member's receipts.
do $$
begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci')
    or inet_server_addr() is not null or current_setting('listen_addresses') <> ''
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from public.tenant_members)
    then raise exception 'Use blank offline workspace staging'; end if;
end $$;

create table public.workspace_register_reviews (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  captured_at timestamptz not null,
  primary key(tenant_id,user_id,captured_at),
  foreign key(tenant_id,user_id) references public.tenant_members(tenant_id,user_id) on delete cascade,
  foreign key(tenant_id,captured_at) references public.workspace_imports(tenant_id,captured_at)
);
create index workspace_review_source on public.workspace_register_reviews(tenant_id,captured_at);
alter table public.workspace_register_reviews enable row level security;
revoke all on public.workspace_register_reviews from public,anon,authenticated,service_role;
grant select, insert(tenant_id,captured_at) on public.workspace_register_reviews to authenticated;
create policy my_reviews on public.workspace_register_reviews for select to authenticated
  using(user_id=(select auth.uid()) and sitefinder_authz.is_tenant_member(tenant_id,'member'));
create policy review_latest on public.workspace_register_reviews for insert to authenticated
  with check (
    user_id=(select auth.uid()) and sitefinder_authz.is_tenant_member(tenant_id,'member')
    and captured_at=(
      select i.captured_at from public.workspace_imports i
      where i.tenant_id=workspace_register_reviews.tenant_id
      order by i.captured_at desc limit 1
    )
  );
