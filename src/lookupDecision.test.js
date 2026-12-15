import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupDecision } from './lookupDecision.js';

const plan={field:'email',provider:'lusha',identity:'confirmed',restrictions:'checked',
  history:'clear',crm:'missing',credits:1,maxCredits:2,remaining:10,overlap:false};

test('recorded email evidence does not prove a provider attempt or a charge',()=>{
  const review=lookupDecision({...plan,history:'recorded'});
  assert.equal(review.state,'check');
  assert.deepEqual(review.reasons,['check_recorded']);
  assert.equal(review.lookup_authorised,false);
  assert.deepEqual(lookupDecision({...plan,history:'attempted'}).reasons,['previous_attempt']);
  assert.deepEqual(lookupDecision({...plan,history:'pending',crm:'verified'}).reasons,['pending']);
});
test('omitted facts and unsafe numbers cannot pass the lookup review',()=>{
  for(const field of Object.keys(plan))
    assert.notEqual(lookupDecision({...plan,[field]:undefined}).state,'approval_required',field);
  for (const field of ['credits','maxCredits','remaining'])
    for (const amount of [NaN,Number.MAX_SAFE_INTEGER+1,-1,0.01,'1'])
      assert.notEqual(lookupDecision({...plan,[field]:amount}).state,'approval_required',field);
  assert.deepEqual(lookupDecision({...plan,credits:0,remaining:0,maxCredits:0}),{
    state:'approval_required',reasons:[],lookup_authorised:false,field_change_authorised:false,contact_authorised:false,
  });
});
