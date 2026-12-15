import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTenderBatches,reviewClientBid} from './mcp/tender-intake.js';
import {clientBidPlan} from './src/clientBid.js';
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

const facts={pack:'current',estimator:'mine',status:'pending',time_zone:'Europe/London',
  deadline:{day:'2026-12-15',time:'14:00',offset:'+00:00'},proposal:'decline',reason:'capacity'};

test('client bid compares the exact cutoff or keeps day precision in the declared time zone',()=>{
  const at=Date.parse('2026-12-15T13:00:00Z');
  const plan=patch=>clientBidPlan({...facts,...patch},at);
  assert.equal(plan({}).timing,'today');
  assert.equal(plan({deadline:{...facts.deadline,offset:'+01:00'}}).timing,'passed');
  assert.equal(plan({deadline:{...facts.deadline,offset:'+02:00'}}).state,'hold');
  assert.equal(plan({deadline:null}).timing,'unknown');
  assert.equal(plan({deadline:{day:'2026-12-15'}}).timing,'check_time');
  assert.equal(plan({deadline:{day:'2026-12-15'},time_zone:'Pacific/Auckland'}).timing,'passed');
  assert.equal(plan({deadline:{day:'2026-12-16'},time_zone:'Pacific/Auckland'}).timing,'check_time');
  assert.equal(plan({deadline:{day:'2026-12-16'}}).timing,'upcoming');
  for(const deadline of [{day:'2026-02-29'},{day:'2026-12-15',time:'12:00'},
    {...facts.deadline,offset:'-00:00'},{...facts.deadline,offset:'+14:30'},{...facts.deadline,time:'25:00'}])
    assert.equal(plan({deadline}).state,'hold');
});

test('client bid needs an owner and a reason, suppresses obsolete and duplicate work and never commits the decision',()=>{
  const plan=patch=>clientBidPlan({...facts,...patch},Date.parse('2026-12-15T12:00:00Z'));
  assert.equal(plan({}).state,'recommend_decline');
  assert.equal(plan({}).reason,'capacity');
  assert.equal(plan({}).recommendation,'Internal bid review · Recommend declining · Estimating or delivery capacity. Tender owner approval pending.');
  assert.equal(plan({proposal:'bid',reason:null}).state,'recommend_bid');
  for(const patch of [{estimator:'other'},{estimator:'unknown'},{estimator:'unassigned'},
    {pack:'changed'},{pack:'unconfirmed'},{status:'unknown'},{reason:null},{reason:'private-text'},
    {proposal:'bid'},{time_zone:'unknown'},{proposal:'unverified'}]){
    const result=plan(patch);
    assert.equal(result.state,'hold');
    assert.equal(result.reason,null);
    assert.equal(result.recommendation,null);
    assert.doesNotMatch(JSON.stringify(result),/private-text/);
  }
  for(const status of ['pricing','submitted','declined','withdrawn']){
    const result=plan({status});
    assert.equal(result.state,'existing');
    assert.equal(result.reason,null);
    assert.equal(result.contact_authorised,false);
    assert.equal(result.decision_authorised,false);
  }
});

test('a private client invitation reuses one recorded pack with or without CRM and a forwarded copy',()=>{
  for(const crm of [true,false]){
    const {input,expected,history,board,row,message,routes,binding,run}=fixture(crm);
    const bid={kind:'invitation',revision_id:message.revision_id,estimator_id:binding.operator_id,
      status:'pending',deadline:{day:'2099-01-05'}};
    const source={...board,rows:[{...row,client_bid:bid}]};
    const incoming={...input,rows:[message,{...message,message_id:'forward',route:routes[2]}]};
    const {route,message_id,observed_at,...keys}=message;
    const request={...keys,time_zone:'Europe/Dublin',proposal:'decline',reason:'terms'};
    const review=(patch={},current=source,arrivals=incoming,prior=history)=>
      reviewClientBid(expected,arrivals,current,prior,{...request,...patch});
    const result=review();
    assert.equal(result.state,'recommend_decline');
    assert.equal(result.reason,'terms');
    assert.equal(result.timing,'upcoming');
    assert.equal(result.contact_authorised,false);
    assert.equal(result.decision_authorised,false);
    assert.doesNotMatch(JSON.stringify(result),/private-|20000000|message_id|tender_id/);
    assert.doesNotMatch(JSON.stringify(run(incoming,source)),/2099|estimator_id|decline/);
    for(const field of ['workspace_id','role','board_id','intake_owner_id','operator_id','project_id',
      'bidder_id','package_id','invitation_id','revision_id','kind','crm_workspace_id'])
      assert.throws(()=>review({[field]:'wrong'}),reject);
    for(const patch of [{estimator_id:'other'},{estimator_id:null}])
      assert.equal(review({},{...board,rows:[{...row,client_bid:{...bid,...patch}}]}).state,'hold');
    for(const patch of [{revision_id:'r2'},{kind:'revision'},{price:9000}] )
      assert.throws(()=>review({},{...board,rows:[{...row,client_bid:{...bid,...patch}}]}),reject);
    for(const blocked of [board,{...source,valid_until:time(-1)},{...source,rows:[...source.rows,...source.rows]},
      {...source,rows:[{...source.rows[0],recorded:[]}]},{...binding,state:'denied'}])
      assert.throws(()=>review({},blocked),reject);
    assert.throws(()=>review({},source,incoming,{...binding,state:'unavailable'}),reject);
    const change={...message,revision_id:'r2',kind:'addendum',message_id:'new'};
    assert.throws(()=>review({},source,{...incoming,rows:[change,message]}),reject);
    assert.throws(()=>review({},source,incoming,{...history,rows:[
      ...history.rows,{...change,recorded:null}]}),reject);
    const existing={...source,rows:[{...source.rows[0],client_bid:{...bid,status:'declined'}}]};
    assert.equal(review({},existing).state,'existing');
    assert.equal(review({},existing).recommendation,null);
    assert.throws(()=>review({},source,{...incoming,rows:[{...message,bidder_id:null},message]}),reject);
  }
});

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

test('disputed earlier deliveries stop a later pack and its bid without blocking a separate bidder',()=>{
  for(const crm of [true,false]) {
    const {input,expected,board,history,prior,row,message,routes,binding,run}=fixture(crm);
    const issue={kind:'revision',revision_id:'private-r2'};
    const addendum={kind:'addendum',revision_id:'private-a3'};
    const earlier={...prior,...issue,recorded:null};
    const arrival={...message,...addendum,message_id:'private-new'};
    const bid={...addendum,deadline:{day:'2099-02-02'},status:'pending',estimator_id:binding.operator_id};
    const record={...row,recorded:[...row.recorded,issue,addendum],client_bid:bid};
    const other={...row,bidder_id:'rival',tender:link('other-t'),folder:link('other-f'),
      deal:crm?link('other-d'):row.deal};
    const incoming={...input,rows:[arrival,{...message,bidder_id:'rival',message_id:'private-other'}]};
    const source={...board,rows:[record,other]};
    const {route,message_id,observed_at,...keys}=arrival;
    const decide=archive=>reviewClientBid(expected,incoming,source,archive,
      {...keys,time_zone:'Europe/London',proposal:'bid',reason:null});
    const clean={...history,rows:[prior,{...earlier,route:routes[1]}]};
    assert.equal(decide(clean).state,'recommend_bid');
    for (const [entry,reason] of [[earlier,'conflicting_message'],
      [{...earlier,message_id:'private-other-copy',kind:'addendum'},'conflicting_revision']]) {
      for(const rows of [[prior,entry],[entry,prior]]) {
        const archive={...history,rows};
        const [held,clear]=run(incoming,source,archive).reviews;
        assert.equal(held.state,'hold');
        assert.ok(held.reasons.includes(reason));
        assert.equal(held.board_index,null);
        assert.match(held.detail,/earlier packs/);
        assert.equal(clear.state,'recorded');
        assert.equal(clear.board_index,1);
        assert.throws(()=>decide(archive),reject);
      }
    }
  }
});

test('an ambiguous delivery holds both invitations while unavailable history stays unknown',()=>{
  const {input,binding,message,board,row,run}=fixture();
  const rival={...message,bidder_id:'rival'};
  const other={...row,bidder_id:'rival',tender:link('other-t'),folder:link('other-f'),deal:link('other-d')};
  const revisions=[message,rival].map((m,i)=>({...m,kind:'revision',revision_id:'r2',message_id:'new-'+i}));
  const current={...board,rows:[row,other]};
  for(const rows of [[message,rival,...revisions],[...revisions,rival,message]]) {
    const result=run({...input,rows},current,{...binding,state:'unavailable'});
    assert.equal(result.reviews.length,4);
    for (const review of result.reviews) {
      assert.equal(review.history,'unknown');
      assert.equal(review.state,'hold');
      assert.ok(review.reasons.includes('conflicting_message'));
      assert.ok(review.reasons.includes('history_unavailable'));
    }
  }
});
