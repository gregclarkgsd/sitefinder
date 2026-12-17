import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTenderIntake} from './mcp/tender-intake.js';

const teams = ['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const now = Date.now();
const time = delta => new Date(now+delta).toISOString();
const confirmed = id => ({state:'confirmed',id});
function fixture(workspace_id=teams[0]) {
  const binding = {workspace_id,board_id:'private-board',operator_id:'private-user',intake_owner_id:'private-owner'};
  const scope = {...binding,crm_configured:true};
  const ref = {...binding,project_id:'private-site',bidder_id:'private-bidder',package_id:'private-scope',invitation_id:'private-invite'};
  const original = {kind:'invitation',revision_id:'private-v1'};
  const message = {...ref,...original,message_id:'private-original'};
  const row = {...ref,tender:confirmed('private-t'),deal:confirmed('private-d'),folder:confirmed('private-f'),recorded:[original]};
  const board = {...binding,state:'checked',checked_at:time(-60000),valid_until:time(60000),rows:[row]};
  const run = (messages=[message],rows=[row])=>reviewTenderIntake(scope,messages,{...board,rows}).reviews;
  return {scope,message,row,board,run};
}

test('forwarded copies collapse, revisions and addenda retain the original confirmed tender',()=>{
  for (const team of teams) {
    const {run,message}=fixture(team);
    const revision={...message,message_id:'private-m2',kind:'revision',revision_id:'private-v2'};
    const addendum={...message,message_id:'private-m3',kind:'addendum',revision_id:'private-v3'};
    const batch=[message,{...message,message_id:'private-forward'},message,revision,addendum,
      {...revision,message_id:'private-revision-copy'}];
    const result=run(batch);
    assert.deepEqual(result,[
      {message_indices:[0,1,2],board_index:0,reasons:[]},
      {message_indices:[3,5],board_index:0,reasons:['review_revision']},
      {message_indices:[4],board_index:0,reasons:['review_addendum']},
    ]);
    assert.deepEqual(run(batch),result);
    assert.doesNotMatch(JSON.stringify(result),/private-|20000000/);
  }
});

test('delivery cannot confirm a board entry, folder or deal',()=>{
  const {run,row,scope,message,board}=fixture();
  const held = (rows,reason)=>assert.deepEqual(run([message],rows),[
    {message_indices:[0],board_index:null,reasons:[reason]}]);
  held([],'check_intake_owner');
  held([row,row],'ambiguous_tender');
  for(const field of ['deal','folder','tender']){
    for(const state of ['missing','unconfirmed','ambiguous'])
      held([{...row,[field]:{id:null,state}}],field+'_'+state);
    held([{...row,[field]:confirmed(null)}],field+'_missing');
  }
  const plain={...row,deal:{id:null,state:'not_configured'}};
  held([plain],'deal_not_configured');
  const noCrm={...scope,crm_configured:false};
  assert.equal(reviewTenderIntake(noCrm,[message],{...board,rows:[plain]}).reviews[0].board_index,0);
  assert.equal(reviewTenderIntake(noCrm,[message],board).reviews[0].board_index,null);
});

test('same project and invitation never merge bidders, packages, or re-tenders',()=>{
  const {run,message,row}=fixture();
  for(const field of ['bidder_id','package_id','invitation_id','project_id']){
    const other = {...row,[field]:'private-other',tender:confirmed('t2'),folder:confirmed('f2'),deal:confirmed('d2')};
    const second = {...message,[field]:'private-other',message_id:'private-second'};
    assert.deepEqual(run([message,second],[other,row]).map(r=>r.board_index),[1,0]);
    assert.equal(run([message],[other])[0].board_index,null);
    assert.equal(run([{...message,[field]:null}])[0].board_index,null);
    for(const link of ['tender','deal','folder']){
      const result=run([message,second],[row,{...other,[link]:row[link]}]);
      assert.deepEqual(result.map(r=>r.board_index),[null,null]);
      assert.ok(result.every(r=>r.reasons.includes(link+'_reused')));
    }
  }
});

test('conflicting message IDs and revision identities hold all affected comparisons',()=>{
  const {run,message,row}=fixture();
  const revision={...message,kind:'revision'};
  assert.deepEqual(run([message,revision])[0].reasons,['conflicting_revision']);
  assert.deepEqual(run([revision])[0].reasons,['conflicting_revision']);
  const conflict = run([message,{...message,revision_id:'other'}]);
  assert.ok(conflict.every(r=>r.board_index===null && r.reasons.includes('conflicting_message')));
  assert.equal(run([message],[{...row,recorded:[...row.recorded,...row.recorded]}])[0].board_index,null);
});

test('a later pack cannot hide a disputed earlier delivery or duplicate board version',()=>{
  const {run,message,row}=fixture();
  const issue={...message,revision_id:'r2',kind:'revision'};
  const next={...message,revision_id:'r3',kind:'addendum',message_id:'different'};
  for (const rows of [[next,message,issue],[issue,next,message]])
    assert.ok(run(rows).every(r=>r.board_index===null && r.reasons.includes('conflicting_message')));
  const duplicate={...row,recorded:[...row.recorded,...row.recorded]};
  assert.deepEqual(run([next],[duplicate]),[
    {message_indices:[0],board_index:null,reasons:['conflicting_revision']}]);
});

test('reject mismatched scopes and sensitive fields, withhold stale or unavailable board results',()=>{
  const {scope,message,row,board}=fixture();
  const compare = (patch={},notice=message)=>reviewTenderIntake(scope,[notice],{...board,...patch});
  for(const patch of [{workspace_id:teams[1]},{operator_id:'other'},{intake_owner_id:'other'},{board_id:'other'}]){
    assert.throws(()=>compare(patch),/Discard/);
    assert.throws(()=>compare({rows:[{...row,...patch}]}),/Discard/);
    assert.throws(()=>compare({},{...message,...patch}),/Discard/);
  }
  assert.throws(()=>compare({rows:[{...row,price:100}]}),/Discard/);
  assert.throws(()=>compare({},{...message,subject:'private'}),/Discard/);
  assert.throws(()=>compare({checked_at:time(50000)}),/Discard/);
  assert.throws(()=>compare({checked_at:'2026-02-30T00:00:00Z'}),/Discard/);
  assert.throws(()=>compare({checked_at:'2025-01-01T00:00:00.000002Z',valid_until:'2025-01-01T00:00:00.000001Z'}),/Discard/);
  assert.deepEqual(compare({valid_until:time(-1000)}).reviews[0].reasons,['board_stale']);
  for(const state of ['not_configured','denied','unavailable','incomplete','unknown','stale']){
    const review=reviewTenderIntake(scope,[message],{state}).reviews[0];
    assert.equal(review.board_index,null);
    assert.deepEqual(review.reasons,['board_'+state]);
  }
});
