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

-- Called only after the insert policy has checked the caller, team, role
-- and selected capture. Compare private receipt data without granting
-- members access to licence rows, batch identifiers or historical digests.
create function sitefinder_authz.check_register_review() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  batch uuid;
  expected bytea;
  minimum integer;
  actual bytea;
  active_count bigint;
begin
  if new.user_id is distinct from auth.uid() or
      sitefinder_authz.is_tenant_member(new.tenant_id,'member') is not true
    then raise exception 'Review unavailable' using errcode='42501'; end if;

  -- The importer takes this same licence row for update. Do not wait
  -- on a publishing batch or acknowledge a superseded capture.
  select i.batch_id,i.active_digest,i.accepted into batch,expected,minimum
    from sitefinder_authz.ccs_licences l join public.workspace_imports i
      on i.tenant_id=l.tenant_id and i.batch_id=l.last_batch and i.captured_at=l.refreshed_at
    where l.tenant_id=new.tenant_id and i.captured_at=new.captured_at
    for share of l nowait;
  if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
  select count(*),sha256(convert_to(new.tenant_id::text||':'||batch::text||':active:'||
      string_agg(project_id,',' order by project_id collate "C"),'UTF8'))
    into active_count,actual
    from public.ccs_projects where tenant_id=new.tenant_id and is_active;
  if active_count<minimum or actual is distinct from expected
    then raise exception 'Review unavailable' using errcode='42501'; end if;
  return new;
exception when lock_not_available then
  raise exception 'Review unavailable' using errcode='42501';
end $$;
revoke all on function sitefinder_authz.check_register_review() from public,anon,authenticated,service_role;
create trigger verify_register_review after insert on public.workspace_register_reviews
  for each row execute function sitefinder_authz.check_register_review();
