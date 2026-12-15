// Disposable PostgreSQL only. Uses plain tables, no scheduler or HTTP extension.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

assert.equal(process.argv.length,2);
const script=fileURLToPath(new URL('./job-status.sql',import.meta.url));
const root=mkdtempSync('/tmp/sf-schedule-');
const role='fixture_'+randomBytes(12).toString('hex');
const cluster=join(root,'data');
const run=(cmd,args,input)=>execFileSync(cmd,args,{cwd:root,encoding:'utf8',input,timeout:30000,
  stdio:'pipe',env:{PATH:process.env.PATH,LC_ALL:'C'}}).trim();
const args=['-XqAt','-v','ON_ERROR_STOP=1','-h',root,'-U',role,'-d','postgres'];
const sql=input=>run('psql',args,input);
function capture(settings=true) {
  const output=run('psql',[...args,...(settings?['-c',"set cron.timezone='GMT'; set cron.launch_active_jobs='on'"]:[]),
    '-c','set role schedule_reader; set default_transaction_read_only=on','-f',script]);
  assert.doesNotMatch(output,/marker|@|secret/);
  return JSON.parse(output);
}
let started=false;
try {
  assert.match(run('initdb',['--version']),/PostgreSQL\) 17\./);
  run('initdb',['-D',cluster,'-U',role,'--auth-local=trust','--auth-host=reject','--locale=C','--encoding=UTF8']);
  run('pg_ctl',['-D',cluster,'-l',join(root,'postgres.log'),'-o',"-k "+root+" -c listen_addresses=''",'-w','start']);
  started=true;
  assert.equal(sql("select current_setting('data_directory') where inet_server_addr() is null and current_setting('listen_addresses')='' and not exists (select from pg_extension where extname in ('pg_cron','pg_net'))"),cluster);
  sql(`create role schedule_reader nologin;
    create schema cron;
    create table cron.job(jobid bigint primary key, jobname name, schedule text, active boolean,
      command text default 'secret-marker', username text default 'private-marker');
    create table cron.job_run_details(jobid bigint,start_time timestamptz,end_time timestamptz,status text,
      return_message text default 'secret-marker');
    grant usage on schema cron to schedule_reader;
    grant select(jobid,jobname,schedule,active) on cron.job to schedule_reader;
    grant select(jobid,start_time,end_time,status) on cron.job_run_details to schedule_reader;
    insert into cron.job(jobid,jobname,schedule,active) values
      (1,'nightly-ccs-project-sync','0 2 * * *',true),(4,'renew-gmail-watches-daily','15 3 * * *',true);
    insert into cron.job_run_details(jobid,start_time,end_time,status)
      select id,slot,slot,'succeeded' from
      (values(1,time '02:00'),(4,time '03:15')) v(id,t)
      cross join lateral (select (((now() at time zone 'UTC')::date - case when (now() at time zone 'UTC')::time<t then 1 else 0 end)+t) at time zone 'UTC' as slot) d;`);
  const baseline=capture();
  assert.ok(Number.isFinite(Date.parse(baseline.captured)));
  assert.deepEqual({...baseline,captured:null},{visible:true,utc:true,launching:true,captured:null,
    total:2,unexpected_active:0,checks:{import:'scheduler_succeeded',watch:'scheduler_succeeded'}});
  const absent=capture(false);
  assert.equal(absent.utc,false);
  assert.equal(absent.launching,false);
  assert.deepEqual(absent.checks,{import:'check_settings',watch:'check_settings'});
  console.log('PASS daily UTC slots, unknown settings, metadata-only grants and output');
  for(const [change,expected] of [
    ["update cron.job set active=false where jobid=1",'schedule_or_state_changed'],
    ["update cron.job set schedule='5 2 * * *' where jobid=1",'schedule_or_state_changed'],
    ["insert into cron.job values(2,'nightly-ccs-project-sync','0 2 * * *',true)",'duplicate'],
    ["update cron.job set jobname='private-marker' where jobid=1",'missing'],
    ["update cron.job_run_details set status='private-marker' where jobid=1",'check_run'],
    ["update cron.job_run_details set end_time=null where jobid=1",'check_run'],
    ["insert into cron.job_run_details values(1,now()-interval '3 days',null,'running')",'check_run'],
    ["update cron.job_run_details set start_time=null where jobid=1",'time_uncertain'],
    ["update cron.job_run_details set start_time=now()+interval '1 day' where jobid=1",'time_uncertain'],
    ["update cron.job_run_details set start_time=start_time-interval '1 day',end_time=end_time-interval '1 day' where jobid=1",'no_recent_run'],
    ["insert into cron.job_run_details select * from cron.job_run_details where jobid=1",'multiple_runs'],
  ]) {
    const probe=run('psql',[...args,'-c',"begin; set local cron.timezone='UTC'; set local cron.launch_active_jobs='on'; "+
      change+'; set local role schedule_reader',
      '-f',script,'-c','rollback']);
    assert.equal(JSON.parse(probe).checks.import,expected);
    assert.doesNotMatch(probe,/marker/);
  }
  console.log('PASS disabled, shifted, duplicate, missing, failed, unfinished, disputed, stale and repeated job evidence');
  sql("insert into cron.job values(7,'private-marker','* * * * *',true)");
  assert.equal(capture().unexpected_active,1);
  for(const table of ['job','job_run_details']) {
    sql('alter table cron.'+table+' enable row level security; create policy partial on cron.'+table+
      ' for select to schedule_reader using(jobid<>7)');
    assert.deepEqual(capture(),{visible:false});
    sql('alter table cron.'+table+' disable row level security');
  }
  assert.equal(capture().total,3);
  sql('update cron.job set active=false where jobid=7');
  assert.equal(capture().unexpected_active,0);
  assert.equal(capture().total,3);
  sql('alter table cron.job_run_details rename to details; create view cron.job_run_details as select * from cron.details; grant select on cron.job_run_details to schedule_reader');
  assert.deepEqual(capture(),{visible:false});
  console.log('PASS extra active job counted without identifiers and both filtered tables withheld');
  console.log('PASS inactive extra retained in total, substituted view withheld');
} finally {
  if(started)run('pg_ctl',['-D',cluster,'-m','fast','-w','stop']);
  assert.match(root,/^\/tmp\/sf-schedule-[a-zA-Z0-9]{6}$/);
  rmSync(root,{recursive:true});
}
