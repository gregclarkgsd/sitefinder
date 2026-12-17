// Disposable PostgreSQL only. Uses plain tables, no scheduler or HTTP extension.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

assert.equal(process.argv.length,2);
const script=fileURLToPath(new URL('./import-counts.sql',import.meta.url));
const root=mkdtempSync('/tmp/sf-import-counts-');
const role='fixture_'+randomBytes(12).toString('hex');
const cluster=join(root,'data');
const run=(cmd,args,input)=>execFileSync(cmd,args,{cwd:root,encoding:'utf8',input,timeout:30000,
  stdio:'pipe',env:{PATH:process.env.PATH,LC_ALL:'C'}}).trim();
const args=['-XqAt','-v','ON_ERROR_STOP=1','-h',root,'-U',role,'-d','postgres'];
const sql=input=>run('psql',args,input);
function capture(){
  const output=run('psql',[...args,'-c',"set role import_reader; set default_transaction_read_only=on; set timezone='Pacific/Marquesas'",'-f',script]);
  assert.doesNotMatch(output,/private|@|secret|2026-|778899/);
  return JSON.parse(output);
}
const migration=name=>readFileSync(new URL('../../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
const history=migration('20260716155113_add_ccs_history_and_pipeline').split('create table if not exists public.lead_tracking')[0];
const details=migration('20260727091353_expand_ccs_project_details');
const schedule=migration('20260727110105_add_public_ccs_schedule').split('alter table')[0];
let started=false;
try {
  assert.match(run('initdb',['--version']),/PostgreSQL\) 17\./);
  run('initdb',['-D',cluster,'-U',role,'--auth-local=trust','--auth-host=reject','--locale=C','--encoding=UTF8']);
  run('pg_ctl',['-D',cluster,'-l',join(root,'postgres.log'),'-o',"-k "+root+" -c listen_addresses=''",'-w','start']);
  started=true;
  assert.equal(sql("select current_setting('data_directory') where inet_server_addr() is null and current_setting('listen_addresses')='' and not exists (select from pg_extension where extname in ('pg_cron','pg_net'))"),cluster);
  sql(`create role import_reader nologin;
    ${history}
    ${details}
    ${schedule}
    grant select(started_at,completed_at,status,total_projects,new_projects,changed_projects,
      detail_projects,detail_errors) on public.ccs_sync_runs to import_reader;
    grant select(project_id,is_active,site_closed,site_start_date,site_end_date,last_seen_at,
      detail_last_checked_at,detail_error) on public.ccs_projects to import_reader;
    grant select(project_id,is_active,site_closed,site_start_date,site_end_date,updated_at)
      on public.ccs_project_schedule to import_reader;
    begin;
    insert into public.ccs_sync_runs(started_at,completed_at,status,total_projects,detail_projects,
      new_projects,changed_projects,error_message)
    values (now()-interval '3 days',now()-interval '2 days','completed',1,1,0,0,'private-marker'),
      (now(),now(),'completed',2,2,1,1,'private-marker');
    insert into public.ccs_projects(project_id,project_name,payload_hash,marker_email,site_closed,
      site_end_date,detail_last_checked_at,is_active)
    select id,'private-project','secret','private@example.test',false,'2027-01-01',now(),id<>'99'
    from (values ('site778899'),('43'),('99')) f(id);
    insert into public.ccs_project_schedule(project_id,site_closed,site_end_date)
      select project_id,site_closed,site_end_date from public.ccs_projects where is_active;
    commit;`);
  const original=capture();
  assert.deepEqual(original,{
    visible:true,attempts_to_review:1,incomplete:0,active_projects:2,active_schedules:2,
    differences:{matched:2,projects_only:0,schedules_only:0,schedule_conflicts:0,noncanonical_keys:0},
    ambiguous_numbers:0,active_detail_errors:0,unknown_closure:0,
    receipt:{total:2,new:1,changed:1,details:2,errors:0,
      projects_outside_run:0,details_outside_run:0,schedules_outside_run:0},
  });
  console.log('PASS exact stored comparison, prior run and inactive row excluded, counts only under limited grants');
  sql("update ccs_project_schedule set project_id='44' where project_id='43'");
  const swapped=capture();
  assert.deepEqual({...swapped,differences:original.differences},original);
  assert.deepEqual(swapped.differences,{...original.differences,matched:1,projects_only:1,schedules_only:1});
  console.log('PASS identical overall counts concealed one missing project on each side');
  sql("update ccs_project_schedule set project_id='site43' where project_id='44'");
  assert.deepEqual(capture(),{...swapped,ambiguous_numbers:1});
  sql("update ccs_project_schedule set project_id='0043' where project_id='site43'");
  assert.deepEqual(capture(),{...swapped,differences:{...swapped.differences,noncanonical_keys:1}});
  sql(`update ccs_project_schedule set project_id='43',updated_at=now()+interval '1 day' where project_id='0043';
    update ccs_projects set detail_last_checked_at=null,site_closed=null,detail_error='private-marker',
      last_seen_at=now()-interval '2 days' where project_id='43'`);
  assert.deepEqual(capture(),{...original,active_detail_errors:1,unknown_closure:1,
    receipt:{...original.receipt,projects_outside_run:1,details_outside_run:1,schedules_outside_run:1},
    differences:{...original.differences,schedule_conflicts:1}});
  console.log('PASS spelling differences, invalid keys, closure conflict, detail error and out-of-run timestamps');
  for (const change of [
    "insert into ccs_sync_runs(status) values('running')",
    "insert into ccs_sync_runs(status,completed_at) values('failed',now())",
    "insert into ccs_sync_runs(status,completed_at) values('completed',now())",
    "insert into ccs_sync_runs(started_at,status) values(now()-interval '2 days','running')",
    "update ccs_sync_runs set completed_at=started_at-interval '1 minute'",
    "update ccs_sync_runs set completed_at=now()+interval '1 day'",
    "update ccs_sync_runs set status='failed'",
    "update ccs_sync_runs set detail_projects=1",
    "update ccs_sync_runs set detail_errors=-1,detail_projects=3",
    "update ccs_sync_runs set changed_projects=2",
    "update ccs_sync_runs set new_projects=-1",
    "update ccs_sync_runs set started_at=now()-interval '3 days',completed_at=now()-interval '2 days'",
  ]){
    const result=run('psql',[...args,'-c','begin; '+change+'; set local role import_reader','-f',script,'-c','rollback']);
    assert.equal(JSON.parse(result).receipt,null);
  }
  console.log('PASS competing, failed, unfinished, inconsistent counts, invalid and stale runs withhold the receipt');
  sql("update ccs_sync_runs set detail_projects=1,detail_errors=1 where total_projects=2");
  assert.equal(capture().receipt.errors,1);
  console.log('PASS completed partial import retains the error count for investigation');
  for (const table of ['ccs_projects','ccs_project_schedule','ccs_sync_runs']){
    sql('alter table '+table+' enable row level security');
    assert.deepEqual(capture(),{visible:false});
    sql('alter table '+table+' disable row level security');
  }
  sql('alter table ccs_project_schedule rename to hidden; create view ccs_project_schedule as select * from hidden; grant select on ccs_project_schedule to import_reader');
  assert.deepEqual(capture(),{visible:false});
  console.log('PASS limited visibility on each source and substituted view withhold all counts');
} finally {
  if(started)run('pg_ctl',['-D',cluster,'-m','fast','-w','stop']);
  assert.match(root,/^\/tmp\/sf-import-counts-[a-zA-Z0-9]{6}$/);
  rmSync(root,{recursive:true});
}
