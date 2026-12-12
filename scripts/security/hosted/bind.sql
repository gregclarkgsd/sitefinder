-- Operator only; re-enable only the same two synthetic principals for a short test window.
do $$
begin
  if exists(select from auth.sessions) or (select count(*) from auth.users)<>5
    or (select count(*) from public.tenants where slug in ('alder-test','birch-test'))<>2
    or (select count(*) from auth.users where email_confirmed_at is not null and not is_anonymous
        and email ~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$')<>5
    then raise exception 'Review staging identity state'; end if;
  insert into public.research_workers(user_id,tenant_id,expires_at)
    select u.id,t.id,now()+interval '30 minutes'
    from auth.users u join public.tenants t on
      (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test'))
    on conflict(user_id) do update set expires_at=excluded.expires_at
      where research_workers.tenant_id=excluded.tenant_id;
  if (select count(*) from public.research_workers where expires_at>now())<>2
    then raise exception 'Expected two bound workers'; end if;
end $$;
