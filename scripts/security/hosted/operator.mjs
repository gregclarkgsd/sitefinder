// Explicit operator command, never part of CI. Secrets stay in this process.
import {execFileSync,fork} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {stageURL} from './prepare.mjs';
import {profileArgs} from './profile-checks.mjs';
import {fileBarrier} from './file-barrier.mjs';
const ref='ezkqrrufvstfvbtrdjao';
const url=stageURL(ref);
const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const roles=['alpha','beta','viewer','botone','bottwo'];
const bucket='sitefinder-phase-zero';
const cli=(...args)=>JSON.parse(execFileSync('supabase',['projects',...args,'-o','json'],{stdio:['ignore','pipe','ignore']}));
const insist=ok=>{if(!ok) throw Error('Unexpected staging state')};
let step='preflight';
async function launch(mode){
  const {argv,profiles}=profileArgs(process.argv);
  const history=argv[3]==='--history';
  const direction=argv[3];
  const check=mode==='check' && ['--reconnect','--reconnect-birch'].includes(direction);
  const reconnect=check && [4,5].includes(argv.length);
  const removedIndex=reconnect && direction==='--reconnect-birch' ? 1 : 0;
  const deployedCheck=reconnect && argv.length===5;
  const checkRevision=deployedCheck?argv[4]:undefined;
  if(deployedCheck)insist(/^[a-f0-9]{40}$/.test(checkRevision));
  const viewer=mode==='viewer';
  const browserOnRender=mode==='render-ui';
  const pairing=mode==='pairing-fixture';
  const cleanup=mode==='recover-browser' && argv.length===4 && roles.slice(0,3).includes(direction);
  const candidateBuyers=mode==='candidate' && argv.length===5 && argv[4]==='--shared-buyers';
  const candidateUpdates=mode==='candidate' && argv.length===5 && argv[4]==='--updates';
  const candidate=mode==='candidate';
  if(candidate){
    const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
    insist((argv.length===4 || candidateBuyers || candidateUpdates) && /^[a-f0-9]{40}$/.test(direction));
    insist(git('rev-parse','HEAD')===direction && !git('status','--porcelain','-uall'));
  }
  const rendered=mode==='render' || viewer || browserOnRender;
  const revision=rendered && argv[3];
  const flags=argv.slice(4);
  const requireCatchup=flags.includes('--catchup');
  const files=flags.includes('--files');
  const expiry=flags.includes('--expiry');
  const buyers=flags.includes('--shared-buyers');
  const updates=flags.includes('--updates');
  const sdk=mode==='render' && flags.length===3 && requireCatchup && files && flags.includes('--sdk');
  if(updates)insist(candidateUpdates || (browserOnRender && requireCatchup && files && !expiry && !buyers));
  if(buyers)insist(candidateBuyers || (browserOnRender && requireCatchup && files && !expiry));
  const validFlags = sdk || !flags.length || (browserOnRender && (!expiry || (requireCatchup && files)) &&
    flags.length===Number(requireCatchup)+Number(files)+Number(expiry)+Number(buyers)+Number(updates))
    || (viewer && files && flags.length===1);
  insist(rendered ? validFlags && /^[a-f0-9]{40}$/.test(revision) :
    argv.length===3 || cleanup || candidate || reconnect || (mode==='workspace' && history && argv.length===4));
  insist(cleanup || ['prepare','check','browser','workspace','render','render-ui','viewer','pairing-fixture','candidate'].includes(mode));
  const useBrowser=mode==='workspace' || browserOnRender || reconnect || candidateBuyers || candidateUpdates;
  if(useBrowser || pairing){
    const {accessSync}=await import('node:fs');
    if(!browserOnRender && !deployedCheck) accessSync(new URL('../../../mini-crm/dist/index.html',import.meta.url));
    accessSync(process.env.SF_TEST_CHROMIUM);
    const {createRequire}=await import('node:module');
    createRequire(import.meta.url).resolve('playwright');
  }
  const stage=cli('list').find(p=>p.id===ref);
  insist(stage?.name==='Site Finder Staging' && stage.organization_id==='yujdjcqfwobbhtnuvxlo' && stage.status==='ACTIVE_HEALTHY');
  const keys=cli('api-keys','--project-ref',ref,'--reveal');
  const secret=keys.find(k=>k.type==='secret'&&k.name==='default')?.api_key;
  const key=keys.find(k=>k.type==='publishable'&&k.name==='default')?.api_key;
  insist(/^sb_secret_[A-Za-z0-9_-]+$/.test(secret)&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(key));
  const db=createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
    global:{fetch:(u,i)=>{insist(new URL(u).origin===url);return fetch(u,{...i,redirect:'error',signal:AbortSignal.timeout(15000)})}}});
  const {admin}=db.auth;
  const {data,error}=await admin.listUsers({perPage:10});
  insist(!error && data.users.length>=3 && data.users.length<=5);
  const users=new Map();
  for(const u of data.users){
    const role=/^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$/.exec(u.email)?.[1];
    insist(role && !users.has(role) && u.email_confirmed_at && !u.is_anonymous);
    users.set(role,u);
  }
  insist(roles.slice(0,3).every(r=>users.has(r)));
  const password=()=>randomBytes(28).toString('base64url')+'!a6A';
  if(mode==='prepare'){
    step='private bucket';
    const buckets=await db.storage.listBuckets();
    insist(!buckets.error && buckets.data.every(b=>b.name===bucket&&!b.public));
    if(!buckets.data.length) insist(!(await db.storage.createBucket(bucket,{public:false,fileSizeLimit:1024,allowedMimeTypes:['text/plain']})).error);
    for(const [i,team] of teams.entries()){
      step='file '+i;
      const files=db.storage.from(bucket);
      const existing=await files.list(team);
      insist(!existing.error && existing.data.every(f=>f.name==='fixture.txt'));
      const path=team+'/fixture.txt';
      const body=Buffer.from('Synthetic '+roles[i]);
      if(existing.data.length){
        const previous=await files.download(path,{cacheNonce:randomBytes(16).toString('hex')});
        insist(!previous.error && await previous.data.text()===body.toString());
      }
      insist(!(await files.upload(path,body,{contentType:'text/plain',cacheControl:'0',upsert:!!existing.data.length})).error);
      step='worker '+i;
      const role=roles[i+3];
      if(!users.has(role)){
        const email='sf-'+role+'-'+randomBytes(8).toString('hex')+'@example.test';
        const result=await admin.createUser({email,password:password(),email_confirm:true});
        insist(!result.error && result.data.user.email_confirmed_at);
        users.set(role,result.data.user);
      }
      console.log(role,users.get(role).id);
    }
    return;
  }
  insist(users.size===5);
  if(cleanup){
    // Only after independent attribution of a stranded fixture session.
    // Rotate exactly that synthetic identity and revoke via Auth, never SQL.
    step='synthetic browser sign-out';
    const user=users.get(direction);
    const pass=password();
    const rotated=await admin.updateUserById(user.id,{password:pass});
    insist(!rotated.error && rotated.data.user.id===user.id);
    const {auth}=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{fetch:(u,i)=>{insist(new URL(u).origin===url);return fetch(u,{...i,redirect:'error',signal:AbortSignal.timeout(15000)})}}});
    const signed=await auth.signInWithPassword({email:user.email,password:pass});
    insist(!signed.error && signed.data.user.id===user.id);
    insist(!(await auth.signOut({scope:'global'})).error);
    console.log('PASS synthetic sign-out',direction);
    return;
  }
  if(deployedCheck){
    step='Render isolation target';
    const {verifyTarget}=await import('./render.mjs');
    insist(await verifyTarget({url,key,revision:checkRevision,files:true,profiles}));
  }
  let deployed,catchup=false;
  if(rendered){
    step='Render revision and configuration';
    deployed=await import('./render.mjs');
    catchup=await deployed.verifyTarget({url,key,revision,files,profiles});
    if(requireCatchup)insist(catchup);
    if(viewer){
      step='private viewer setup';
      const {setViewerPassword}=await import('./viewer.mjs');
      await setViewerPassword(admin,users.get('viewer'));
      return;
    }
  }
  const accounts=[];
  for(const role of roles){
    if(mode!=='check' && role.startsWith('bot')) continue;
    step='rotate '+role;
    const user=users.get(role);
    const pass=password();
    const result=await admin.updateUserById(user.id,{password:pass});
    insist(!result.error && result.data.user.id===user.id);
    accounts.push({email:user.email,password:pass});
  }
  if(rendered){
    step='Render walkthrough';
    await deployed.visit({url,key,accounts,teams,catchup,files,profiles,expiry,revision,buyers,updates,sdk});
    if(!browserOnRender) return;
  }
  step='isolated verifier';
  if(pairing){
    for (const provider of ['gmail','attio']) {
      step='synthetic consent '+provider;
      const {once}=await import('node:events');
      const {PATH,HOME,NODE_PATH,SF_TEST_CHROMIUM}=process.env;
      const fixture=fork('scripts/security/hosted/provider-fixture.mjs',[],{
        env:{PATH,HOME,NODE_PATH,SF_TEST_CHROMIUM},stdio:['ignore','inherit','inherit','ipc'],
      });
      const exit=once(fixture,'exit');
      fixture.send({ref,key,accounts,provider});
      insist((await exit)[0]===0);
    }
    return;
  }
  const file={check:'verify.mjs',browser:'browser.mjs',workspace:'workspace-host.mjs','render-ui':'workspace-host.mjs',candidate:'candidate.mjs'}[mode];
  const env={PATH:process.env.PATH};
  if(useBrowser) for(const k of ['NODE_PATH','SF_TEST_CHROMIUM','HOME'])env[k]=process.env[k];
  const child=fork('scripts/security/hosted/'+file,[],{env,stdio:['pipe','inherit','inherit','ipc']});
  const barrier=mode==='check'?fileBarrier(child,teams[removedIndex],roles[removedIndex]):null;
  // Bounded server-only reader. Child receives neither object URLs nor operator key.
  if(!browserOnRender) child.on('message',async ({type,id,tenant})=>{
    if(type!=='workspace-file'||!teams.includes(tenant)||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)) return;
    let text=null;
    try {
      const {data,error}=await db.storage.from(bucket).download(tenant+'/fixture.txt',
        {cacheNonce:randomBytes(16).toString('hex')},{cache:'no-store'});
      if(!error && data.size<=1024) text=await data.text();
    }catch{}
    const send=reply=>{if(child.connected)child.send(reply,()=>{})};
    const reply={type,id,tenant,text};
    if(barrier)await barrier(reply,send);
    else send(reply);
  });
  const input=candidate ? {ref,key,accounts,teams,profiles,revision:direction,buyers:candidateBuyers,updates:candidateUpdates} :
    {ref,key,accounts,history,catchup,files,profiles,buyers,updates,reconnect,removedIndex,checkRevision,renderRevision:browserOnRender?revision:undefined};
  child.stdin.end(JSON.stringify(input)+'\n');
  child.on('exit',code=>{process.exitCode=code??1});
}
launch(process.argv[2]).catch(()=>{console.error('Stopped at '+step);process.exitCode=1});
