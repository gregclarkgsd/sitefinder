import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commitmentReview,callbackReviewDay,projectActionChecks} from './commitmentReview.js';
import {callbackCalendar} from './attemptReview.js';

test('callback calendars expire at the next local date across clock changes and fractional offsets',()=>{
  for (const [zone,start,until] of [
    ['Europe/London','2026-03-29T00:00:00Z','2026-03-29T23:00:00.000Z'],
    ['Europe/London','2026-10-24T23:00:00Z','2026-10-26T00:00:00.000Z'],
    ['Asia/Kathmandu','2026-12-31T18:14:00Z','2026-12-31T18:15:00.000Z'],
    ['Pacific/Marquesas','2026-11-11T09:00:00Z','2026-11-11T09:30:00.000Z'],
  ]) {
    const calendar=callbackCalendar(zone,Date.parse(start));
    assert.equal(calendar.refresh_at,until);
    assert.equal(callbackCalendar(zone,Date.parse(until)-1).day,calendar.day);
    assert.notEqual(callbackCalendar(zone,Date.parse(until)).day,calendar.day);
  }
  assert.equal(callbackCalendar(undefined).source,'register');
  assert.equal(callbackCalendar('Not/APlace'),null);
  assert.equal(callbackCalendar(null),null);
  assert.equal(callbackCalendar('UTC',NaN),null);
});

test('callback comparison preserves plain dates and translates only verified instants',()=>{
  const zone='America/Los_Angeles';
  assert.equal(callbackReviewDay('2026-12-15',zone),'2026-12-15');
  assert.equal(callbackReviewDay('2026-12-15T02:00:00Z',zone),'2026-12-14');
  assert.equal(callbackReviewDay('2026-12-14T18:00:00-08:00',zone),'2026-12-14');
  assert.equal(callbackReviewDay(null,zone),null);
  for(const bad of ['2026-02-29','2026-02-29T12:00:00Z','2026-12-15T02:00:00','2026'])
    assert.equal(callbackReviewDay(bad,zone),'');
});

const input={today:'2026-12-15',callback:{day:'2027-01-27'},taskDay:'2027-01-28',reviewDay:'2026-12-16'};
test('project actions use team days and keep unknown dates and unverified labels separate',()=>{
  const items=[{label:'Review follow-up',at:'2026-12-15T02:00:00Z'},
    {label:'Team action',at:'2026-12-15'},{label:'private-owner',at:'not-a-date'}];
  const zone='America/Los_Angeles';
  assert.deepEqual(projectActionChecks(items,zone,'2026-12-15'),[
    {label:'Review follow-up',day:'2026-12-14',position:'earlier'},
    {label:'Team action',day:'2026-12-15',position:'same_day'},
    {label:'Project action',day:null,position:null},
  ]);
  assert.equal(projectActionChecks(items,zone,'2026-12-13')[0].position,'later');
  for(const value of [null,'next week','2026-02-29'])
    assert.ok(projectActionChecks(items,zone,value).every(item=>item.position===null));
});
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
