import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingEnvironment} from './deploy/staging-environment.mjs';
import {stagingProfiles} from './deploy/staging-profiles.mjs';
import {loadWorkspaceViews,settingsVersion} from './workspace-views.js';
import {profileArgs,checkProfile,checkTaskRows} from './scripts/security/hosted/profile-checks.mjs';
import {verifyService} from './scripts/security/hosted/render.mjs';
import {bdBrief,taskProjectContext} from './mcp/bd-brief.js';
import {demoRegister} from './src/demoRegister.js';

const revision='2'.repeat(40);
const key='sb_publishable_fixture';
const env={
  RENDER:'true',RENDER_SERVICE_NAME:'sitefinder-workspace-staging',
  RENDER_EXTERNAL_URL:'https://sitefinder-workspace-staging.onrender.com',
  RENDER_GIT_REPO_SLUG:'gregclarkgsd/sitefinder',RENDER_GIT_BRANCH:'codex/project-register',
  RENDER_GIT_COMMIT:revision,SITEFINDER_STAGING_PUBLISHABLE_KEY:key,
  SITEFINDER_STAGING_FILES:'read-only',SITEFINDER_STAGING_CATCHUP:'read-only',
};
const {origin,workspaces}=stagingProfiles();

test('dedicated launcher keeps ambient write, provider, CRM and foreign settings out of both modes',()=>{
  const inherited=Object.fromEntries([
    'SITEFINDER_SHORTLIST_VIEWS','SITEFINDER_WORKSPACE_REVIEWS','SITEFINDER_SANDBOX_ATTIO',
    'SITEFINDER_SANDBOX_GOOGLE','SITEFINDER_LOOPBACK','SITEFINDER_WORKSPACE_NOTES','SITEFINDER_SANDBOX_COMPARE',
    'SITEFINDER_ACCESS_MODE','SUPABASE_SECRET_KEY','VITE_SUPABASE_URL','RESEARCH_AGENT_INGEST_TOKEN',
  ].map(key=>[key,'private-sentinel']));
  for(const profiles of [true,false]){
    const result=stagingEnvironment({...env,...inherited,...(profiles&&{SITEFINDER_STAGING_PROFILES:'synthetic-v1'})});
    assert.doesNotMatch(JSON.stringify(result),/private-sentinel|SECRET_KEY|SANDBOX|LOOPBACK|_NOTES|_REVIEWS/);
    assert.equal(result.SITEFINDER_ACCESS_MODE,'workspace');
    assert.equal(result.SITEFINDER_STAGING_REVISION,revision);
    assert.equal(result.SITEFINDER_WORKSPACE_FILES,'staging-edge');
    assert.equal(result.SITEFINDER_STAGING_CATCHUP,'read-only');
    assert.equal(result.VITE_SUPABASE_URL,'https://ezkqrrufvstfvbtrdjao.supabase.co');
    const lookup=loadWorkspaceViews(result.SITEFINDER_SHORTLIST_VIEWS,result.VITE_SUPABASE_URL);
    for(const row of workspaces)assert.deepEqual(lookup(row.workspace_id),profiles?row:undefined);
    assert.equal(lookup('20000000-0000-4000-8000-000000000003'),undefined);
    if(profiles)assert.throws(()=>loadWorkspaceViews(result.SITEFINDER_SHORTLIST_VIEWS,'https://other.test'));
  }
});

test('staging profiles are exact, opt-in and tightly scoped to the fictional contractors',()=>{
  for(const key of ['RENDER','RENDER_SERVICE_NAME','RENDER_EXTERNAL_URL','RENDER_GIT_REPO_SLUG',
    'RENDER_GIT_BRANCH','RENDER_GIT_COMMIT','SITEFINDER_STAGING_PUBLISHABLE_KEY'])
    assert.throws(()=>stagingEnvironment({...env,SITEFINDER_STAGING_PROFILES:'synthetic-v1',[key]:'other'}));
  for(const value of ['', 'true','synthetic-v1 ',JSON.stringify(stagingProfiles())])
    assert.throws(()=>stagingEnvironment({...env,SITEFINDER_STAGING_PROFILES:value}));
  assert.equal(workspaces.length,2);
  assert.deepEqual(workspaces.map(w=>[w.workspace_id,w.focus.locations[0],w.focus.packages[0].trade,w.focus.crm,
    w.focus.mail,w.morning.order[0],w.focus.qualification.reviewer,w.views[0].name]),[
    ['20000000-0000-4000-8000-000000000001','London','Decorating','external','external','tasks','commercial','Finishing work'],
    ['20000000-0000-4000-8000-000000000002','Leeds','Roofing','not_configured','not_configured','discovery','account_owner','Roof packages'],
  ]);
});

test('profile verification cannot turn a setup, recovery or unpinned check into an allowed profile run',()=>{
  const pre=['node','operator.mjs'];
  for(const args of [['prepare'],['check'],['check','--reconnect'],['recover-browser','alpha'],
    ['workspace'],['pairing-fixture'],['render-ui',revision],['render',revision,'--files'],['viewer',revision],
    ['render-ui',revision,'--profiles','--catchup','--files']])
    assert.throws(()=>profileArgs([...pre,...args,'--profiles']));
  for(const args of [['render-ui',revision,'--catchup','--files'],['render',revision,'--catchup','--files','--sdk'],
    ['check','--reconnect-birch',revision],['viewer',revision,'--files'],['candidate',revision]]){
    const argv=[...pre,...args];
    assert.deepEqual(profileArgs(argv),{argv,profiles:false});
    assert.deepEqual(profileArgs([...argv,'--profiles']),{argv,profiles:true});
  }
});

test('preflight rejects an error body with matching metadata, wrong profile mode and active providers',async()=>{
  const health={ok:true,mode:'workspace',workspaceUI:'ready',markerCacheStatus:'disabled',stagingRevision:revision};
  const config={key,url:origin,stagingRevision:revision,syntheticFile:true,temporaryConnections:false,
    stagingProfiles:'synthetic-v1',stagingCatchup:true,stagingEntry:'/workspace/assets/index-fixture.js'};
  const html='<script type="module" crossorigin src="/workspace/assets/index-fixture.js"></script>';
  const check=(patch={},error,profiles=true,page=html)=>verifyService({url:origin,key,revision,files:true,profiles},
    async path=>{
      const status=path===error?503:path==='/api/projects'?401:200;
      return path==='/workspace/' ? new Response(page,{status}) :
        Response.json(path==='/health'?health:{...config,...patch},{status});
    });
  assert.equal(await check(),true);
  assert.equal(await check({stagingProfiles:undefined},null,false),true);
  for(const route of ['/health','/workspace/config','/workspace/','/api/projects'])await assert.rejects(check({},route));
  for(const page of ['',html+html,html.replace(' src=',' data-src='),html.replace('fixture','other')])
    await assert.rejects(check({},null,true,page),/entry script/);
  await assert.rejects(check({stagingEntry:'/workspace/assets/different.js'}),/entry script/);
  await assert.rejects(check({},null,false));
  for(const patch of [{stagingProfiles:undefined},{stagingProfiles:'other'},{temporaryConnections:true},
    {stagingEntry:undefined},{stagingEntry:['/workspace/assets/entry.js']},{stagingEntry:'/assets/other.js'},
    {stagingEntry:'https://other.test/entry.js'},{stagingEntry:'/workspace/assets/index.css'},
    {stagingCatchup:false},{syntheticFile:false},{key:'wrong'}])
    await assert.rejects(check(patch));
});

test('release checks reject foreign settings, role leakage and disagreement between task checks and briefing',()=>{
  const feed=demoRegister('alder','admin');
  feed.workspace=workspaces[0].workspace_id;
  feed.stagingRevision=revision;
  feed.shortlistProfile=workspaces[0];
  feed.settingsVersion=settingsVersion(origin,feed.workspace,feed.shortlistProfile);
  const access={workspace:feed.workspace,role:feed.role,settingsVersion:feed.settingsVersion};
  assert.deepEqual(checkProfile(feed,access,0,true),workspaces[0]);
  assert.throws(()=>checkProfile({...feed,shortlistProfile:workspaces[1]},access,0,true));
  assert.throws(()=>checkProfile({...feed,role:'viewer'},{...access,role:'viewer'},0,true));
  assert.throws(()=>checkProfile({...feed,role:'viewer',settingsVersion:undefined,profileDigest:'a'.repeat(64)},
    {workspace:feed.workspace,role:'viewer',profileDigest:'a'.repeat(64)},0,true));
  feed.projects=feed.projects.slice(0,1);
  const brief=bdBrief(feed,{new_since:'30',limit:5});
  const tasks=taskProjectContext(feed,['42','999999','42']);
  checkTaskRows(feed,brief,tasks);
  for(const patch of [{site_status:'closed'},{qualification_checks:undefined},{contact:'wrong'}]){
    const altered=structuredClone(tasks);
    Object.assign(altered.results[0],patch);
    assert.throws(()=>checkTaskRows(feed,brief,altered));
  }
  delete brief.buyer_checks.examples[0].team_focus;
  assert.throws(()=>checkTaskRows(feed,brief,tasks));
});
