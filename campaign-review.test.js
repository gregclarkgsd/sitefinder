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
  const snapshot = {...scope,state:'checked',provider_state:'paused',checked_at:time(-2),valid_until:time(15),
    manual_only:true,owner_verified:true,sender_verified:true,history_complete:true,stops_verified:true,
    holds:[],decisions};
  return {scope,snapshot,decisions,review:changes=>reviewCampaign(scope,{...snapshot,...changes})};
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
  const result=reviewCampaign(before,{...snapshot,...before,provider_state:'absent',decisions:decisions.slice(0,1)});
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
