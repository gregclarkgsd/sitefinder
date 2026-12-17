import test from 'node:test';
import assert from 'node:assert/strict';
import { supplyPlan } from './src/supplyPlan.js';
import { reviewSupply } from './mcp/supply-review.js';

const today='2028-02-29';
const delivery={from:'2028-03-10',through:'2028-03-13',basis:'written',lead_days:10};
const pack={checked:today,valid_through:today,state:'current',designer:'design-studio',installer:'installer',
  route:'installer',purchaser:'installer',delivery};
const plan=(patch={},verified=true)=>supplyPlan({...pack,...patch},verified,today);

test('a designer referral and a named installer cannot supply buying authority',()=>{
  const first=plan({installer:null,route:'unknown',purchaser:null,delivery:null});
  assert.equal(first.next,'installer');
  assert.equal(first.order_review,null);
  assert.equal(first.buyer_verified,false);
  assert.equal(plan({purchaser:null,route:'unknown'}).next,'purchaser');
  assert.equal(plan({},false).next,'authority');
  assert.equal(plan({purchaser:'design-studio'}).next,'mismatch');
  assert.equal(plan({route:'direct',installer:null,purchaser:'client'}).next,'delivery_review');
  assert.equal(plan({route:'direct',installer:null,purchaser:'client',delivery:null}).next,'delivery');
});

test('work back in calendar days across leap day and retain both ends of a delivery range',()=>{
  const result=plan();
  assert.deepEqual(result.order_review,{from:today,through:'2028-03-03',state:'today'});
  assert.equal(result.contact_authorised,false);
  assert.equal(result.order_authorised,false);
  const schedule=(patch)=>plan({delivery:{...delivery,...patch}}).order_review;
  assert.equal(schedule({lead_days:11}).state,'at_risk');
  assert.equal(schedule({lead_days:14}).state,'passed');
  assert.equal(schedule({lead_days:0}).state,'upcoming');
  assert.deepEqual(schedule({through:null}),{from:today,through:today,state:'today'});
  assert.equal(plan({delivery:{...delivery,from:'2027-12-31',through:null}}).next,'check_delivery');
  assert.equal(plan({},false).order_review.state,'today');
});

test('unreliable and coarse dates never produce order dates',()=>{
  for(const [patch,next] of [
    [{delivery:{...delivery,from:'2028-Q2',through:null}},'precision'],
    [{delivery:{...delivery,from:'2027-Q4',through:null}},'check_delivery'],
    [{delivery:{...delivery,basis:'estimate'}},'confirm'],
    [{delivery:{...delivery,lead_days:null}},'lead'],
    [{state:'disputed'},'disputed'],
    [{checked:'2028-02-28',valid_through:'2028-02-28'},'recheck'],
    [{valid_through:null},'recheck'],
  ]){
    const review=plan(patch);
    assert.equal(review.next,next);
    assert.equal(review.order_review,null);
  }
  for(const patch of [{state:'disputed'},{valid_through:null}])assert.equal(plan(patch).buyer_verified,false);
  for(const patch of [{finish:today},{checked:'2028-03-01'}, {designer:'a@example.com'},
    ...[{from:'2027-02-29'},{from:'2028-Q1'},{through:'2028-03-09'},{lead_days:-1},
      {lead_days:1.5},{basis:'completion'}].map(item=>({delivery:{...delivery,...item}}))])
    assert.throws(()=>plan(patch));
});

const target={workspace_id:'20000000-0000-4000-8000-000000000001',operator_id:'private-operator',
  site_id:'515',package_id:'private-insulation',role:'member',crm_workspace_id:null};
const scope={...target,company_id:'installer',person_id:'private-buyer'};
const grant={authorised:true,complete:true,checked_at:today+'T11:00:00Z',valid_until:today+'T13:00:00Z'};
const source={...target,...grant,pack};
const observations=['employment','involvement','authority'].map(question=>({...scope,
  observation_id:question,question,day:today,through:today,source:'project_team',confidence:null,answer:'yes'}));
const buyer={...scope,...grant,state:'checked',decision:'approved',observations,holds:[]};
const assess=(patch={})=>reviewSupply(target,source,scope,{...buyer,...patch});
const freeze=t=>t.mock.timers.enable({apis:['Date'],now:Date.parse(today+'T12:00:00Z')});

test('private supplier checks the actual buyer for this package without CRM or shared identifiers',t=>{
  freeze(t);
  const result=assess();
  assert.deepEqual(result,plan());
  assert.doesNotMatch(JSON.stringify(result),/private-|design-studio|20000000/);
  for(const patch of [{complete:false},{decision:'pending'},{holds:['objection']},{observations:observations.slice(0,2)},
    {observations:[...observations,{...observations[2],answer:'no',observation_id:'dispute'}]}])
    assert.equal(assess(patch).next,'authority');
  assert.equal(reviewSupply(target,source,null,null).next,'authority');
  const enquiry={...pack,installer:null,purchaser:null,route:'unknown',delivery:null};
  assert.equal(reviewSupply(target,{...source,pack:enquiry},null,null).next,'installer');
});

test('a different workspace, company, role, package or stale supply read invalidates the join',t=>{
  freeze(t);
  const fails=fn=>assert.throws(fn,e=>/Discard/.test(e.message) && !/private-|20000000/.test(e.message));
  for(const patch of [{workspace_id:'20000000-0000-4000-8000-000000000002'},{operator_id:'other'},
    {site_id:'516'},{role:'viewer'},{crm_workspace_id:'crm'},{package_id:'other'}]){
    fails(()=>reviewSupply(target,{...source,...patch},scope,buyer));
    fails(()=>reviewSupply(target,source,{...scope,...patch},{...buyer,...patch}));
  }
  for(const patch of [{complete:false},{authorised:false},{valid_until:today+'T12:00:00Z'},
    {checked_at:'2028-02-28T12:00:00Z'},{checked_at:today+'T12:00:01Z'}, {pack:{...pack,purchaser:'design-studio'}}])
    fails(()=>reviewSupply(target,{...source,...patch},scope,buyer));
  fails(()=>reviewSupply(target,source,scope,null));
  fails(()=>assess({company_id:'design-studio'}));
  fails(()=>assess({valid_until:today+'T12:00:00Z'}));
});
