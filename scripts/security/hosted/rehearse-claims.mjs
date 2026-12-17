// Render the exact operator scripts into a rollback-only private socket test.
import {readFileSync} from 'node:fs';
const body = name => {
  const sql = readFileSync(new URL(name+'.sql',import.meta.url),'utf8');
  const match = sql.match(/^do \$\$([\s\S]+)end \$\$;\s*$/m);
  if (!match || !sql.trimEnd().endsWith(match[0].trimEnd())) throw Error('Check operator script');
  return match[1]+'end;';
};
const retire=body('retire-claim'), bind=body('bind');
const denied=(statement,message)=>`
  begin
    ${statement}
    raise exception 'Unexpected success';
  exception when raise_exception then
    if sqlerrm <> '${message}' then raise; end if;
  end;`;
console.log(`
do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Private socket only'; end if;
end $$;
savepoint lost_worker;
do $test$
declare
  team uuid;
  job uuid;
  binding uuid;
  prior text;
  untouched jsonb;
begin
  ${denied(bind,'Review staging identity state')}
  for i in 1..3 loop
    select tenant_id,binding_id into strict team,binding from public.research_workers
      where tenant_id=('20000000-0000-4000-8000-00000000000'||least(i,2))::uuid;
    prior := case i when 1 then 'paused' when 2 then 'stopping' else 'running' end;
    job := gen_random_uuid();
    insert into public.research_runs(tenant_id,id,name,source,status,started_at,company_limit,configuration,worker_binding)
      values(team,job,'Interrupted fixture','file',prior,now(),1,'{"requestedSources":["website"]}',binding);
    insert into public.research_tasks(tenant_id,run_id,company_id,company_name,domain,status,progress)
      values(team,job,'same','Interrupted fixture','example.test','running',37);
    insert into public.research_events(tenant_id,run_id,sequence,event_type,message)
      values(team,job,0,'run','Approved request'),(team,job,2147483647,'company','Saved evidence');
  end loop;
  perform set_config('sf_retire.tenant',team::text,true);
  perform set_config('sf_retire.binding',binding::text,true);
  perform set_config('sf_retire.run',job::text,true);
  perform set_config('sf_retire.status',prior,true);
  ${denied(retire,'Not an expired worker binding')}
  update public.research_workers set expires_at=now()-interval '1 minute';
  ${denied(bind,'Review staging identity state')}
  for team,job,binding,prior in
    select tenant_id,id,worker_binding,status from public.research_runs order by tenant_id
  loop
    select to_jsonb(j) into strict untouched from public.research_runs j where j.tenant_id<>team order by id limit 1;
    perform set_config('sf_retire.tenant',team::text,true);
    perform set_config('sf_retire.binding',binding::text,true);
    perform set_config('sf_retire.run',untouched->>'id',true);
    perform set_config('sf_retire.status',prior,true);
    ${denied(retire,'Claim changed or not eligible')}
    perform set_config('sf_retire.run',job::text,true);
    perform set_config('sf_retire.status',case when prior='running' then 'paused' else 'running' end,true);
    ${denied(retire,'Claim changed or not eligible')}
    perform set_config('sf_retire.status',prior,true);
    ${retire}
    ${denied(retire,'Claim changed or not eligible')}
    if (select to_jsonb(j) from public.research_runs j where id=(untouched->>'id')::uuid) is distinct from untouched
      or not exists(select from public.research_runs where id=job and status='failed' and worker_binding=binding)
      or not exists(select from public.research_tasks where run_id=job and progress=37 and status='failed')
      or (select count(*) from public.research_events where run_id=job)<>3
      or not exists(select from public.research_events where run_id=job and message='Saved evidence')
      or not exists(select from public.research_events where run_id=job and sequence=1 and event_type='error')
      then raise exception 'Recovery crossed tenants or lost evidence'; end if;
  end loop;
  ${bind}
  if exists(select from public.research_runs j join public.research_workers w on j.worker_binding=w.binding_id)
    then raise exception 'Replacement worker inherited the old claim'; end if;
end $test$;
rollback to lost_worker;
release savepoint lost_worker;
`);
