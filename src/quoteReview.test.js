import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteReview} from './quoteReview.js';

const policy={workspace_id:'alder',calendar_days:1};
const input={workspace:'alder',policy,held:false,due:null,callback:null,submittedAt:'2026-10-24T23:30:00Z'};
test('a verified submission uses UK calendar days through a clock change and across leap day',()=>{
  assert.equal(quoteReview(input).day,'2026-10-26');
  assert.equal(quoteReview({...input,submittedAt:'2028-02-28T23:59:59Z'}).day,'2028-02-29');
  assert.equal(quoteReview({...input,workspace:'birch',policy:{workspace_id:'birch',calendar_days:10}}).day,'2026-11-04');
  assert.equal(quoteReview({...input,workspace:'birch'}).basis,'check_policy');
});
test('missing or invalid evidence never produces a routine review date',()=>{
  for(const override of [{held:undefined},{callback:undefined},{due:undefined},{due:'2026-02-30'},
    {callback:{day:'tomorrow'}},{submittedAt:'2026-02-30T12:00:00Z'},{submittedAt:'2026-02-28'},
    {policy:{...policy,calendar_days:Number.MAX_SAFE_INTEGER}},{policy:{...policy,calendar_days:0.1}}]) {
    const result=quoteReview({...input,...override});
    assert.equal(result.day,null);
    assert.equal(result.contact_authorised,false);
  }
});
