-- Site Finder Staging only. Close the test window after all clients sign out.
do $$
begin
  if exists(select from auth.sessions) or (select count(*) from auth.users)<>5
    or (select count(*) from public.research_workers)<>2
    or exists(select from public.research_runs where status not in ('completed','failed','cancelled'))
    or (select count(*) from public.research_workers w
      join auth.users u on w.user_id=u.id join public.tenants t on w.tenant_id=t.id
      where u.email ~ '^sf-(botone|bottwo)-[a-f0-9]+@example\.test$'
        and (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test')))<>2
    then raise exception 'Review staging workers and sessions'; end if;
  update public.research_workers w set expires_at=now()
    from auth.users u, public.tenants t
    where w.user_id=u.id and w.tenant_id=t.id and w.expires_at>now()
      and u.email ~ '^sf-(botone|bottwo)-[a-f0-9]+@example\.test$'
      and (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test'));
end $$;
