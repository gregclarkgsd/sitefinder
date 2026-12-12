-- Local test only. These subjects are not hosted Auth identities.
do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Private socket only'; end if;
  if exists(select from pg_class where relnamespace='public'::regnamespace and relkind='r' and
    (not relrowsecurity or has_table_privilege('anon',oid,'SELECT,UPDATE,INSERT,DELETE')
    or has_table_privilege('authenticated',oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')))
    then raise exception 'Unexpected staging privilege'; end if;
end $$;
set local role authenticated;
do $$ declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  observer uuid := '10000000-0000-4000-8000-000000000003';
begin
  for i in 1..2 loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub','10000000-0000-4000-8000-00000000000'||i)::text,true);
    if (select array_agg(tenant_id) from public.ccs_projects) is distinct from
        array[case i when 1 then a else b end] then raise exception 'Foreign project'; end if;
    update public.project_notes set note='Foreign',updated_by=auth.uid()
      where tenant_id=case i when 1 then b else a end;
    if found then raise exception 'Foreign update'; end if;
  end loop;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',observer)::text,true);
  if (select count(*) from public.project_notes)<>2 then raise exception 'Expected dual membership'; end if;
  update public.project_notes set note='Viewer',updated_by=observer;
  if found then raise exception 'Viewer update'; end if;
  perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001"}',true);
  delete from public.tenant_members where tenant_id=a and user_id=observer;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',observer)::text,true);
  if (select array_agg(tenant_id) from public.project_notes) is distinct from array[b]
    then raise exception 'Revocation failed'; end if;
end $$;
