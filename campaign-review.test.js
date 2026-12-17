import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCampaign} from './mcp/campaign-review.js';

const teams = ['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const stages = ['proposal','creation','audience','enrolment','launch'];
const now = Date.now();
const time = minutes => new Date(now + minutes * 60000).toISOString();
function fixture(workspace_id = teams[0]) {
  const proposal = {workspace_id,provider_workspace_id:'private-team',proposal_id:'private-plan',proposal_revision:'p1'};
  const audience = {campaign_id:'private-campaign',audience_revision:'a1'};
  const scope = {...proposal,...audience,operator_id:'private-operator'};
  const decisions = stages.map((stage,i)=>({
    ...proposal,...(i===1 && {campaign_id:scope.campaign_id}),...(i>=2 && audience),stage,decision_id:'private-'+i,reviewer_id:'private-reviewer',
    reviewer_verified:true,verdict:'approved',decided_at:time(-10),valid_until:time(30),
  }));
  const route={system:'campaign',account_id:scope.provider_workspace_id};
  const timing={checked_at:time(-1),valid_until:time(15)};
  const stop_scope={recipients:['private-buyer'],routes:[route]};
  const stop_history={...scope,...timing,events:[],readbacks:[{...scope,...route,...timing,
    recipient_id:'private-buyer',state:'clear',pending_steps:0,last_sent_at:null,history_complete:true}]};
  const snapshot = {...scope,state:'checked',provider_state:'paused',checked_at:time(-2),valid_until:time(15),
    stop_history,
    manual_only:true,owner_verified:true,sender_verified:true,history_complete:true,stops_verified:true,
    holds:[],decisions};
  const expected={...scope,stop_scope};
  return {scope:expected,snapshot,decisions,review:changes=>reviewCampaign(expected,{...snapshot,...changes})};
}

test('each review stands alone, including enrolment and launch, without granting contact',()=>{
  for (const team of teams) {
    const {review,decisions}=fixture(team);
    const result=review();
    assert.equal(result.contact_authorised,false);
    assert.deepEqual(result.holds,[]);
    assert.doesNotMatch(JSON.stringify(result),/private-|20000000/);
    for (const stage of stages) {
      const partial=review({decisions:decisions.filter(r=>r.stage!==stage)});
      assert.deepEqual(partial.holds,[stage+'_missing']);
      assert.equal(partial.decisions[stage],'missing');
      assert.equal(partial.contact_authorised,false);
    }
  }
});

test('a proposal can precede creation, and a running campaign cannot be treated as a draft',()=>{
  const {review,snapshot,scope,decisions}=fixture();
  const before={...scope,campaign_id:null,audience_revision:null};
  const result=reviewCampaign(before,{...snapshot,campaign_id:null,audience_revision:null,stop_history:undefined,
    provider_state:'absent',decisions:decisions.slice(0,1)});
  assert.equal(result.decisions.proposal,'recorded');
  assert.equal(result.decisions.creation,'missing');
  assert.throws(()=>review({decisions:[{...decisions[1],campaign_id:'another'}]}),/Discard/);
  const running=review({provider_state:'running'});
  assert.equal(running.provider_state,'running');
  assert.deepEqual(running.holds,['check_campaign_state']);
  assert.throws(()=>review({name:'draft',provider_state:'running'}),/Discard/);
  assert.deepEqual(review({provider_state:'draft',manual_only:false}).holds,['check_auto_launch']);
  assert.deepEqual(review({provider_state:'unknown'}).holds,['check_campaign_state']);
});

test('reject wrong workspace, campaign, identity, ambiguous decisions and invalid clocks',()=>{
  const {review,decisions}=fixture();
  for(const patch of [{workspace_id:teams[1]},{campaign_id:'other'},{provider_workspace_id:'other'},
      {operator_id:'other'},{proposal_id:'other'},{checked_at:time(1)},{valid_until:time(-5)},
      {decisions:[decisions[1],decisions[1]]},{holds:['unrecognised']},{holds:undefined}])
    assert.throws(()=>review(patch),/Discard/);
  for(const patch of [{workspace_id:teams[1]},{provider_workspace_id:'other'},{campaign_id:'other'},
    {proposal_id:'other'},{decision_id:decisions[0].decision_id},{decided_at:time(0)},{reviewer_id:''}])
    assert.throws(()=>review({decisions:[decisions[0],{...decisions[2],...patch}]}),/Discard/);
});

test('a changed audience, expired decision, unverified reviewer and revocation stay distinct',()=>{
  const {review,scope,decisions}=fixture();
  for(const state of ['not_configured','unavailable','denied','unknown','missing','stale','revoked']){
    const result=reviewCampaign(scope,{state});
    assert.equal(result.source,state);
    assert.equal(result.decisions,null);
    assert.equal(result.contact_authorised,false);
  }
  assert.deepEqual(review({valid_until:time(-1)}).source,'stale');
  assert.deepEqual(review({decisions:decisions.map((r,i)=>({...r,...[
    {valid_until:time(-1)},{reviewer_verified:false},{verdict:'held'},{verdict:'revoked'},{}
  ][i]}))}).decisions,{proposal:'stale',creation:'held',audience:'held',enrolment:'revoked',launch:'recorded'});
  for (const r of decisions) if(r.audience_revision)r.audience_revision='old';
  assert.deepEqual(review().holds,['audience_stale','enrolment_stale','launch_stale']);
  for (const r of decisions)r.proposal_revision='old';
  assert.deepEqual(review().holds,stages.map(s=>s+'_stale'));
});

test('holds survive complete approval records and do not disclose recipient details',()=>{
  const {review}=fixture();
  const holds=['objection','opt_out','reply','bounce','parallel_sequence','uncertain_send','leaver'];
  const result=review({holds,owner_verified:false,sender_verified:false,history_complete:false,stops_verified:false});
  assert.deepEqual(result.holds,[...holds,'check_owner','check_sender','unknown_history','check_stops']);
  assert.equal(result.contact_authorised,false);
  assert.throws(()=>review({email:'fixture@example.test'}),/Discard/);
});

test('receipt after capture within one millisecond is discarded',()=>{
  const {review,decisions}=fixture();
  const prefix=time(-2).slice(0,19);
  const read=digits=>review({checked_at:prefix+'.123100Z',
    decisions:[{...decisions[0],decided_at:prefix+'.'+digits+'Z'}]});
  assert.equal(read('123100').decisions.proposal,'recorded');
  assert.throws(()=>read('123900'),/Discard/);
  assert.throws(()=>read('1231001'),/Discard/);
});

function multiRoute() {
  const {scope,snapshot}=fixture();
  const {stop_scope,...binding}=scope;
  const routes=[...stop_scope.routes,{system:'mail',account_id:'private-mail'},{system:'crm',account_id:'private-crm'}];
  const recipients=['private-buyer','private-other-buyer'];
  const source=snapshot.stop_history;
  const optOut={...binding,recipient_id:recipients[0],event_id:'private-event',reason:'opt_out',occurred_at:time(-6)};
  const readbacks=recipients.flatMap((recipient_id,index)=>routes.map(route=>({
    ...source.readbacks[0],...route,recipient_id,state:index?'clear':'blocked',last_sent_at:time(-12),
  })));
  const expected={...binding,stop_scope:{routes,recipients}};
  const history={...source,events:[optOut],readbacks};
  const review=(changes={},patch={})=>reviewCampaign(expected,{...snapshot,stop_history:{...history,...changes},...patch});
  return {expected,history,review,snapshot,optOut,readbacks};
}

test('one opt-out across three routes remains held after every stop is confirmed, including replay',()=>{
  const {review,optOut}=multiRoute();
  for (const reason of ['opt_out','reply','bounce','leaver','objection','suppression','promised_callback','uncertain_send']) {
    const item={...optOut,reason};
    const result=review({events:[item,{...item}]});
    assert.deepEqual(result.stops,{state:'checked',issues:[],recipients:2,affected:1,stop_events:1,
      expected_readbacks:6,observed_readbacks:6});
    assert.ok(result.holds.includes(reason));
    assert.equal(result.decisions.launch,'recorded');
    assert.equal(result.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify(result),/private-|20000000|2026-/);
  }
});

test('a missing CRM stop, queued message or send after objection cannot be cleared by five approvals',()=>{
  const {review,readbacks,optOut}=multiRoute();
  for(const patch of [{state:'clear'},{state:'unknown'},{pending_steps:1},{pending_steps:null},
    {history_complete:false},{checked_at:time(-4)},{valid_until:time(-0.5)},{last_sent_at:time(-5)},
    {last_sent_at:optOut.occurred_at}]) {
    const result=review({readbacks:readbacks.map((r,i)=>i===2?{...r,...patch}:r)});
    assert.equal(result.stops.state,'unverified');
    assert.ok(result.holds.includes('check_stops'));
    assert.ok(result.holds.includes('opt_out'));
    if (patch.pending_steps) assert.ok(result.holds.includes('pending_approach'));
    if (patch.last_sent_at) assert.ok(result.holds.includes('send_after_stop'));
  }
  const absent=review({readbacks:readbacks.slice(1)});
  assert.equal(absent.stops.observed_readbacks,5);
  assert.equal(absent.stops.state,'unverified');
  assert.equal(review({checked_at:time(-7),events:[]}).stops.state,'unverified');
  assert.equal(review({}, {stop_history:undefined}).stops.state,'unverified');
  assert.equal(review({}, {stops_verified:false}).stops.state,'unverified');
});

test('reject cross-audience, foreign, ambiguous or contradictory receipts without echoing recipient data',()=>{
  const {review,readbacks,optOut,expected,snapshot,history}=multiRoute();
  const reject=error=>/Discard/.test(error.message) && !/private-/.test(error.message);
  for(const change of [{workspace_id:teams[1]},{operator_id:'other'},{provider_workspace_id:'other'},
    {campaign_id:'other'},{audience_revision:'old'},{proposal_revision:'old'},{proposal_id:'other'}]){
    assert.throws(()=>review(change),reject);
    assert.throws(()=>review({events:[{...optOut,...change}]}),reject);
    assert.throws(()=>review({readbacks:[{...readbacks[0],...change}]}),reject);
  }
  for(const patch of [{recipient_id:'other'},{account_id:'other'},{last_sent_at:time(5)},{checked_at:time(1)},
    {pending_steps:-1},{address:'private-mail'}])
    assert.throws(()=>review({readbacks:[{...readbacks[0],...patch}]}),reject);
  assert.throws(()=>review({readbacks:[...readbacks,readbacks[0]]}),reject);
  assert.throws(()=>review({events:[optOut,{...optOut,reason:'reply'}]}),reject);
  assert.throws(()=>review({events:[{...optOut,occurred_at:time(1)}]}),reject);
  const {routes,recipients}=expected.stop_scope;
  for(const stop_scope of [{routes:routes.slice(1),recipients},{routes:[...routes,routes[0]],recipients},
    {routes,recipients:[...recipients,recipients[0]]}])
    assert.throws(()=>reviewCampaign({...expected,stop_scope},{...snapshot,stop_history:history}),reject);
});

test('a second buyer blocked in one tool cannot disappear behind a different buyer’s checked opt-out',()=>{
  const {review,readbacks,history,expected,snapshot}=multiRoute();
  const result=review({readbacks:readbacks.map((r,i)=>i===4 ? {...r,state:'blocked'} :
    i===3 ? {...r,pending_steps:1} : r)});
  assert.equal(result.stops.affected,2);
  assert.equal(result.stops.state,'unverified');
  assert.deepEqual(result.stops.issues.sort(),['follow_up_pending','missing_event']);
  assert.ok(result.holds.includes('check_stops'));
  const {stop_scope,...binding}=expected;
  assert.throws(()=>reviewCampaign(binding,{...snapshot,stop_history:history}),/Discard/);
  const missing=review({}, {holds:['leaver','stale_evidence']});
  assert.deepEqual(missing.stops.issues.sort(),['missing_event','stale']);
  const unbound=review({events:[]});
  assert.ok(unbound.stops.issues.includes('missing_event'));
  assert.equal(unbound.stops.affected,1);
});

test('earliest active stop wins at microsecond precision even with multiple sources and a later event',()=>{
  const {review,readbacks,optOut}=multiRoute();
  const prefix=time(-7).slice(0,19);
  const reply={...optOut,event_id:'private-reply',reason:'reply',occurred_at:prefix+'.000200Z'};
  const reviewAt=micros=>review({events:[optOut,reply],readbacks:readbacks.map((r,i)=>
    i===0 ? {...r,last_sent_at:prefix+'.'+micros+'Z'} : r)});
  assert.equal(reviewAt('000199').stops.state,'checked');
  assert.ok(reviewAt('000200').holds.includes('send_after_stop'));
  assert.ok(reviewAt('000201').holds.includes('send_after_stop'));
  assert.equal(reviewAt('000201').stops.affected,1);
});

test('team campaign rules remain independent of recipient stops and recorded decisions',()=>{
  const {scope,snapshot}=fixture();
  const team={workspace_id:teams[0],channels:{phone:'owner_review',personal_email:'disabled',campaign:'disabled'}};
  for (const rule of ['disabled','unknown','owner_review','manager_review']){
    team.channels.campaign=rule;
    const status=reviewCampaign(scope,{...snapshot,holds:['opt_out']},team);
    assert.equal(status.campaign_review,rule);
    assert.equal(status.contact_authorised,false);
    assert.equal(status.decisions.launch,'recorded');
    assert.ok(status.holds.includes('opt_out') && status.holds.includes('campaign_'+rule));
    assert.deepEqual(reviewCampaign(scope,{state:'denied'},team).holds,['denied','campaign_'+rule]);
  }
  assert.throws(()=>reviewCampaign(scope,snapshot,{...team,workspace_id:teams[1]}));
  assert.throws(()=>reviewCampaign(scope,snapshot,{...team,channels:{...team.channels,campaign:'approved'}}));
});
