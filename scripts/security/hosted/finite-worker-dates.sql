-- Existing, idle synthetic staging only. No new roles, grants or bindings.
do $$ begin
  lock table public.research_workers in access exclusive mode nowait;
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.tenant_members)<>4
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or exists(select from auth.sessions)
    or exists(select from public.research_runs where status not in ('completed','failed','cancelled'))
    or (select count(*) from public.research_workers)<>2
    or (select count(*) from public.research_workers w
      join auth.users u on u.id=w.user_id join public.tenants t on t.id=w.tenant_id
      where isfinite(w.expires_at) and w.expires_at<=statement_timestamp()
      and (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test')))<>2
    or not exists(select from pg_class where oid='public.research_workers'::regclass and relrowsecurity)
    then raise exception 'Expected two expired synthetic workers on idle staging'; end if;
  alter table public.research_workers add constraint worker_expiry_finite check(isfinite(expires_at));
end $$;
