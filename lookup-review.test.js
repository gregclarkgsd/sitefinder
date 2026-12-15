import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewLookup } from './mcp/lookup-review.js';
import { reviewBuyerLookup, reviewWorkspaceBuyerLookup } from './mcp/buyer-review.js';
import { demoRegister } from './src/demoRegister.js';
import { contactIndex } from './src/projectInbox.js';
import { taskProjectContext } from './mcp/bd-brief.js';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const now=Date.now();
const time=minutes=>new Date(now+minutes*60000).toISOString();
function fixture(changes={}) {
  const target={
    workspace_id:teams[0], operator_id:'private-operator', company_id:'private-company',
    person_id:'private-buyer', field:'email', crm_workspace_id:'private-crm',
    provider:'lusha',account_id:'private-direct', ...changes,
  };
  const routes=[
    {provider:target.provider,account_id:target.account_id},
    {provider:'lemlist',account_id:'private-sequence'},
    {provider:'apollo',account_id:'private-research'},
  ];
  const expected={...target,routes,maxCredits:2};
  const grant={...target,state:'checked',authorised:true,checked_at:time(-2),valid_until:time(15)};
  const evidence={
    ...grant,checked_at:time(-1),identity:'confirmed',suppression:'clear',ownership:'confirmed',
    crm:target.crm_workspace_id===null ? {...target,state:'not_configured'} : {...grant,value:'missing'},
    budget:{...grant,credits:2,remaining:2},
    histories:routes.map(route=>({...grant,route,complete:true,events:[]})),
  };
  const event=(i,outcome='attempted',sourced_via=routes[i].provider)=>({
    ...target,route:routes[i],event_id:'private-event',occurred_at:time(-10),outcome,sourced_via,
  });
  const review=(patch={})=>reviewLookup(expected,{...evidence,...patch});
  return {target,expected,evidence,review,event};
}

function receipt(result,state,reason) {
  assert.equal(result.state,state);
  if (reason) assert.ok(result.reasons.includes(reason));
  assert.equal(result.lookup_authorised,false);
  assert.equal(result.contact_authorised,false);
  assert.equal(result.field_change_authorised,false);
  assert.doesNotMatch(JSON.stringify(result),/private-|20000000|@/);
}
const reject=error=>/Discard/.test(error.message) && !/private-|20000000|@/.test(error.message);

test('a missing CRM field and a team without a CRM need different evidence',()=>{
  const {review,evidence,target}=fixture();
  receipt(review(),'approval_required');
  for (const value of ['verified','known'])
    receipt(review({crm:{...evidence.crm,value}}),'reuse',value==='verified'?'protected':'known');
  receipt(review({crm:{...evidence.crm,value:'conflict'}}),'hold','crm_conflict');
  assert.throws(()=>review({crm:{...target,state:'not_configured'}}),reject);
  const other=fixture({workspace_id:teams[1],crm_workspace_id:null,field:'phone',provider:'apollo'});
  receipt(other.review(),'check','check_team');
  assert.throws(()=>other.review({crm:{...other.target,state:'missing'}}),reject);
  assert.throws(()=>other.review({crm:undefined}),reject);
});

test('an absent source is never a negative field check, a clear account history or a free lookup',()=>{
  const {review,target,evidence}=fixture();
  const [first,...others]=evidence.histories;
  for (const state of ['denied','stale','missing','unavailable','unknown']) {
    const absent={...target,state};
    receipt(review({crm:absent}),'check',state==='denied'?'crm_denied':state==='stale'?'crm_stale':'check_crm');
    receipt(review({budget:absent}),'check','check_cost');
    receipt(review({histories:[{...absent,route:first.route},...others]}),'check','check_history');
  }
  receipt(review({histories:[{...first,complete:false},...others]}),'check','check_history');
  receipt(review({valid_until:time(-0.5)}),'check');
  const expired={valid_until:time(-1)};
  receipt(review({crm:{...evidence.crm,...expired,value:'known'}}),'check','crm_stale');
  receipt(review({budget:{...evidence.budget,...expired}}),'check','check_balance');
  receipt(review({histories:[{...first,...expired},...others]}),'check','check_history');
});

test('pending and uncertain events take priority across accounts, even with protected CRM or successful history',()=>{
  const {review,evidence,event}=fixture();
  const [direct,sequence,other]=evidence.histories;
  other.events=[event(2,'available')];
  receipt(review(),'reuse','previous_result');
  direct.events=[event(0)];
  receipt(review(),'reuse','previous_result');
  for (const outcome of ['pending','uncertain']) {
    sequence.events=[event(1,outcome,'lusha')];
    receipt(review(),'hold','pending');
    receipt(review({crm:{...evidence.crm,value:'verified'}}),'hold','pending');
  }
  sequence.valid_until=time(-1);
  receipt(review(),'hold','pending');
});

test('Lemlist sourcing Lusha is prior spend risk, including duplicate delivery and the reverse route',()=>{
  const {review,evidence,event}=fixture();
  const previous=event(1,'attempted','lusha');
  evidence.histories[1].events=[previous,{...previous}];
  receipt(review(),'check','overlap');
  receipt(review(),'check','previous_attempt');
  for (const patch of [{outcome:'available'},{sourced_via:'apollo'},{occurred_at:time(-9)}]) {
    evidence.histories[1].events=[previous,{...previous,...patch}];
    assert.throws(()=>review(),reject);
  }
  evidence.histories[1].events=[event(1,'attempted','unknown')];
  receipt(review(),'check','overlap');
  const reverse=fixture({provider:'lemlist'});
  reverse.evidence.histories[2].events=[reverse.event(2,'attempted','lusha')];
  receipt(reverse.review(),'check','overlap');
});

test('suppression, identity and ownership hold even when a prior result exists',()=>{
  const {review,evidence,event}=fixture();
  evidence.histories[2].events=[event(2,'available')];
  for (const patch of [{suppression:'held'},{ownership:'disputed'},{identity:'uncertain'}])
    receipt(review(patch),'hold');
  for (const patch of [{suppression:'unknown'},{ownership:'unknown'}])
    receipt(review(patch),'check','check_restrictions');
});

test('check one proposed cap and one provider balance without borrowing from other accounts',()=>{
  const {expected,evidence,review}=fixture();
  const cost=patch=>review({budget:{...evidence.budget,...patch}});
  receipt(cost({remaining:1}),'check','over_balance');
  receipt(cost({remaining:null}),'check','check_balance');
  receipt(cost({credits:null}),'check','check_cost');
  receipt(cost({credits:3,remaining:10}),'check','over_limit');
  expected.maxCredits=null;
  receipt(review(),'check','check_limit');
  expected.maxCredits=0;
  receipt(cost({credits:0,remaining:0}),'approval_required');
  for (const credits of [-1,0.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>cost({credits}),reject);
});

test('require each independently selected grant, with exact target, provider route and workspace',()=>{
  const {review,evidence,expected,event}=fixture();
  const [first,...others]=evidence.histories;
  for (const patch of [{workspace_id:teams[1]},{operator_id:'other'},{company_id:'other'},
      {person_id:'other'},{field:'phone'},{provider:'apollo'},{account_id:'other'},
      {crm_workspace_id:'other'},{company_id:undefined},{person_id:undefined},{field:undefined}]) {
    assert.throws(()=>review(patch),reject);
    assert.throws(()=>review({crm:{...evidence.crm,...patch}}),reject);
    assert.throws(()=>review({budget:{...evidence.budget,...patch}}),reject);
    assert.throws(()=>review({histories:[{...first,...patch},...others]}),reject);
    assert.throws(()=>review({histories:[{...first,events:[{...event(0),...patch}]},...others]}),reject);
  }
  for (const patch of [{authorised:false},{authorised:undefined},{checked_at:time(2)},
      {valid_until:time(-3)},{name:'private-person'},{email:'private@example.test'},{token:'private-token'}]) {
    assert.throws(()=>review(patch),reject);
    assert.throws(()=>review({crm:{...evidence.crm,...patch}}),reject);
    assert.throws(()=>review({budget:{...evidence.budget,...patch}}),reject);
    assert.throws(()=>review({histories:[{...first,...patch},...others]}),reject);
  }
  for (const histories of [others,[first,first,...others],[{...first,events:[event(1)]},...others],
      [{...first,route:{...first.route,account_id:'foreign'}},...others]])
    assert.throws(()=>review({histories}),reject);
  for (const routes of [expected.routes.slice(1),[...expected.routes,first.route]])
    assert.throws(()=>reviewLookup({...expected,routes},evidence),reject);
});

test('a history cannot include evidence later than its capture, even within one millisecond',()=>{
  const {review,evidence,event}=fixture();
  const source=evidence.histories[0];
  const prefix=time(-3).slice(0,19);
  source.checked_at=prefix+'.123100Z';
  source.events=[{...event(0),occurred_at:source.checked_at}];
  receipt(review(),'check','previous_attempt');
  for (const digits of ['123101','1231001']) {
    source.events[0].occurred_at=prefix+'.'+digits+'Z';
    assert.throws(()=>review(),reject);
  }
  source.events=[];
  source.checked_at=time(-0.5);
  assert.throws(()=>review(),reject);
});

function combined(changes={},companyOnly=false) {
  const lookup=fixture(changes);
  const {workspace_id,operator_id,company_id,person_id,crm_workspace_id}=lookup.target;
  const buyer={workspace_id,operator_id,company_id,person_id,crm_workspace_id,role:'member',
    site_id:companyOnly ? null : '42',package_id:companyOnly ? null : 'private-package'};
  const observations=[['employment','employer'],['involvement','project_team'],['authority','tender']]
    .slice(0,companyOnly ? 1 : 3).map(([question,source])=>({
      ...buyer,question,source,observation_id:'private-'+question,answer:'yes',
      day:'2025-01-01',through:'2099-01-01',confidence:0.85,
    }));
  const evidence={...buyer,state:'checked',authorised:true,complete:true,decision:'approved',
    checked_at:time(-1),valid_until:time(10),holds:[],observations};
  const review=(patch={},source=lookup)=>reviewBuyerLookup(
    {buyer,lookup:source.expected},{buyer:{...evidence,...patch},lookup:source.evidence});
  return {lookup,observations,review,buyer,evidence};
}

test('only current, applicable buyer checks can progress to a separate spending decision',()=>{
  const {review,observations:[job,site,work]}=combined();
  receipt(review(),'check','check_project');
  receipt(review({observations:[]}), 'check','check_employment');
  receipt(review({observations:[job,work]}),'check','check_involvement');
  for (const through of [null,'2025-01-02'])
    receipt(review({observations:[job,site,{...work,through}]}),'check','check_authority');
  const manual=combined({workspace_id:teams[1],crm_workspace_id:null},true);
  receipt(manual.review(),'check','check_team');
  manual.lookup.expected.team_register_id=null;
  manual.lookup.evidence.team_register={...manual.lookup.target,state:'not_configured',register_id:null};
  const other=manual.review();
  receipt(other,'approval_required');
  assert.equal(other.buyer.checks.authority.state,'out_of_scope');
});

function projectLookup(crm=true) {
  const feed=demoRegister(crm?'alder':'birch','viewer');
  const workspace_id=feed.workspace=feed.shortlistProfile.workspace_id=teams[crm?0:1];
  const {lookup,buyer,evidence}=combined({workspace_id,crm_workspace_id:crm?'private-crm':null});
  buyer.role=evidence.role='viewer';
  for (const entry of evidence.observations) entry.role='viewer';
  if (!crm) {
    lookup.expected.team_register_id=null;
    lookup.evidence.team_register={...lookup.target,state:'not_configured',register_id:null};
  }
  const expected={buyer,lookup:lookup.expected}, snapshots={buyer:evidence,lookup:lookup.evidence};
  const options={offline_demo:false,staging_revision:'b'.repeat(40)};
  const calls=[];
  const run=alter=>reviewWorkspaceBuyerLookup({async callTool(request) {
    calls.push(request);
    const data={workspace_id,staging_revision:options.staging_revision,
      ...request.name==='get_workspace_context'?{role:'viewer',workspace_focus:feed.shortlistProfile.focus}
        :taskProjectContext(feed,request.arguments.site_ids)};
    alter?.(data,calls.length);
    return {content:[{type:'text',text:JSON.stringify(data)}]};
  }},expected,snapshots,options);
  return {feed,job:feed.projects[0],calls,run,expected,snapshots,options};
}

test('a linked buyer needs a current project check for either team and discloses no private inputs',async()=>{
  for (const crm of [true,false]) {
    const {run,calls}=projectLookup(crm);
    const result=await run();
    receipt(result,'approval_required');
    assert.deepEqual(calls.map(r=>r.name),['get_workspace_context','get_task_project_context','get_workspace_context']);
    assert.deepEqual(calls[1].arguments.site_ids,['42']);
    assert.doesNotMatch(JSON.stringify([calls,result]),/private-|lusha|apollo|lemlist|Alder|Birch|Greenbank|Northern|@/);
  }
});

test('other jobs, opt-outs and project history override a clean private review without attributing contact',async()=>{
  for (const crm of [true,false]) {
    const {job,run}=projectLookup(crm);
    const recipient_email='buyer@example.test';
    const input={projects:[job],history:{42:{marker_email:recipient_email.toUpperCase()}},tracking:{},
      leads:[{project_id:'inactive',recipient_email,status:'queued'}],communications:[],suppressions:[],ready:true};
    for (const reason of ['other_job','project_block']) {
      if (reason==='project_block') input.suppressions.push({email:recipient_email});
      job.Contact=contactIndex(input).get('42');
      const result=await run();
      receipt(result,'hold','buyer_hold');
      assert.ok(result.buyer.holds.includes(reason));
      assert.doesNotMatch(JSON.stringify(result),/inactive|suppression|example/);
    }
    job.Contact=contactIndex({...input,leads:[],suppressions:[]}).get('42');
    receipt(await run(),'approval_required');
  }
  for (const [patch,reason] of [
    [{queued:true},'contact_hold'],[{bounceReview:true},'project_bounce'],
    [{projectTasks:'open'},'contact_hold'],[{assignment:{status:'verify'}},'ownership'],
    [{last:{label:'Reply received',at:time(-3)}},'reply'],
  ]) {
    const {job,run}=projectLookup();
    Object.assign(job.Contact,patch);
    const result=await run();
    receipt(result,'hold','buyer_hold');
    assert.ok(result.buyer.holds.includes(reason));
  }
  for (const patch of [{SiteClosed:true},{Package:undefined},{Package:{quote_status:'returned'}}]) {
    const {job,run}=projectLookup();
    Object.assign(job,patch);
    receipt(await run(),'hold','buyer_hold');
  }
});

test('linked lookup rejects changed access, missing project evidence and changed selections',async()=>{
  for (const change of [
    data=>data.workspace_id=teams[1],data=>data.staging_revision='a'.repeat(40),
    data=>data.offline_demo=true,data=>data.contact_authorised=true,
    (data,n)=>{if(n===3)data.role='member'},
    data=>{if(data.workspace_focus)data.workspace_focus.crm='not_configured'},
    data=>{if(data.results)data.results[0].matched=false},
    data=>{if(data.results)data.results[0].site_id='43'},
    data=>{if(data.results)delete data.results[0].needs_review},
    data=>{if(data.results)delete data.task_context_digest},
    data=>data.captured_at=time(-0.5),data=>data.captured_at=null,
  ]) await assert.rejects(projectLookup().run(change),/Cannot verify/);
  const a=projectLookup();
  a.expected.buyer.person_id='private-other';
  await assert.rejects(a.run(),/Cannot verify/);
  assert.deepEqual(a.calls,[]);
  const b=projectLookup();
  await assert.rejects(b.run(()=>b.snapshots.buyer.holds.push('bounce')),/Cannot verify/);
});

test('linked lookup rechecks private buyer expiry after the final role read',async t=>{
  t.mock.timers.enable({apis:['Date'],now});
  const {run}=projectLookup();
  await assert.rejects(run((_,n)=>{if(n===3)t.mock.timers.tick(600000)}),/Cannot verify/);
});

test('a lone contrary finding keeps the lookup paused even without current validity',async()=>{
  for (const through of [null,'2025-01-02']) {
    const {lookup,observations:[job],review}=combined({},true);
    const observations=[{...job,answer:'no',through}];
    receipt(review({observations}),'hold','check_employment');
    lookup.evidence.crm.value='verified';
    const protectedField=review({observations});
    receipt(protectedField,'hold','protected');
    assert.equal(protectedField.buyer.checks.employment.state,'contradicted');
    assert.equal(protectedField.buyer.checks.employment.evidence[0].freshness,through?'expired':'unknown');
    for (const crm of [true,false]) {
      for (const question of ['employment','involvement','authority']) {
        const {run,snapshots}=projectLookup(crm);
        const finding=snapshots.buyer.observations.find(row=>row.question===question);
        finding.through=through;
        receipt(await run(),'check','check_'+question);
        finding.answer='no';
        const result=await run();
        receipt(result,'hold','check_'+question);
        assert.equal(result.buyer.checks[question].state,'contradicted');
      }
    }
  }
});

test('buyer restrictions and contrary evidence survive prior results and budget checks',()=>{
  const {lookup,observations:[job,site,work],review}=combined();
  receipt(review({decision:'investigate'}),'hold','investigation_open');
  for (const patch of [{decision:'rejected'},{holds:['bounce']},{complete:false}])
    receipt(review(patch),'hold','buyer_hold');
  const no={...work,answer:'no',observation_id:'different'};
  receipt(review({observations:[job,site,no]}),'hold','check_authority');
  lookup.evidence.budget.remaining=0;
  receipt(review(),'check','over_balance');
  lookup.evidence.crm.value='verified';
  receipt(review(),'reuse','protected');
  const held=review({observations:[job,site,work,no]});
  receipt(held,'hold','protected');
  assert.equal(held.buyer.checks.authority.state,'conflict');
  lookup.evidence.histories[1].events=[lookup.event(1,'uncertain')];
  receipt(review({holds:['reply']}),'hold','pending');
});

test('two individually valid reviews cannot combine different buyers, operators or accounts',()=>{
  const {review,lookup}=combined();
  for (const patch of [{workspace_id:teams[1]},{operator_id:'other'},{company_id:'other'},
    {person_id:'other'},{crm_workspace_id:'other'},{crm_workspace_id:null}])
    assert.throws(()=>review({},fixture(patch)),reject);
  lookup.evidence.valid_until=time(-0.5);
  assert.throws(()=>review(),reject);
});

test('a contractor without a CRM checks the selected team records before another reveal',()=>{
  const {target,evidence,expected,review,event}=fixture({workspace_id:teams[1],crm_workspace_id:null,field:'phone'});
  receipt(review(),'check','check_team');
  const register_id='private-team-register';
  expected.team_register_id=register_id;
  const record={...target,register_id,state:'checked',authorised:true,checked_at:time(-2),valid_until:time(3),value:'missing'};
  const check=(patch={})=>review({team_register:{...record,...patch}});
  receipt(check(),'approval_required');
  receipt(check({value:'verified'}),'reuse','team_protected');
  receipt(check({value:'known'}),'reuse','team_known');
  receipt(check({value:'conflict'}),'hold','team_conflict');
  receipt(check({value:'unknown'}),'check','check_team');
  receipt(check({valid_until:time(-1)}),'check','team_stale');
  receipt(check({value:'conflict',valid_until:time(-1)}),'hold','team_conflict');
  for (const state of ['denied','stale','missing','unknown','unavailable'])
    receipt(review({team_register:{...target,register_id,state}}),'check',
      state==='denied'?'team_denied':state==='stale'?'team_stale':'check_team');
  evidence.histories[0].events=[event(0,'pending')];
  receipt(check({value:'verified'}),'hold','pending');
  evidence.histories[0].events=[event(0,'available')];
  receipt(check({value:'conflict'}),'hold','team_conflict');
  receipt(check({value:'missing'}),'reuse','previous_result');
});

test('team register cannot be omitted, impersonated, or substituted for CRM access',()=>{
  const {expected,review,target}=fixture({crm_workspace_id:null});
  const register_id='private-team-register';
  const record={...target,register_id,state:'checked',authorised:true,checked_at:time(-2),valid_until:time(3),value:'missing'};
  const absent={...target,register_id:null,state:'not_configured'};
  assert.throws(()=>review({team_register:record}),reject);
  expected.team_register_id=register_id;
  assert.throws(()=>review(),reject);
  assert.throws(()=>review({team_register:absent}),reject);
  for(const patch of [{register_id:null},{register_id:'other'},{workspace_id:teams[1]},{operator_id:'other'},
    {company_id:'other'},{person_id:'other'},{field:'phone'},{account_id:'other'},{provider:'apollo'},
    {crm_workspace_id:'other'},{authorised:false},{checked_at:time(1)},{raw:'private-address'}])
    assert.throws(()=>review({team_register:{...record,...patch}}),reject);
  expected.team_register_id=null;
  assert.throws(()=>review({team_register:record}),reject);
  receipt(review({team_register:absent}),'approval_required');
  const connected=fixture();
  connected.expected.team_register_id=null;
  assert.throws(()=>connected.review({team_register:{...absent,crm_workspace_id:connected.target.crm_workspace_id}}),reject);
});
