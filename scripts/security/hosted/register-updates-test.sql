-- Only used by rehearse.sh on the ephemeral private PostgreSQL cluster.
do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null
      or current_setting('listen_addresses')<>'' then raise exception 'Private socket only'; end if;
end $$;
savepoint change_readers;
insert into auth.sessions select id,id,now()+interval '10 minutes' from auth.users;
set local role authenticated;
do $$
declare actor text; visible integer; arrivals integer; updates integer; reviews integer;
begin
  for i in 1..3 loop
    actor:='10000000-0000-4000-8000-00000000000'||i;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',actor,
      'exp',floor(extract(epoch from now()))+300)::text,true);
    select count(*),count(r.user_id),count(*) filter(where p.first_seen_at>r.imported_at),
      count(*) filter(where p.first_seen_at<=r.imported_at and p.last_changed_at>r.imported_at)
      into visible,reviews,arrivals,updates
      from public.ccs_projects p left join (
        select tenant_id,user_id,imported_at from public.workspace_register_reviews
          join public.workspace_imports using(tenant_id,captured_at)
      ) r using(tenant_id);
    if (visible,reviews,arrivals,updates) is distinct from
      ((array[1,1,2])[i],(array[1,1,0])[i],(array[1,0,0])[i],(array[0,1,0])[i])
      or (select count(*) from public.workspace_imports)<>(array[2,3,5])[i]
      then raise exception 'Wrong review visibility for reader %',i; end if;
  end loop;
end $$;
reset role;
update auth.sessions set not_after=now()-interval '1 second';
set local role authenticated;
do $$ begin
  if exists(select from public.ccs_projects) or exists(select from public.workspace_imports)
    or exists(select from public.workspace_register_reviews)
    then raise exception 'Expired session retained register access'; end if;
end $$;
rollback to change_readers;
release savepoint change_readers;
