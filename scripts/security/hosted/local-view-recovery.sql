-- One transaction in the disposable --private-views runner, never a migration.
-- recent_source is the last independently retained snapshot digest. The data
-- passed through stdin is the only copy from which rows can be recovered.
lock table public.tenant_members, public.workspace_personal_views in share row exclusive mode nowait;
lock table auth.users, auth.sessions in share mode nowait;

do $$ begin
  if current_database()<>'postgres' or inet_server_addr() is not null
     or not exists(select from pg_roles where rolname='sf_rest')
     or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
     or (select count(*) from public.tenants)<>2
     or (select count(*) from public.tenants where (id,slug) in
       (('20000000-0000-4000-8000-000000000001','alder-test'),
        ('20000000-0000-4000-8000-000000000002','birch-test')))<>2
     or (select count(*) from auth.users)<>5 or exists(select from auth.sessions)
     or exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
     or (select count(*) from public.tenant_members)<>4
     or (select count(*) from public.workspace_personal_views)<>3
     or not exists(select from pg_class where oid='public.workspace_personal_views'::regclass
        and relrowsecurity and relforcerowsecurity)
     then raise exception 'Expected idle local view fixture'; end if;
end $$;

create temporary table source_receipt (recent_source text not null) on commit drop;
insert into source_receipt values ('{receipt}');
create temporary table incoming on commit drop as
select * from jsonb_to_recordset(convert_from(decode('{payload}','base64'),'UTF8')::jsonb)
  as r(tenant_id uuid,user_id uuid,workspace_role text,joined timestamptz,revision uuid,entries jsonb);
alter table incoming add primary key(tenant_id,user_id,workspace_role);

create function pg_temp.recover_views() returns text
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  inserted integer;
begin
  if (select count(*) from incoming)<>3 or
    (select encode(sha256(convert_to(jsonb_agg(to_jsonb(i) order by tenant_id,user_id,workspace_role)::text,
        'UTF8')),'hex') from incoming i) is distinct from (select recent_source from source_receipt)
    then return 'bad copy'; end if;
  if exists(select from incoming i left join public.tenant_members m using(tenant_id,user_id)
      where m.role is distinct from i.workspace_role or not sitefinder_authz.active_account(i.user_id))
    then return 'access changed'; end if;
  if exists(select from incoming i join public.tenant_members m using(tenant_id,user_id)
      where not isfinite(m.created_at) or m.created_at is distinct from i.joined)
    then return 'membership replaced'; end if;
  -- A reset list is an intentional decision. Do not replace it or merge a
  -- partial batch with a newer edit, even if only the revision has changed.
  if exists(select from incoming i join public.workspace_personal_views v using(tenant_id,user_id,workspace_role)
      where v.revision<>i.revision or v.entries<>i.entries)
    then return 'newer decision'; end if;

  insert into public.workspace_personal_views(tenant_id,user_id,workspace_role,entries)
    select i.tenant_id,i.user_id,i.workspace_role,i.entries from incoming i
    where not exists(select from public.workspace_personal_views v
      where (v.tenant_id,v.user_id,v.workspace_role)=(i.tenant_id,i.user_id,i.workspace_role));
  get diagnostics inserted=row_count;
  if exists(select from incoming i left join public.workspace_personal_views v using(tenant_id,user_id,workspace_role)
      where v.entries is distinct from i.entries)
    then raise exception 'Incomplete restore'; end if;
  return 'recovered '||inserted;
end $$;

-- Assert each result before commit. A refusal must leave every surviving
-- row unchanged, even when some other rows would be eligible for restore.
create function pg_temp.expect_recovery(expected text) returns text
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  before_rows jsonb;
  outcome text;
begin
  select jsonb_agg(to_jsonb(v) order by tenant_id,user_id,workspace_role)
    into before_rows from public.workspace_personal_views v;
  outcome:=pg_temp.recover_views();
  if outcome is distinct from expected then raise exception 'Recovery result mismatch'; end if;
  if exists(select from jsonb_array_elements(before_rows) e
      where not exists(select from public.workspace_personal_views v where to_jsonb(v)=e.value))
    then raise exception 'Surviving view changed'; end if;
  if expected not in ('recovered 3','recovered 1') and
     (select count(*) from public.workspace_personal_views)<>coalesce(jsonb_array_length(before_rows),0)
    then raise exception 'Unexpected partial recovery'; end if;
  return outcome;
end $$;

-- A separate read confirmed this receipt before simulating loss. Prove
-- nothing changed in the interval and preserve already present revisions.
select pg_temp.expect_recovery('recovered 0');
savepoint intact;
update incoming set entries='[]' where workspace_role='member';
select pg_temp.expect_recovery('bad copy');
rollback to intact;
delete from incoming where workspace_role='member';
select pg_temp.expect_recovery('bad copy');
rollback to intact;
update auth.users set banned_until=statement_timestamp()+interval '1 day'
  where id=(select user_id from incoming where workspace_role='member');
delete from public.workspace_personal_views where workspace_role='member';
select pg_temp.expect_recovery('access changed');
rollback to intact;
update public.tenant_members set role='viewer' where role='member';
select pg_temp.expect_recovery('access changed');
rollback to intact;
delete from public.tenant_members where role='member';
select pg_temp.expect_recovery('access changed');
-- Rejoining with identical IDs and role must not reinstate the old view.
insert into public.tenant_members(tenant_id,user_id,role)
  select tenant_id,user_id,workspace_role from incoming where workspace_role='member';
select pg_temp.expect_recovery('membership replaced');
rollback to intact;
update public.workspace_personal_views set entries='[]' where workspace_role='member';
delete from public.workspace_personal_views where workspace_role='admin';
select pg_temp.expect_recovery('newer decision');
rollback to intact;

-- Only this member lost their list. Both administrators keep their exact
-- revisions and the recovered member must refresh before their next edit.
delete from public.workspace_personal_views where workspace_role='member';
select pg_temp.expect_recovery('recovered 1');
do $$ begin
  if (select count(*) from public.workspace_personal_views v join incoming i using(revision))<>2
    then raise exception 'Unexpected partial revision'; end if;
end $$;
rollback to intact;

-- Commit only the successful recovery. Old tab revisions must be stale.
delete from public.workspace_personal_views;
select pg_temp.expect_recovery('recovered 3');
do $$ begin
  if (select count(*) from public.workspace_personal_views)<>3 or
    exists(select from public.workspace_personal_views v join incoming i using(revision))
    then raise exception 'Unexpected recovery revision or replay'; end if;
end $$;
select pg_temp.expect_recovery('newer decision');
