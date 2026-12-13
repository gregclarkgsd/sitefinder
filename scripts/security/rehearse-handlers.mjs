// Legacy-only integration fixture. No host mounts, published ports, credentials,
// external network, Supabase project link or caller-supplied connection.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_REMOTE_TO_LOCAL, REQUIRED_LOCAL_ONLY_MIGRATION,
  ALREADY_PAIRED_MIGRATIONS, verifyBaselineBytes,
} from '../verify-supabase-migration-drift.mjs';

assert.equal(process.argv.length, 2);
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const stems = [...Object.values(EXPECTED_REMOTE_TO_LOCAL), REQUIRED_LOCAL_ONLY_MIGRATION,
  ...ALREADY_PAIRED_MIGRATIONS].filter(s => s !== '20260716155451_enable_nightly_ccs_sync').sort();
assert.equal(stems.length, 29);
verifyBaselineBytes('supabase/migrations');
const read = file => readFileSync(file, 'utf8');
const stage = name => read('scripts/security/staging/'+name+'.sql');
const docker = (args, input) => execFileSync('docker', args, {
  encoding:'utf8', stdio:'pipe', timeout:30000, maxBuffer:32*1024*1024, input,
}).trim();
assert.match(process.env.DOCKER_HOST || docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']), /^unix:\/\//);
const owned = [];
// Only the pipe supplies a short-lived service identity. Public REST
// requests still run as anon in this networkless database.
const secret=randomBytes(32).toString('hex');
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const claims=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'service_role',exp:Math.floor(Date.now()/1000)+300});
const token=claims+'.'+createHmac('sha256',secret).update(claims).digest('base64url');
function start(...args) {
  const id = docker(['run','--rm','--pull=never','-d',...args]);
  assert.match(id,/^[a-f0-9]{64}$/);
  owned.unshift(id);
  return id;
}

// HTTP stays inside the isolated namespace. The Deno process has no Docker,
// environment, file or network grants. Only relay the SDK's REST messages.
const relay = `
use HTTP::Tiny;
use JSON::PP;
local $/;
my $r=decode_json(<STDIN>);
my $response=HTTP::Tiny->new(timeout=>20,max_redirect=>0)->request(
  $r->{method}, 'http://127.0.0.1:3000'.$r->{path},
  {headers=>$r->{headers}, content=>$r->{body}});
print encode_json({status=>$response->{status}, headers=>$response->{headers},
  body=>$response->{content}});
`;
async function exercise(pg,sql) {
  const child = spawn('deno',['run','--no-prompt','--cached-only','--frozen',
    'scripts/security/legacy-handlers.ts'],{stdio:['pipe','pipe','inherit'],timeout:120000});
  const done = once(child,'close');
  let largest = 0;
  let advanced = false;
  try {
    for await (const line of createInterface({input:child.stdout})) {
      const {method,path,headers,body,advance} = JSON.parse(line);
      if(advance===true){
        assert.equal(advanced,false);
        // Only shift a verified, already scheduled receipt in this
        // temporary database. The child cannot supply SQL or a timestamp.
        assert.equal(sql(`select count(*) from legacy_dispatch.receipts r
          join public.outreach_leads l on l.id=r.lead_id and l.next_follow_up_at=r.due_at
          where r.step=0 and r.message_id='fixture-receipt' and r.due_at=l.sent_at+interval '120 hours'`),'1');
        sql(`update legacy_dispatch.receipts set due_at=due_at-interval '168 hours';
          update public.outreach_leads set sent_at=sent_at-interval '168 hours',
            next_follow_up_at=next_follow_up_at-interval '168 hours';
          update public.outreach_communications set occurred_at=occurred_at-interval '168 hours';
          insert into public.outreach_leads(project_id,project_name,status,follow_up_enabled,next_follow_up_at,
            sent_at,gmail_message_id,gmail_thread_id)
            select 'site'||n,'Historical fixture','sent',true,now()-interval '30 days',
              now()-interval '35 days','legacy-message-'||n,'legacy-thread-'||n
            from generate_series(1,21)n;`);
        advanced=true;
        continue;
      }
      assert.match(method,/^(GET|POST|HEAD|PATCH)$/);
      assert.match(path,/^\/[a-z_]+(?:\/[a-z0-9_]+)?(?:\?[^\s#]*)?$/);
      const allowed = Object.fromEntries(Object.entries(headers).filter(([name])=>
        ['accept','content-type','prefer','range','range-unit','accept-profile','content-profile'].includes(name)));
      largest = Math.max(largest,Buffer.byteLength(body));
      assert.equal(headers.authorization,'Bearer fixture');
      allowed.authorization='Bearer '+token;
      const reply = docker(['exec','-i',pg,'perl','-e',relay],JSON.stringify({method,path,headers:allowed,body}));
      child.stdin.write(reply+'\n');
    }
    assert.deepEqual(await done,[0,null]);
    assert(advanced);
    console.log('PASS largest request:',largest,'bytes');
  } finally {
    child.stdin.end();
    if(child.exitCode===null) child.kill();
  }
}

// Hold an importer transaction open on a separate connection. A failed
// stop must leave the grants intact and require a fresh, explicit attempt.
async function busyStop(pg, sql) {
  const writer=spawn('docker',['exec','-i',pg,'psql','-XqAt','-v','ON_ERROR_STOP=1',
    '-h','/socket','-d','sf_recovery'],{stdio:['pipe','pipe','inherit'],timeout:15000});
  const closed=once(writer,'close');
  try {
    const lines=createInterface({input:writer.stdout})[Symbol.asyncIterator]();
    writer.stdin.write(`begin;
      set local idle_in_transaction_session_timeout='10s';
      set local role service_role;
      insert into public.ccs_sync_runs(status) values('running');
      select 'in flight';\n`);
    assert.equal((await lines.next()).value,'in flight');
    assert.throws(()=>sql(stage('legacy-contain')),/could not obtain lock on relation "public\.ccs_sync_runs"/);
    assert.equal(sql(`set local role service_role;
      select has_table_privilege('public.ccs_sync_runs','insert')
        and has_function_privilege('public.legacy_followup_queue()','execute')
        and (select count(*) from legacy_dispatch.pending)=1`),'t');
  } finally {
    writer.stdin.end('rollback;\n');
    assert.deepEqual(await closed,[0,null]);
  }
  assert.equal(sql("select count(*) from public.ccs_sync_runs where status='running'"),'0');
  console.log('PASS busy importer refused containment, no partial change; writer rolled back');
}

try {
  const pg = start('--network','none','--user','postgres','--volume','/socket',
    '--tmpfs','/var/lib/postgresql/data:uid=999,gid=999,mode=700',
    '--entrypoint','sleep','postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9','360');
  const exec = (...args) => docker(['exec',pg,...args]);
  docker(['exec','--user','root',pg,'chown','postgres','/socket']);
  exec('initdb','--auth-local=trust','--auth-host=reject','--locale=C','--encoding=UTF8');
  exec('pg_ctl','-l','/tmp/fixture.log','-o',"-k /socket -c listen_addresses='' -c wal_level=logical",'-w','start');
  exec('createdb','-h','/socket','sf_ci');
  const sql = (query,db='sf_recovery') => docker(['exec','-i',pg,'psql','-XqAt','-v','ON_ERROR_STOP=1',
    '-h','/socket','-d',db,'-1','-f','-'],query);
  sql([stage('bootstrap'),...stems.map(s=>read('supabase/migrations/'+s+'.sql'))].join('\n'),'sf_ci');
  exec('createdb','-h','/socket','-T','sf_ci','sf_recovery');
  sql([stage('legacy-import'),stage('legacy-dispatch'),
    "insert into auth.users(id,email,email_confirmed_at) values ('34567db0-b55a-483f-9ce9-1b1122abe171','sam.projects@gsdecorating.com',now());"
  ].join('\n'));
  const rest = start('--network','container:'+pg,'--volumes-from',pg+':ro','--user','999:999',
    '-e','PGRST_DB_URI=postgresql://postgres@localhost/sf_recovery?host=/socket',
    '-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,'-e','PGRST_DB_SCHEMAS=public',
    '-e','PGRST_SERVER_HOST=127.0.0.1','-e','PGRST_DB_MAX_ROWS=1000',
    'public.ecr.aws/supabase/postgrest@sha256:5922bde07147b82b1c9d8f749e48c1e5b99ebb233f3888bb7ab65f07cf4ac82d');
  try {
    exec('perl','-MHTTP::Tiny','-e',`for(1..50){
      exit 0 if HTTP::Tiny->new(timeout=>1)->get("http://127.0.0.1:3000/ccs_project_schedule?limit=0")->{success};
      select undef,undef,undef,0.1;
    } exit 1`);
  } catch (err) {
    console.error(docker(['logs','--tail','10',rest]));
    throw err;
  }
  await exercise(pg,sql);
  assert.equal(sql("select count(*) from public.ccs_sync_runs where status='completed'"),'3');
  assert.equal(sql('select count(*) from public.ccs_projects p join public.ccs_project_schedule s using(project_id) where p.is_active and s.is_active'),'1446');
  assert.equal(sql('select count(*) from public.outreach_communications'),'1');
  assert.equal(sql("select count(*) from legacy_dispatch.pending where prior_message='fixture-receipt' and claimed_step=1"),'1');
  await busyStop(pg,sql);
  // Preserve all post-upgrade data, including the ambiguous outcome. A
  // pre-upgrade restore would forget the submission and its reservation.
  const key=randomBytes(32).toString('hex');
  const fingerprint=db=>createHash('sha256').update(exec('pg_dump','-h','/socket','-d',db,
    '--data-only','--restrict-key',key)).digest('hex');
  const original=fingerprint('sf_recovery');
  sql(stage('legacy-contain'));
  const verify=db=>{
    assert.equal(sql(stage('legacy-contained'),db),'1446');
    assert.equal(fingerprint(db),original,'Recovery altered application evidence');
    for (const query of [
      'update public.outreach_leads set status=\'approved\' where false',
      'insert into public.ccs_sync_runs(status) values (\'running\')',
      'select public.legacy_followup_queue()',
      'select public.finish_legacy_dispatch(gen_random_uuid(),null)',
      'select count(*) from legacy_dispatch.receipts',
    ]) assert.throws(()=>sql('set local role service_role; '+query,db),/permission denied/);
  };
  verify('sf_recovery');
  // Use the already running REST server and its cached schema. The same
  // service credentials that previously queued work must now fail closed.
  const status=(method,path,auth,body='')=>Number(JSON.parse(docker(['exec','-i',pg,'perl','-e',relay],
    JSON.stringify({method,path,headers:{'content-type':'application/json',
      ...(auth?{authorization:'Bearer '+token}:{})},body}))).status);
  assert.equal(status('GET','/ccs_project_schedule?limit=1',false),200);
  assert.equal(status('POST','/rpc/legacy_followup_queue',true,'{}'),403);
  assert.equal(status('POST','/ccs_sync_runs',true,'{"status":"running"}'),403);
  assert.equal(status('GET','/outreach_mailbox_state?select=mailbox_email',true),403);
  console.log('PASS existing REST connection: public dates only; queue, import and mailbox denied');
  const backup='/var/lib/postgresql/data/incident.dump';
  exec('pg_dump','-h','/socket','-Fc','-d','sf_recovery','-f',backup);
  exec('createdb','-h','/socket','sf_incident');
  exec('pg_restore','-h','/socket','-e','-1','-d','sf_incident',backup);
  verify('sf_incident');
  // Negative controls never commit: same number of leads and tickets but
  // the wrong receipt, or a stale importer grant, must invalidate acceptance.
  assert.throws(()=>sql("update legacy_dispatch.pending set prior_message='wrong';\n"+
    stage('legacy-contained').replace('set transaction read only;',''),'sf_incident'),
    /Unconfirmed follow-up evidence incomplete/);
  for(const change of ["update public.outreach_suppressions set email='wrong@example.test'",
    "update public.outreach_mailbox_state set gmail_history_id='125'"]){
    assert.throws(()=>sql(change+';\n'+stage('legacy-contained').replace('set transaction read only;',''),'sf_incident'),
      /Late opt-out or pending cursor lost/);
  }
  assert.throws(()=>sql("grant update (status) on public.ccs_sync_runs to service_role;\n"+
    stage('legacy-contained').replace('set transaction read only;',''),'sf_incident'),
    /Restored writer or private access remains/);
  verify('sf_incident');
  console.log('PASS contained and restored: complete data, public dates, pending follow-up and no writer access');
} finally {
  const failed = [];
  for (const id of owned) {
    try { docker(['stop','-t','2',id]); } catch { failed.push(id); }
  }
  assert.deepEqual(failed,[],'Check disposal of fixture containers: '+failed.join(','));
}
