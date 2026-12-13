-- Only the same two synthetic principals, always with new claim bindings.
do $$
begin
  lock table public.research_workers in share row exclusive mode;
  if exists(select from auth.sessions) or (select count(*) from auth.users)<>5
    or (select count(*) from public.tenants)<>2
    or (select count(*) from public.tenants where (id,slug) in
      (('20000000-0000-4000-8000-000000000001','alder-test'),
       ('20000000-0000-4000-8000-000000000002','birch-test')))<>2
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status not in ('completed','failed','cancelled'))
    or (select count(*) from auth.users where email_confirmed_at is not null and not is_anonymous
        and email ~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$')<>5
    then raise exception 'Review staging identity state'; end if;
  insert into public.research_workers(user_id,tenant_id,expires_at)
    select u.id,t.id,now()+interval '30 minutes'
    from auth.users u join public.tenants t on
      (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test'))
    on conflict(user_id) do update set expires_at=excluded.expires_at,binding_id=excluded.binding_id
      where research_workers.tenant_id=excluded.tenant_id and research_workers.expires_at<=statement_timestamp();
  if (select count(*) from public.research_workers where expires_at>now())<>2 or
    exists(select from public.research_workers w join public.research_runs j on j.worker_binding=w.binding_id)
    then raise exception 'Expected two bound workers'; end if;
end $$;
