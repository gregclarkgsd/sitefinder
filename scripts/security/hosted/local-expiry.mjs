// Disposable Auth + PostgreSQL + PostgREST; no ports, external network or project link.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {schema} from './prepare.mjs';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const fixture=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const secret=()=>randomBytes(32).toString('hex');
const id='sfexpiry'+secret().slice(0,16);
const db=id+'-db',node=id+'-node';
const containers=[];
const concurrent=process.argv[2]==='--concurrent';
const realtime=concurrent||process.argv[2]==='--realtime';
const browser=process.argv[2]==='--browser';
const rollback=process.argv[2]==='--rollback-agent';
const agentOnly=rollback||process.argv[2]==='--shared-buyers-agent';
const replyEvidence=process.argv[2]==='--reply-evidence';
const callEvidence=process.argv[2]==='--call-evidence';
const buyers=agentOnly||replyEvidence||callEvidence||process.argv[2]==='--shared-buyers';
const firstMorning=process.argv[2]==='--first-morning';
const stageBrowser=firstMorning||process.argv[2]==='--staging-browser';
const staging=stageBrowser||process.argv[2]==='--staging-profiles';
const viewRollback=process.argv[2]==='--view-rollback';
const viewsOnly=viewRollback||process.argv[2]==='--private-views';
const imported=process.argv[2]==='--imported-changes';
const sameNames=process.argv[2]==='--workspace-names';
const workspaceApp=sameNames||staging||buyers||viewsOnly||imported||process.argv[2]==='--workspace';
if(process.argv.length>(realtime||browser||workspaceApp?3:2))throw Error('Expected no arguments, --staging-profiles, --staging-browser, --first-morning, --workspace, --workspace-names, --imported-changes, --private-views, --view-rollback, --shared-buyers, --reply-evidence, --call-evidence, --shared-buyers-agent, --rollback-agent, --browser, --realtime or --concurrent');
const registry='public.ecr.aws/supabase/';
let phase='local Docker verification',cancelled=false;
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{cancelled=true});

function run(args,input,extra={},cmd='docker'){
  const env={PATH:process.env.PATH,HOME:process.env.HOME,...extra};
  const result=spawnSync(cmd,args,{env,input,encoding:'utf8',timeout:90000,maxBuffer:4000000});
  // Never print raw logs, headers, SQL statements or session objects.
  if(result.status!==0) {
    if(result.error?.code==='ETIMEDOUT')console.error('Local command timeout');
    if(phase.startsWith('signup and logout ')){
      const failed=result.stderr?.match(/^Fixture (signup|logout) HTTP (\d{3})$/m);
      if(failed)console.error(failed[0]);
    }
    const diagnostic=(result.stderr||'')+(result.stdout||'');
    if(viewRollback && diagnostic.includes('ERROR:  View fallback source changed'))
      throw Error('View fallback source changed');
    if(viewRollback)for(const line of diagnostic.split('\n'))
      if(/^View (?:HTTP (?:GET|insert|update) \d{3} expected \d{3}|read \d{3} [A-Z0-9]{5,10})$/.test(line))console.error(line);
    const hint=diagnostic.match(/ERROR:\s+(?:relation|column|function|schema|role|type) "[\w. ]+" does not exist|permission denied for \w+ \w+|Cannot find (?:module|package) '[\w@./-]+'|Expected isolated staging baseline|no such image|connection refused|invalid mount config|Review staging identity state|already exists/i);
    if(hint)console.error(hint[0]);
    if(viewsOnly && phase==='local view ownership and session checks')
      console.error(diagnostic.match(/Stopped at [a-z.-]+\.mjs:\d+/)?.[0]??'Local view check failed');
    if(viewsOnly && phase==='private view recovery')
      console.error(diagnostic.match(/Stopped at [a-z.-]+\.mjs:\d+|ERROR:  (?:Recovery result mismatch|Surviving view changed|Unexpected partial recovery|Unexpected partial revision|Unexpected recovery revision or replay|Incomplete restore|Expected idle local view fixture)|psql:<stdin>:\d+/)?.[0]??'View recovery failed');
    if(staging && phase.startsWith('isolated '))console.error(diagnostic.match(/Stopped at [a-z.-]+(?:\.m?js)?[:0-9, -]*/)?.[0]??'Fixture setup failed');
    if(phase==='expiry'||phase==='subscription recovery')console.error(diagnostic.split('\n').filter(l=>/^(CHECK |Unexpected response |Stopped at )/.test(l)).join('\n'));
    throw Error('Local command failed');
  }
  if(args[0]==='logs')return result.stdout+result.stderr;
  return result.stdout.trim();
}
function start(name,image,env,flags=[],args=[]){
  if(cancelled)throw Error();
  const mode=name===db?'none':'container:'+run(['inspect','--format','{{.Id}}',db]);
  run(['run','-d','--pull=never','--name',name,'--network',mode,...flags,
    ...Object.keys(env).flatMap(k=>['-e',k]),image,...args],undefined,env);
  containers.push(name);
  const binding=run(['inspect','--format','{{.HostConfig.NetworkMode}} {{len .HostConfig.PortBindings}}',name]);
  if(binding!==mode+' 0'){console.error('Unexpected network',binding);throw Error();}
}
const sql=text=>run(['exec','-i',db,'psql',...(realtime?['-h','/tmp']:[]),'-XqAt','-1','-v','ON_ERROR_STOP=1','-U',realtime?'supabase_admin':'postgres','-d','postgres'],text);
async function ready(name,args,started=()=>true){
  for(let i=0;i<35&&!cancelled;i++){
    if(started()){
      try{run(['exec',...args]);return}catch{}
    }
    if(run(['inspect','--format','{{.State.Running}}',name])!=='true')break;
    await delay(300);
  }
  const logs=run(['logs','--tail','12',name]);
  console.error(logs.match(/ERROR: [a-zA-Z_ \\".]{1,90}|password authentication failed|permission denied|missing required value \w+|connection refused|relation "\w+" does not exist|no schema has been selected|database migration failed|must be owner of function \w+/i)?.[0]||'Not ready');
  throw Error();
}
const health=(url,expected='')=>[node,'node','--input-type=module','-e',`
  const res=await fetch('http://127.0.0.1:'+process.argv[1],{
    redirect:'error',signal:AbortSignal.timeout(1500)
  });
  if(!res.ok||(process.argv[2]&&await res.text()!==process.argv[2]))process.exit(1);
`,url,expected];

try {
  if(!run(['context','inspect','--format','{{.Endpoints.docker.Host}}']).startsWith('unix:///'))throw Error();
  console.log('Starting network-disabled fixture',id);
  phase='Postgres';
  const dbPassword=secret();
  if(realtime){
    // Fresh upstream cluster, no platform bootstrap. The Supabase build includes wal2json.
    start(db,registry+'postgres:17.6.1.167',{},['--entrypoint','sleep','--user','postgres'],['infinity']);
    run(['exec','-i',db,'initdb','-D','/tmp/test','--no-sync','--locale=C','--encoding=UTF8',
      '--auth-local=trust','--auth-host=scram-sha-256','-U','supabase_admin','--pwfile=/dev/stdin'],dbPassword+'\n');
    run(['exec',db,'pg_ctl','-D','/tmp/test','-l','/tmp/test.log','-o',
      '-c wal_level=logical -c listen_addresses=127.0.0.1 -k /tmp','-w','start']);
  }else start(db,'postgres:17',{POSTGRES_PASSWORD:dbPassword},[],['-c','wal_level=logical']);
  await ready(db,[db,'pg_isready','-h','127.0.0.1','-d','postgres','-U',realtime?'supabase_admin':'postgres']);
  phase='isolated Node runner';
  const files=['node_modules','package.json','scripts/security/hosted','src/projectInbox.js','src/companyResearch.js','src/attioComparison.js','workspace-history.js','supabase/functions/_shared/read-pages.js',
    'supabase/functions/_shared/sync-safety.js','supabase/functions/_shared/legacy-boundary.js','src/legacyFeed.js',
    'server.js','mcp/sitefinder-mcp.js','mcp/bd-brief.js','mcp/workspace-session.js','mcp/company-portfolios.js','credential-utils.js','workspace-discovery.js','workspace-views.js','src/morning.js','src/teamFocus.js','src/pursuitReview.js',
    'research-agent-ingest.js','research-agent-actions.js','research-agent-queue.js','workspace-access.js','workspace-research.js','workspace-connections.js','workspace-files.js',
    'deploy/supabase/functions/staging-private-file/handler.js'];
  if(staging) files.push('deploy/staging.mjs','deploy/staging-environment.mjs','deploy/staging-profiles.mjs','mini-crm/dist');
  const personalViews=workspaceApp && !staging && !agentOnly;
  if(personalViews) files.push('src/registerPreferences.js');
  start(node,registry+'postgres-meta:v0.99.0',{},['--no-healthcheck','--entrypoint','node','-w','/fixture',
    ...files.flatMap(f=>['--mount','type=bind,source='+root+f+',target=/fixture/'+f+',readonly'])],
    ['-e','setInterval(()=>{},60000)']);
  if(rollback){
    phase='pin isolated application revisions';
    const {installRevisions}=await import('./rollback-agent.mjs');
    installRevisions(root,node,files);
  }
  if(viewRollback){
    phase='pin previous register reader';
    const {installViewReader}=await import('./local-view-rollback.mjs');
    installViewReader(root,node,files);
  }
  phase='local roles';
  const authPassword=secret(),restPassword=secret(),jwt=secret();
  if(realtime)sql('create role postgres; create role dashboard_user; create schema _realtime;');
  sql(`create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role sf_rest login noinherit password '${restPassword}';
    grant anon,authenticated to sf_rest;
    create role sf_auth login password '${authPassword}';
    create schema auth authorization sf_auth;
    alter role sf_auth set search_path=auth,public;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    grant usage on schema extensions to sf_auth;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema auth,extensions to anon,authenticated,service_role;`);
  phase='GoTrue';
  const origin='http://127.0.0.1:57981';
  start(id+'-auth',registry+'gotrue:v2.196.0',{
    GOTRUE_API_HOST:'127.0.0.1',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:origin+'/auth/v1',GOTRUE_SITE_URL:origin,
    GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_NAMESPACE:'auth',
    GOTRUE_DB_DATABASE_URL:'postgres://sf_auth:'+authPassword+'@127.0.0.1:5432/postgres?sslmode=disable',
    GOTRUE_JWT_SECRET:jwt,GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',
    GOTRUE_JWT_EXP:realtime||workspaceApp?'300':'30',GOTRUE_MAILER_AUTOCONFIRM:'true',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',
    GOTRUE_RATE_LIMIT_EMAIL_SENT:'100',GOTRUE_RATE_LIMIT_SIGN_UP_SIGN_INS:'100',GOTRUE_SMTP_HOST:'127.0.0.1'
  });
  await ready(id+'-auth',health('9999/health'));
  phase='blank staging schema';
  sql(schema());
  const accounts=[],identities={};
  for(const role of ['alpha','beta','viewer','botone','bottwo']){
    phase='signup and logout '+role;
    const account={email:'sf-'+role+'-'+secret().slice(0,16)+'@example.test',password:secret()+'!6A'};
    const uid=run(['exec','-i',node,'node','--input-type=module','-e',`
      let input='';
      for await(const chunk of process.stdin)input+=chunk;
      const response=await fetch('http://127.0.0.1:9999/signup',{
        method:'POST',headers:{'Content-Type':'application/json'},body:input
      });
      const data=await response.json();
      if(!response.ok||!data.access_token){
        console.error('Fixture signup HTTP',response.status);
        process.exit(1);
      }
      const logout=await fetch('http://127.0.0.1:9999/logout?scope=local',{
        method:'POST',headers:{Authorization:'Bearer '+data.access_token}
      });
      if(!logout.ok){
        console.error('Fixture logout HTTP',logout.status);
        process.exit(1);
      }
      console.log(data.user.id);`],JSON.stringify(account));
    if(!/^[a-f0-9-]{36}$/.test(uid))throw Error();
    accounts.push(account);
    identities[role]=uid;
    if(role==='viewer'){
      phase='seed synthetic contractors';
      sql(fixture('seed.sql').replace(/\{(alpha|beta|viewer)\}/g,(_,name)=>identities[name]));
      phase='session and file gates';
      const expansion=run([fileURLToPath(new URL('expand.mjs',import.meta.url))],undefined,{},process.execPath);
      sql(expansion+'\n'+fixture('file-gate.sql'));
    }
  }
  phase='worker bindings';
  sql(fixture('token-expiry.sql'));
  sql(fixture('evidence-receipts.sql'));
  if(!browser){
    sql(fixture('register-history.sql')+'\n'+fixture('package-evidence.sql')+'\n'+fixture('workspace-note.sql'));
  }
  if(staging)sql(fixture('register-catchup.sql'));
  if(personalViews)sql(fixture('local-register-views.sql'));
  if(imported){
    phase='isolated imported changes';
    const {changedSample}=await import('../staging/changed-sample.mjs');
    const sample=changedSample(JSON.parse(readFileSync(0,'utf8')));
    const encoded=Buffer.from(JSON.stringify(sample)).toString('base64');
    // Only the local Auth fixture requires a placeholder for absent site detail.
    sql("alter table public.ccs_projects add column last_change_evidence jsonb, add column last_contractor_change_at timestamptz;"+
      "grant select(last_change_evidence,last_contractor_change_at) on public.ccs_projects to authenticated;"+
      "insert into public.ccs_projects(tenant_id,project_id,project_name,source_data,detail_data,"+
      "first_seen_at,last_changed_at,discovered_after_baseline,last_change_evidence,last_contractor_change_at) "+
      "select tenant_id,project_id,source_data->>'Name',source_data,'{}',first_seen_at,last_changed_at,"+
      "discovered_after_baseline,last_change_evidence,last_contractor_change_at from jsonb_to_recordset("+
      "convert_from(decode('"+encoded+"','base64'),'UTF8')::jsonb) as item(tenant_id uuid,project_id text,"+
      "source_data jsonb,first_seen_at timestamptz,last_changed_at timestamptz,"+
      "discovered_after_baseline boolean,last_change_evidence jsonb,last_contractor_change_at timestamptz);");
    // The name still matches after a new contractor ID and a later type update.
    sql("insert into public.project_package_evidence(tenant_id,project_id,trade,stage,stage_source,"+
      "quote_status,priced_for,quote_source,buyer,buyer_source) values "+
      "('20000000-0000-4000-8000-000000000001','site7000','Decorating','Tender','Invitation',"+
      "'Returned','Alder Build','Estimating log','Casey Example','Pricing request');");
  }
  if(workspaceApp && !staging){
    // This disposable overlay, never the hosted seed, has a named person
    // for the same project number in each contractor's register.
    sql(`update public.ccs_projects set detail_data=detail_data || jsonb_build_object(
      'SiteClosed', false, 'SiteManagerFirstName', split_part(project_name,' ',1),
      'SiteManagerLastName', 'Fixture', 'SiteManagerJobTitle', 'Surveyor')
      where project_id='42'`);
  }
  if(buyers){
    phase='install shared buyers';
    sql(fixture('shared-buyers.sql'));
    if(callEvidence){
      phase='install local shared calls';
      // Both sends are old and complete. Only the recent phone record
      // prompts review. Birch has an inbound address but no lead link.
      if(sql(`with old as (
        update public.outreach_leads set gmail_message_id='joint-buyer-v1-held'
        where project_id='45' and gmail_message_id is null
        returning tenant_id,project_id,id,recipient_email
      )
      insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,occurred_at,
          outreach_lead_id,sender_email,recipient_email)
        select tenant_id,project_id,'phone',case when slug='alder-test' then 'internal' else 'inbound' end,
          'logged',now()-interval '2 hours',case when slug='alder-test' then old.id end,
          case when slug='birch-test' then old.recipient_email end,
          case when slug='birch-test' then 'review-43@example.test' end
        from old join public.tenants t on t.id=tenant_id returning project_id;`)!=='45\n45')throw Error();
      console.log('PASS local calls on inactive jobs, two complete older receipts per team');
    }
    if(replyEvidence){
      // Local disposable cluster only. All four sends now have a receipt.
      // Hold Alder via the parent and Birch via the child alone.
      phase='install partial reply evidence';
      sql(`alter table public.outreach_leads add column reply_message_id text, add column reply_outcome text,
          add column send_claimed_at timestamptz, add column send_error text;
        create table public.outreach_reply_outcomes(
          id uuid primary key default gen_random_uuid(), tenant_id uuid not null,
          project_id text not null, outreach_lead_id uuid not null,
          foreign key(tenant_id,project_id,outreach_lead_id) references public.outreach_leads(tenant_id,project_id,id));
        alter table public.outreach_reply_outcomes enable row level security;
        revoke all on public.outreach_reply_outcomes from public,anon,authenticated,service_role;
        grant select on public.outreach_reply_outcomes to authenticated;
        create policy member_reply on public.outreach_reply_outcomes for select to authenticated
          using(sitefinder_authz.session_current() and sitefinder_authz.is_tenant_member(tenant_id));
        update public.outreach_leads l set gmail_message_id='joint-buyer-v1-held',
          reply_message_id=case when t.slug='alder-test' then 'joint-buyer-v1-private' end
          from public.tenants t where t.id=l.tenant_id and l.gmail_message_id is null;
        insert into public.outreach_reply_outcomes(tenant_id,project_id,outreach_lead_id)
          select tenant_id,project_id,id from public.outreach_leads
          where gmail_message_id='joint-buyer-v1-held' and reply_message_id is null;`);
    }
  }else sql(fixture('bind.sql'));
  phase='PostgREST';
  start(id+'-rest',registry+'postgrest:v14.15',{
    PGRST_DB_URI:'postgres://sf_rest:'+restPassword+'@127.0.0.1:5432/postgres?sslmode=disable',
    PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:jwt,
    PGRST_JWT_AUD:'authenticated',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:'3000'
  });
  await ready(id+'-rest',health('3000/'));
  if(realtime){
    phase='Realtime';
    start(id+'-realtime',registry+'realtime:v2.130.0',{
      PORT:'4000',DB_HOST:'127.0.0.1',DB_PORT:'5432',DB_NAME:'postgres',DB_USER:'supabase_admin',
      DB_PASSWORD:dbPassword,DB_AFTER_CONNECT_QUERY:'SET search_path TO _realtime',
      DB_ENC_KEY:secret().slice(0,16),API_JWT_SECRET:jwt,METRICS_JWT_SECRET:secret(),
      SECRET_KEY_BASE:secret(),ERL_AFLAGS:'-proto_dist inet_tcp',APP_NAME:'realtime',
      SEED_SELF_HOST:'true',CLUSTER_STRATEGIES:'',RUN_JANITOR:'false'
    });
    // The v2.130.0 entrypoint runs migrations and a temporary seed VM before
    // exec'ing the server. An HTTP response during bootstrap is not readiness.
    const realtimeName=id+'-realtime';
    await ready(realtimeName,health('4000/healthcheck','ok'),()=>
      /^Starting Realtime\r?$/m.test(run(['logs',realtimeName])));
    console.log('CHECK final Realtime server healthy after seed');
    if(sql("select to_regclass('realtime.subscription') is not null;")!=='t'){
      const logs=run(['logs',id+'-realtime']);
      console.error(logs.match(/message: "(?:role|permission|schema|type|function|extension|relation) [^\n]{1,110}/)?.[0]||'Platform schema not ready');
      throw Error();
    }
  }
  if(realtime){
    phase='subscription recovery';
    for(const removedIndex of [0,1]){
      console.log('CHECK revoke contractor',removedIndex);
      console.log(run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',
        '--realtime',String(removedIndex),concurrent?'concurrent':'serial'],JSON.stringify(accounts)));
      sql(fixture('restore-viewer.sql').replace('{viewer}',identities.viewer));
      if(sql('select count(*) from public.tenant_members;')!=='4')throw Error();
      // Each direction simulates a separate operator run. Preserve the old
      // research rows, but use fresh bindings after all clients sign out.
      if(removedIndex===0){
        if(sql("select count(distinct tenant_id) from public.research_runs where status='completed' and worker_binding is not null;")!=='2')throw Error();
        sql(fixture('close.sql')+'\n'+fixture('bind.sql'));
        console.log('CHECK both completed histories retained; new worker bindings for reverse outage');
      }
    }
  }else if(staging){
    phase='isolated research setup';
    const step=(mode,input)=>run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',mode],
      JSON.stringify(input));
    step('--seed-research',accounts);
    sql(fixture('close.sql'));
    const baseline=()=>sql(`select count(*) from auth.sessions; select count(*) from public.research_workers where expires_at>now(); select count(*) from public.research_runs where status='completed';`);
    if(baseline()!=='0\n0\n2')throw Error();
    if(stageBrowser){
      phase='isolated staging browser';
      const {isolatedBrowser}=await import('./isolated-browser.mjs');
      await isolatedBrowser(node,accounts.slice(0,3),firstMorning);
      if(baseline()!=='0\n0\n2')throw Error();
    }else for(const mode of ['--stage-default','--stage-profiles']){
      phase='isolated launcher '+mode;
      console.log('CHECK',phase);
      const output=step(mode,accounts.slice(0,3));
      for(const line of output.split('\n'))if(line.startsWith('PASS '))console.log('ISOLATED',line);
      if(baseline()!=='0\n0\n2')throw Error();
      console.log('PASS isolated launcher',mode,'unchanged runs, no sessions or workers');
    }
  }else if(viewsOnly){
    phase='local view ownership and session checks';
    const membership="tenant_id='20000000-0000-4000-8000-000000000001' and user_id='"+identities.viewer+"'";
    if(sql("update public.tenant_members set role='member' where "+membership+" and role='viewer' returning role;")!=='member')throw Error();
    console.log(run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs','--private-views'],
      JSON.stringify(accounts.slice(0,3))));
    if(sql('select count(*) from public.workspace_personal_views;')!=='3')throw Error();
    phase='private view recovery';
    const {validPrivateViews,validViewRevision}=await import('../../../src/registerPreferences.js');
    // The fixture deliberately takes the trusted digest and the data in
    // separate transactions. Never echo the source, IDs or search terms.
    const source=`with snapshot as (
      select v.tenant_id,v.user_id,v.workspace_role,m.created_at as joined,v.revision,v.entries
      from public.workspace_personal_views v join public.tenant_members m using(tenant_id,user_id)
      where m.role=v.workspace_role and sitefinder_authz.active_account(m.user_id)
        and not exists(select from auth.sessions) and isfinite(m.created_at)
    ), batch as (select jsonb_agg(to_jsonb(s) order by tenant_id,user_id,workspace_role)::text as body
      from snapshot s having count(*)=3) `;
    const receipt=sql(source+"select encode(sha256(convert_to(body,'UTF8')),'hex') from batch;");
    if(!/^[0-9a-f]{64}$/.test(receipt))throw Error();
    const body=sql(source+'select body from batch;');
    const rows=JSON.parse(body);
    const owners=[identities.alpha,identities.beta,identities.viewer];
    const previous=owners.map((owner,i)=>{
      const row=rows.find(item=>item.user_id===owner);
      if(!row || row.workspace_role!==(i===2?'member':'admin') ||
          row.tenant_id!=='20000000-0000-4000-8000-00000000000'+(i===1?'2':'1') ||
          !validViewRevision(row.revision) || !validPrivateViews(row.entries))throw Error();
      return row.revision;
    });
    if(viewRollback){
      const {checkViewFallback}=await import('./local-view-rollback.mjs');
      const visit=(mode,prior)=>run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',
        '--private-views',mode],JSON.stringify(accounts.slice(0,3))+'\n'+JSON.stringify(prior)+'\n');
      await checkViewFallback(sql,fixture('local-view-fallback.sql'),visit,previous,receipt,source,
        node,accounts.slice(0,3));
    }
    const outcomes=sql(fixture('local-view-recovery.sql')
      .replace('{receipt}',receipt).replace('{payload}',Buffer.from(body).toString('base64')));
    if(outcomes!==['recovered 0','bad copy','bad copy','access changed','access changed','access changed',
        'membership replaced','newer decision','recovered 1','recovered 3','newer decision'].join('\n'))throw Error();
    console.log('PASS damaged and incomplete copies, disabled user, changed role, removal, same-role rejoin and cleared list stopped recovery');
    console.log('PASS single-list recovery kept both other users and revisions intact');
    console.log('PASS all three private lists recovered atomically with fresh revisions and replay refused');
    console.log(run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs','--private-views'],
      JSON.stringify(accounts.slice(0,3))+'\n'+JSON.stringify(previous)+'\n'));
    phase='local view ownership and session checks';
    if(sql('delete from public.tenant_members where '+membership+" and role='member' returning role;")!=='member' ||
       sql('select count(*) from public.workspace_personal_views;')!=='2')throw Error();
    sql(fixture('restore-viewer.sql').replace('{viewer}',identities.viewer));
    if(sql('select count(*) from public.workspace_personal_views;')!=='2')throw Error();
    console.log('PASS removing local membership clears its view and restoring viewer does not restore the view');
  }else if(workspaceApp){
    if(rollback){
      phase='agent rollback';
      const {rehearseRollback}=await import('./rollback-agent.mjs');
      rehearseRollback(sql,version=>run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',
        '--shared-buyers',version],JSON.stringify(accounts.slice(0,3))));
    }else if(buyers){
      phase='shared buyer API and MCP';
      console.log(run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',
        callEvidence?'--call-evidence':replyEvidence?'--reply-evidence':'--shared-buyers'],JSON.stringify(accounts.slice(0,3))));
    }
    if(!agentOnly){
      phase='signed-in workspace';
      const {walkWorkspace}=await import('./workspace-walkthrough.mjs');
      if(sameNames){
        const renamed=sql("update public.tenants set name='Example Build' where slug in ('alder-test','birch-test') returning 1;");
        if(renamed!=='1\n1')throw Error('Expected two local teams');
      }
      await walkWorkspace(node,accounts.slice(0,3),buyers,imported,sameNames);
    }
  }else if(browser){
    phase='browser expiry';
    const {verifyBrowser}=await import('./verify-browser.mjs');
    await verifyBrowser(node,accounts.slice(0,3));
  }else{
    phase='expiry';
    console.log(run(['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs'],JSON.stringify(accounts)));
  }
  phase='close workers';
  if(buyers){
    phase='restore shared buyer baseline';
    if(callEvidence){
      if(sql(`delete from public.outreach_communications c using public.outreach_leads l
        where c.project_id='45' and c.tenant_id=l.tenant_id and l.project_id=c.project_id
          and l.gmail_message_id='joint-buyer-v1-held' and c.channel='phone' and c.status='logged'
          and ((c.direction='internal' and c.outreach_lead_id=l.id)
            or (c.direction='inbound' and c.sender_email=l.recipient_email and c.outreach_lead_id is null))
        returning c.project_id;
        update public.outreach_leads set gmail_message_id=null
          where project_id='45' and gmail_message_id='joint-buyer-v1-held' returning project_id;`)!=='45\n45\n45\n45')throw Error();
    }
    if(replyEvidence){
      if(sql(`delete from public.outreach_reply_outcomes returning project_id;
        update public.outreach_leads set gmail_message_id=null,reply_message_id=null
        where gmail_message_id='joint-buyer-v1-held' returning project_id;`)!=='45\n45\n45')throw Error();
    }
    sql(fixture('shared-buyers.sql').replace('install constant boolean := true;', 'install constant boolean := false;'));
    if(sql('select count(*) from public.ccs_projects; select count(*) from public.outreach_leads;')!=='2\n0')throw Error();
    console.log('PASS restored two original projects and zero email rows');
  }else if(!staging)sql(fixture('close.sql'));
  if(sql('select count(*) from auth.sessions; select count(*) from public.research_workers where expires_at>now();')!=='0\n0')
    throw Error();
  console.log('PASS no remaining sessions or enabled workers');
} catch {
  console.error('Stopped at',phase);
  if(phase==='subscription recovery'){
    try{
      const logs=run(['logs','--tail','120',id+'-realtime']);
      const codes=[...logs.matchAll(/error_code=([A-Za-z_]{2,64})\s+\[error\]/g)].map(m=>m[1]);
      console.error('Realtime error categories:',[...new Set(codes)].join(', ')||'none recorded');
    }catch{console.error('Realtime diagnostics unavailable')}
  }
  process.exitCode=1;
} finally {
  for(const name of containers.reverse()){
    try{
      run(['stop','-t','2',name]);
      run(['rm','-v',name]);
    } catch {
      console.error('Check cleanup for',name);
      process.exitCode=1;
    }
  }
}
