import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTenderBatches} from './mcp/tender-intake.js';
import {intakeAdvice} from './src/intakeAdvice.js';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const now=Date.now();
const time=seconds=>new Date(now+seconds*1000).toISOString();
const link=id=>({id,state:'confirmed'});
const reject=e=>/Discard/.test(e.message) && !/private-|20000000/.test(e.message);

function fixture(withCrm=true){
  const routes=[{source:'outlook',account_id:'private-estimating'},
    {source:'gmail',account_id:'private-personal'},{source:'portal',account_id:'private-inbox'}];
  const binding={workspace_id:teams[withCrm?0:1],board_id:'private-board',operator_id:'private-operator',
    intake_owner_id:'private-owner',role:'member',crm_workspace_id:withCrm?'private-crm':null};
  const expected={...binding,routes};
  const grant={...binding,state:'checked',authorised:true,checked_at:time(-10),valid_until:time(600)};
  // An off-register enquiry can carry a canonical project ID from the tender board.
  const scope={...binding,project_id:'private-off-register',bidder_id:'private-bidder',
    package_id:'private-fitout',invitation_id:'private-round'};
  const pack={kind:'invitation',revision_id:'private-r1'};
  const message={...scope,...pack,route:routes[0],message_id:'private-msg',observed_at:time(-30)};
  const recorded={at:time(-120),tender_id:'private-t',folder_id:'private-f',deal_id:withCrm?'private-d':null};
  const prior={...message,observed_at:time(-180),recorded};
  const row={...scope,tender:link(recorded.tender_id),folder:link(recorded.folder_id),
    deal:withCrm?link(recorded.deal_id):{state:'not_configured',id:null},recorded:[pack]};
  const board={...grant,rows:[row]};
  const input={...grant,rows:[message]};
  const history={...grant,routes:[...routes].reverse(),rows:[prior]};
  const run=(incoming=input,current=board,archive=history,target=expected)=>{
    const result=reviewTenderBatches(target,incoming,current,archive);
    assert.doesNotMatch(JSON.stringify(result),/private-|20000000|account_id|board_id|message_id|observed_at/);
    for(const field of ['contact','creation','forwarding','logging']) assert.equal(result[field+'_authorised'],false);
    assert.ok(result.reviews.every(r=>r.state!=='hold' || r.board_index===null));
    return result;
  };
  return {routes,binding,expected,grant,message,prior,row,board,input,history,run};
}

test('recheck the same invitation across runs, forwarded accounts and a reordered board, with and without CRM',()=>{
  for(const crm of [true,false]) {
    const {routes,message,prior,row,board,input,run}=fixture(crm);
    const copy={...message,message_id:'private-forward',route:routes[1]};
    const revision={...copy,kind:'revision',revision_id:'private-r2',message_id:'private-revision'};
    const extra={...copy,kind:'addendum',revision_id:'private-a',message_id:'private-extra'};
    const other={...row,bidder_id:'rival',tender:link('another'),folder:link('another'),deal:crm?link('another'):row.deal};
    const rows=[message,copy,revision,extra,{...revision,route:routes[2]}];
    const review=run({...input,rows},{...board,rows:[other,row]});
    assert.deepEqual(review.reviews.map(r=>[r.message_indices,r.board_index,r.history,r.state,r.reasons]),[
      [[0,1],1,'recorded','recorded',[]],[[2,4],1,'none','review',['review_revision']],
      [[3],1,'none','review',['review_addendum']]]);
    assert.deepEqual(run({...input,rows},{...board,rows:[other,row]}),review);
    const recorded=[...row.recorded,{kind:revision.kind,revision_id:revision.revision_id}];
    const current={...board,rows:[{...row,recorded}]};
    const history={...board,routes,rows:[prior,{...revision,recorded:{...prior.recorded,at:time(-20)}}]};
    assert.equal(run({...input,rows:[revision]},current,history).reviews[0].state,'recorded');
    assert.equal(run().reviews[0].board_index,0);
  }
});

test('a previously delivered copy or unconfirmed handoff cannot substitute for recording the pack',()=>{
  const {input,history,board,prior,message,row,run}=fixture();
  const seen={...history,rows:[{...prior,recorded:null}]};
  const empty={...board,rows:[{...row,recorded:[]}]};
  assert.equal(run(input,board,seen).reviews[0].state,'recorded');
  const earlier=run(input,empty,seen).reviews[0];
  assert.equal(earlier.state,'hold');
  assert.equal(earlier.history,'seen');
  assert.deepEqual(earlier.reasons,['check_intake_owner']);
  assert.equal(run(input,empty,{...history,rows:[]}).reviews[0].state,'review');
  assert.equal(run(input,{...board,rows:[]},seen).reviews[0].state,'hold');
  assert.equal(run(input,{...board,rows:[row,row]}).reviews[0].state,'hold');
  for (const field of ['project_id','bidder_id','package_id','invitation_id']) {
    const review=run({...input,rows:[{...message,[field]:null}]}).reviews[0];
    assert.equal(review.state,'hold');
    assert.ok(review.reasons.includes('verify_invitation_scope'));
  }
});

test('missing prior versions, conflicting types, link changes and reassigned IDs hold a new addendum',()=>{
  const {message,input,prior,board,history,row,run}=fixture();
  const add={...message,kind:'addendum',revision_id:'r2',message_id:'new'};
  const inspect=(changed,old=history)=>run({...input,rows:[add]},{...board,rows:[changed]},old).reviews[0];
  for(const recorded of [[],[...row.recorded,...row.recorded],[{...row.recorded[0],kind:'revision'}]])
    assert.ok(inspect({...row,recorded}).reasons.includes('recorded_pack_missing'));
  for (const field of ['tender','folder','deal']) {
    assert.ok(inspect({...row,[field]:link('replacement')}).reasons.includes('intake_links_changed'));
    const reassigned={...prior,invitation_id:'other-round',message_id:'old'};
    assert.ok(inspect(row,{...history,rows:[reassigned]}).reasons.includes('intake_links_changed'));
    assert.equal(inspect(row,{...history,rows:[prior,{...prior,recorded:{...prior.recorded,[field+'_id']:'other'}}]}).state,'hold');
  }
  assert.equal(inspect({...row,folder:{state:'missing',id:null}}).state,'hold');
});

test('canonical IDs are scoped by account while historical collisions hold all later copies in either order',()=>{
  const {prior,input,history,message,run,routes}=fixture();
  const second={...prior,kind:'revision',revision_id:'v2',recorded:null};
  const copy={...message,message_id:'new-id'};
  const revision={...copy,kind:'revision',revision_id:'v2',message_id:'new-revision'};
  const incoming={...input,rows:[copy,revision]};
  for(const rows of [[prior,second],[second,prior]]) {
    const result=run(incoming,undefined,{...history,rows});
    assert.ok(result.reviews.every(r=>r.state==='hold' && r.reasons.includes('conflicting_message')));
  }
  const collision=run(incoming,undefined,{...history,rows:[prior,{...second,revision_id:prior.revision_id,message_id:'diff'}]});
  assert.ok(collision.reviews[0].reasons.includes('conflicting_revision'));
  const different=run({...input,rows:[{...revision,message_id:prior.message_id,route:routes[1]}]});
  assert.equal(different.reviews[0].state,'review');
  assert.equal(run({...input,rows:[{...revision,message_id:prior.message_id}]}).reviews[0].state,'hold');
});

test('check every source, account inventory, role, owner, expiry and scope before returning a private comparison',()=>{
  const {expected,input,board,history,binding,run,routes}=fixture();
  for (const patch of [{workspace_id:teams[1]},{role:'admin'},{operator_id:'other'},{intake_owner_id:'other'},
    {board_id:'other'},{crm_workspace_id:null},{authorised:false},{checked_at:time(20)},{secret:'private-raw'}]) {
    for(const [i,source] of [input,board,history].entries()) {
      const args=[input,board,history];
      args[i]={...source,...patch};
      assert.throws(()=>run(...args),reject);
      args[i]={...source,rows:[{...source.rows[0],...patch}]};
      assert.throws(()=>run(...args),reject);
    }
  }
  for(const state of ['stale','incomplete','unknown','unavailable','denied','not_configured']){
    const missing={...binding,state};
    assert.equal(run(input,missing).reviews[0].state,'hold');
    assert.equal(run(input,board,missing).reviews[0].state,'hold');
  }
  for(const patch of [{checked_at:time(-11)},{valid_until:time(-1)}]) {
    assert.equal(run(input,{...board,...patch}).board_state,'stale');
    assert.equal(run(input,board,{...history,...patch}).history_state,'stale');
  }
  assert.throws(()=>run({...input,valid_until:time(-1)}),reject);
  for(const list of [routes.slice(1),[...routes,routes[0]],[...routes,{source:'portal',account_id:'other'}]])
    assert.throws(()=>run(input,board,{...history,routes:list}),reject);
  assert.throws(()=>run(input,board,history,{...expected,routes:[...routes,...routes]}),reject);
  for(const patch of [{route:{source:'portal',account_id:'other'}},{observed_at:time(-5)},{body:'private'}]){
    assert.throws(()=>run({...input,rows:[{...input.rows[0],...patch}]}),reject);
    assert.throws(()=>run(input,board,{...history,rows:[{...history.rows[0],...patch}]}),reject);
  }
});

test('manual review keeps missing, disputed and changed evidence separate from confirmed reuse',()=>{
  const clear={kind:'revision',scope:'matched',board:'recorded',links:'confirmed',history:'none'};
  assert.equal(intakeAdvice(clear).state,'recorded');
  for (const patch of [{links:'missing'},{scope:'different'},{board:'absent',history:'recorded'},
    {history:'conflict'},{links:'changed'},...Object.keys(clear).map(k=>({[k]:'unknown'}))])
    assert.equal(intakeAdvice({...clear,...patch}).state,'hold');
});

test('conflicting recorded kinds hold later addenda regardless of the order of prior records',()=>{
  const {prior,input,history,message,run}=fixture();
  const other={...prior,kind:'revision',message_id:'different'};
  const incoming={...input,rows:[{...message,kind:'addendum',revision_id:'next',message_id:'new'}]};
  const results=[[prior,other],[other,prior]].map(rows=>run(incoming,undefined,{...history,rows}).reviews[0]);
  assert.deepEqual(results.map(r=>r.state),['hold','hold']);
  assert.deepEqual(results[0].reasons,results[1].reasons);
});

test('a missing board link cannot take ownership of a literal opaque ID',()=>{
  const {prior,input,history,board,row,run}=fixture();
  const original={...row,folder:link('null')};
  const unrelated={...row,invitation_id:'other',folder:{id:null,state:'missing'},deal:link('d2'),tender:link('t2')};
  const read={...history,rows:[{...prior,recorded:{...prior.recorded,folder_id:'null'}}]};
  assert.equal(run(input,{...board,rows:[original,unrelated]},read).reviews[0].state,'recorded');
});
