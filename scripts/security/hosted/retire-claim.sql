-- Operator only. One explicitly inspected synthetic claim per transaction.
-- Supply the four sf_retire.* settings with SET LOCAL. No implicit retry.
do $$
declare
  team uuid := current_setting('sf_retire.tenant')::uuid;
  job uuid := current_setting('sf_retire.run')::uuid;
  binding uuid := current_setting('sf_retire.binding')::uuid;
  prior text := current_setting('sf_retire.status');
  reason text := 'Worker window expired; partial results retained. New approval required.';
  stamp timestamptz := statement_timestamp();
  line integer;
begin
  if (current_user not in ('postgres','supabase_admin') and not
       (current_database()='sf_stage' and inet_server_addr() is null and current_setting('listen_addresses')=''
         and current_user=session_user)) or
     prior not in ('running','paused','stopping') or
     (select count(*) from public.tenants)<>2 or
     (select count(*) from public.tenants where (id,slug) in
        (('20000000-0000-4000-8000-000000000001','alder-test'),
         ('20000000-0000-4000-8000-000000000002','birch-test')))<>2 or
     (select count(*) from auth.users)<>5 or exists(select from auth.sessions) or
     exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    then raise exception 'Expected idle synthetic staging and an inspected claim'; end if;

  perform 1 from public.research_workers w join auth.users u on u.id=w.user_id
    join public.tenants t on t.id=w.tenant_id
    where w.tenant_id=team and w.binding_id=binding and w.expires_at<=stamp
      and (split_part(u.email,'-',2),t.slug) in (('botone','alder-test'),('bottwo','birch-test'))
    for update of w;
  if not found then raise exception 'Not an expired worker binding'; end if;
  update public.research_runs set status='failed',failure_message=reason,
    completed_at=stamp,updated_at=stamp,updated_by=null
    where tenant_id=team and id=job and worker_binding=binding and status=prior
      and source='file' and configuration->'requestedSources'='["website"]'::jsonb
      and started_at is not null and completed_at is null;
  if not found then raise exception 'Claim changed or not eligible'; end if;

  update public.research_tasks set status='failed',last_error=reason,
    completed_at=stamp,updated_at=stamp,updated_by=null
    where tenant_id=team and run_id=job and status in ('waiting','running');
  select min(n) into line from generate_series(1,
    (select count(*)::integer+1 from public.research_events
      where tenant_id=team and run_id=job)) as g(n)
    where not exists(select from public.research_events
      where tenant_id=team and run_id=job and sequence=n);
  insert into public.research_events(tenant_id,run_id,sequence,event_type,message,created_at)
    values(team,job,line,'error','Operator closed '||prior||' claim. '||reason,stamp);
end $$;
