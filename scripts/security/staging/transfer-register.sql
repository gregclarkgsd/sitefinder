-- Only synthetic projected rows, under each restored user's actual SQL
-- permissions. No Auth records, workspace keys or address maps exported.
select actor as first_actor from pg_temp.expected_pairs order by actor limit 1 \gset
select actor as second_actor from pg_temp.expected_pairs order by actor desc limit 1 \gset
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'first_actor')::text,true) \gset
\ir transfer-view.sql
select set_config('request.jwt.claims',jsonb_build_object('sub',:'second_actor')::text,true) \gset
\ir transfer-view.sql
reset role;
\if :{?feed_replay}
\elif :{?split_optout}
\else
  -- Only after checking the exact masked restore. Simulate an ID-only
  -- assignment and read it as the assignee and a separate viewer per team.
  savepoint assignment_check;
  do $$ begin
    if current_database()<>'sf_restore' or inet_server_addr() is not null
      or current_setting('listen_addresses')<>'' or (select count(*) from public.tenant_members)<>2
      or (select count(*) from public.lead_tracking l join pg_temp.expected_pairs p
        on p.actor=l.assigned_to and p.project=l.project_id where l.assigned_email is not null)<>2
      then raise exception 'Expected two isolated masked assignments'; end if;
  end $$;
  update public.lead_tracking set assigned_email=null;
  select gen_random_uuid() as first_viewer,gen_random_uuid() as second_viewer \gset
  insert into auth.users(id,email_confirmed_at) values (:'first_viewer',now()),(:'second_viewer',now());
  insert into public.tenant_members(tenant_id,user_id,role)
    select tenant_id,case when assigned_to=:'first_actor' then :'first_viewer'::uuid else :'second_viewer'::uuid end,
      'viewer' from public.lead_tracking;
  set local role authenticated;
  select set_config('request.jwt.claims',jsonb_build_object('sub',:'first_actor')::text,true) \gset
  \ir transfer-view.sql
  select set_config('request.jwt.claims',jsonb_build_object('sub',:'second_actor')::text,true) \gset
  \ir transfer-view.sql
  select set_config('request.jwt.claims',jsonb_build_object('sub',:'first_viewer')::text,true) \gset
  \ir transfer-view.sql
  select set_config('request.jwt.claims',jsonb_build_object('sub',:'second_viewer')::text,true) \gset
  \ir transfer-view.sql
  reset role;
  rollback to assignment_check;
  do $$ begin
    if (select count(*) from public.tenant_members)<>2 or (select count(*) from auth.users)<>2
      or (select count(*) from public.lead_tracking where assigned_email is not null)<>2
      then raise exception 'Assignment rehearsal did not roll back'; end if;
  end $$;
\endif
