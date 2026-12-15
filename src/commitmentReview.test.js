import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commitmentReview} from './commitmentReview.js';

const input={today:'2026-12-15',callback:{day:'2027-01-27'},taskDay:'2027-01-28',reviewDay:'2026-12-16'};
test('quote and task deadlines retain independent positions around a callback',()=>{
  const review=commitmentReview(input);
  assert.equal(review.state,'future');
  assert.equal(review.review_vs_callback,'earlier');
  assert.equal(review.task_vs_callback,'later');
  assert.equal(review.contact_authorised,false);
  assert.equal(commitmentReview({...input,reviewDay:'2027-01-27'}).review_vs_callback,'same_day');
  assert.equal(commitmentReview({...input,reviewDay:null}).review_vs_callback,null);
  assert.equal(commitmentReview({...input,callback:{window:'late January'}}).state,'window');
});
test('invalid or conflicting date evidence cannot produce an actionable order',()=>{
  for(const patch of [{taskDay:'2027-02-29'},{reviewDay:''},{callback:null},{today:'yesterday'},
      {callback:{day:'2026-11-31'}},{callback:{day:'2027-01-27',window:'February'}}]){
    const result=commitmentReview({...input,...patch});
    assert.equal(result.state,'check');
    assert.equal(result.task_vs_callback,null);
    assert.equal(result.review_vs_callback,null);
    assert.equal(result.contact_authorised,false);
  }
});
