-- Called in a single transaction from rehearse.sh.
set local statement_timeout='10s';
set local lock_timeout='5s';
do $$
begin
  if current_database()<>'sf_ci' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Offline only'; end if;
end $$;
set local role authenticated;
\if :handoff
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
select pg_advisory_xact_lock_shared(82307);
select sitefinder_authz.claim_handoff('20000000-0000-4000-8000-000000000001',
  ('50000000-0000-4000-8000-00000000000'||(1+(:contender % 2)))::uuid,'gmail');
\else
set local "request.jwt.claims"='{"sub":"30000000-0000-4000-8000-000000000001"}';
do $$
declare
  jobs uuid[];
  job uuid;
  won uuid;
begin
  select array_agg(id order by id) into jobs from public.research_runs where status='queued';
  if coalesce(cardinality(jobs),0)<>12 then raise exception 'Contender missed starting line'; end if;
  -- Hold all clients behind the harness session until each has read the queue.
  perform pg_advisory_xact_lock_shared(82307);
  foreach job in array jobs loop
    update public.research_runs set status='running',updated_by=null
      where tenant_id='20000000-0000-4000-8000-000000000001' and id=job and status='queued'
      returning id into won;
    if found then
      insert into sitefinder_authz.claim_receipts values(won,pg_backend_pid());
    end if;
  end loop;
end $$;
\endif
