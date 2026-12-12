-- Separate synthetic staging only, after file-gate.sql. No active sessions.
do $$ begin
  if (select count(*) from public.tenants)<>2 or
     (select count(*) from public.tenants where (id,slug) in
        (('20000000-0000-4000-8000-000000000001','alder-test'),
         ('20000000-0000-4000-8000-000000000002','birch-test')))<>2 or
     (select count(*) from public.tenant_members)<>4 or
     (select count(*) from auth.users)<>5 or
     exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$') or
     exists(select from auth.sessions) or
     exists(select from public.research_workers where expires_at>statement_timestamp()) or
     exists(select from public.research_runs where status in ('running','queued')) or
     exists(select from pg_policies where schemaname='storage') or
     to_regprocedure('sitefinder_authz.session_current()') is null
    then raise exception 'Expected idle synthetic staging after the file gate'; end if;
end $$;

-- Do not inherit gateway clock-skew tolerance. Check at each statement,
-- including after renewal, when the old bearer shares the new session ID.
create or replace function sitefinder_authz.session_current()
returns boolean language sql stable security definer set search_path='' as $$
  select case when jsonb_typeof(auth.jwt()->'exp')='number'
    and (auth.jwt()->>'exp') ~ '^[0-9]{1,12}$'
    then (auth.jwt()->>'exp')::bigint > extract(epoch from statement_timestamp())
      and exists(select from auth.sessions s where s.user_id=auth.uid()
        and s.id=(auth.jwt()->>'session_id')::uuid
        and (s.not_after is null or s.not_after>statement_timestamp()))
    else false end
$$;
revoke all on function sitefinder_authz.session_current() from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.session_current() to authenticated;
