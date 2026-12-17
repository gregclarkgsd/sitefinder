import test from 'node:test';
import assert from 'node:assert/strict';
import { compareTenders } from './tenderReview.js';

const bid={bidder:'Crown Works',trade:'Groundworks',reference:'Q4 R1',
  status:'received',day:'2026-12-09',outcome:'unknown'};
const notice={company:'Barton Civil',source:'client_notice',day:'2026-12-01'};
const input={listedAward:null,award:notice,today:'2026-12-15',rows:[
  bid,{...bid,bidder:'Barton Civil',status:'submitted'},
  {...bid,bidder:'Barton Civil',trade:'Drainage',status:'pricing'}]};

test('one project can have competing bidders, separate packages, revision history and no package decision',()=>{
  const result=compareTenders(input);
  assert.equal(result.main,'notice');
  assert.equal(result.award_name,'Barton Civil');
  assert.deepEqual(result.rows.map(r=>[r.comparison,r.outcome,r.status]),[
    ['different','unknown','received'],['same','unknown','submitted'],['same','unknown','pricing']]);
  assert.equal(result.contact_authorised,false);
  result.rows[0].reference='changed';
  assert.equal(bid.reference,'Q4 R1');
});
test('award checks point to existing submissions and separate the trades without copying bids',()=>{
  const follow=rows=>compareTenders({...input,rows}).award_follow_up;
  const [other,winner,second]=input.rows;
  const current=follow([other,winner,second,{...other,bidder:'Another'}]);
  assert.deepEqual(current.map(r=>[r.trade,r.state]),[['Groundworks','submitted'],['Drainage','pricing']]);
  assert.doesNotMatch(JSON.stringify(current),/Crown|Another|Q4 R1|2026-12-09/);
  assert.equal(follow([other,second])[0].state,'check_invitation');
  assert.equal(follow([other,{...winner,bidder:'  BARTON   Civil',trade:'GROUNDWORKS'}])[0].state,'submitted');
  assert.equal(follow([other,{...winner,outcome:'confirmed_lost'}])[0].state,'decision');
  assert.equal(follow([other,{...winner,outcome:'disputed'}])[0].state,'decision');
  assert.equal(follow([other,{...other,bidder:'Second',outcome:'confirmed_won'}])[0].state,'decision');
  assert.equal(follow([other,winner,{...winner,reference:'R2'}])[0].state,'reconcile');
  const identical=compareTenders({...input,rows:[winner,winner]},['secret-1','secret-2']);
  assert.equal(identical.award_follow_up[0].state,'reconcile');
  assert.doesNotMatch(JSON.stringify(identical),/secret-/);
  const issued={...winner,round:'ITT 7',status:'received',submitted_day:'2026-12-01'};
  const currentBid={...issued,reference:'Q4 R2',replaces:issued.reference,submitted_day:'2026-12-03'};
  assert.equal(follow([currentBid,issued])[0].state,'submitted');
  assert.equal(follow([currentBid,{...issued,receipt_day:'2026-12-04'}])[0].state,'reconcile');
});
test('unconfirmed appointment, conflicting award names and missing decisions never settle an award',()=>{
  for (const [listedAward,award,main] of [
    [null,null,'unknown'],[null,{...notice,source:'report'},'reported'],['Other',notice,'conflict'],
    ['Other',{...notice,source:'report'},'conflict']]){
    const result=compareTenders({...input,listedAward,award});
    assert.equal(result.main,main);
    assert.equal(result.award_name,null);
    assert.deepEqual(result.award_follow_up,[]);
    assert.ok(result.rows.every(r=>r.comparison==='unresolved' && r.outcome==='unknown'));
  }
  const same=compareTenders({...input,listedAward:' BARTON   Civil '});
  assert.equal(same.main,'notice');
  assert.equal(same.award_name,notice.company);
});
test('opposed decisions on revisions stay visible only for their bidder and scope',()=>{
  const result=compareTenders({...input,rows:[
    {...bid,outcome:'confirmed_won'},{...bid,reference:'R2',outcome:'confirmed_lost'},
    {...bid,trade:'Drainage'},{...bid,bidder:'Another'},{...bid,trade:'Roads',outcome:'disputed'},
    {...bid,bidder:'New',outcome:'reported'},
  ]});
  assert.deepEqual(result.rows.map(r=>r.check_outcome),[true,true,false,false,true,true]);
  assert.deepEqual(result.rows.map(r=>r.outcome),['confirmed_won','confirmed_lost','unknown','unknown','disputed','reported']);
});
test('reject duplicate revisions, malformed evidence, future dates, private fields and prices',()=>{
  for (const patch of [{rows:[]},{rows:[bid,{...bid,reference:'q4   r1',bidder:'CROWN Works',status:'submitted'}]},
    {award:{...notice,day:'2027-01-01'}},{award:{...notice,source:'guessed'}},{client:'private'},
    ...[{day:'2026-02-30'},{day:'2026-12-16'},{price:5000},{reference:'private@example.test'},
      {outcome:'won'},{bidder:'   '},{status:'emailed'}].map(change=>({rows:[{...bid,...change}]}))])
    assert.throws(()=>compareTenders({...input,...patch}),/Cannot verify/);
});

test('two private invitations with identical labels and references remain independent',()=>{
  const rows=[{...bid,outcome:'confirmed_won'},{...bid,outcome:'confirmed_lost'}];
  const result=compareTenders({...input,rows},['first','second']);
  assert.deepEqual(result.rows.map(r=>r.check_outcome),[false,false]);
  assert.doesNotMatch(JSON.stringify(result),/first|second/);
  assert.throws(()=>compareTenders({...input,rows},['first']),/Cannot verify/);
});

const original={...bid,round:'ITT 21',submitted_day:'2026-12-01',receipt_day:'2026-12-08'};
const revised={...bid,round:'ITT 21',reference:'Q4 R2',status:'submitted',
  submitted_day:'2026-12-05',replaces:original.reference};

const buying={from:'2027-Q1',basis:'team_estimate'};
const trade_start={quarter:'2027-Q2',basis:'programme'};
const schedule={return_by:'2026-12-03',buying,trade_start};
const compareTiming=(fields,today=input.today)=>compareTenders({...input,today,rows:[{...original,...fields}]}).rows[0];

test('private tender timing separates return, buying and trade start with original evidence precision',()=>{
  const current=compareTiming(schedule,'2027-03-31');
  assert.equal(current.timing.return_state,'submitted');
  assert.equal(current.timing.buying_state,'current');
  assert.deepEqual(current.buying,buying);
  assert.deepEqual(current.trade_start,trade_start);
  assert.equal(current.outcome,'unknown');
  assert.equal(compareTiming(schedule,'2026-12-31').timing.buying_state,'upcoming');
  assert.equal(compareTiming(schedule,'2027-01-01').timing.buying_state,'current');
  assert.equal(compareTiming(schedule,'2027-04-01').timing.buying_state,'passed');
  assert.equal(compareTiming({trade_start}).timing.buying_state,'unknown');
  assert.equal(compareTiming({trade_start}).timing.return_state,'unknown');
  assert.equal(compareTiming({}).timing,undefined);
  const span={basis:'buyer_report',from:'2026-12-15',through:'2027-01-05'};
  for(const today of ['2026-12-15','2027-01-05'])
    assert.equal(compareTiming({buying:span},today).timing.buying_state,'current');
  assert.equal(compareTiming({buying:{from:span.from,basis:'buyer_written'}},'2026-12-16').timing.buying_state,'passed');
});

test('date checks flag possible changes without inventing lateness, a revised deadline or a package decision',()=>{
  const timing=changes=>compareTiming({...schedule,...changes}).timing;
  const pricing={status:'pricing',receipt_day:undefined,submitted_day:undefined};
  for(const [return_by,expected] of [['2026-12-14','passed'],['2026-12-15','today'],['2026-12-16','upcoming']])
    assert.equal(timing({...pricing,return_by}).return_state,expected);
  assert.equal(timing({submitted_day:undefined}).return_state,'check_submission');
  assert.equal(timing({submitted_day:'2026-12-04'}).return_state,'check_extension');
  assert.equal(timing({return_by:'2027-04-01'}).return_after_buying,true);
  assert.equal(timing({return_by:'2027-03-31'}).return_after_buying,false);
  assert.equal(timing({return_by:'2027-07-01'}).return_after_start,true);
  assert.equal(timing({return_by:'2027-06-30'}).return_after_start,false);
  assert.equal(timing({buying:{...buying,from:'2027-Q3'}}).buying_after_start,true);
  assert.equal(timing({buying:{...buying,from:'2027-06-30'}}).buying_after_start,false);
  assert.equal(timing({buying:{...buying,from:'2027-07-01'}}).buying_after_start,true);
  const rows=[{...original,...schedule},revised,{...bid,bidder:'Another',trade_start}];
  const result=compareTenders({...input,rows});
  assert.equal(result.rows[0].timing.historical,true);
  assert.equal(result.rows[1].timing,undefined);
  assert.equal(result.rows[2].timing.buying_state,'unknown');
  assert.equal(result.contact_authorised,false);
});

test('reject invalid and ambiguous programme evidence or extra private fields',()=>{
  for (const patch of [{return_by:'2027-02-29'},{trade_start:{...trade_start,quarter:'2027-Q5'}},
    {trade_start:{quarter:'2027-Q2'}},{buying:{from:'2027-Q1'}},
    ...[{from:'2027-02-29'},{basis:'site_finish'},{through:'2027-03-31'},
      {from:'2027-01-02',through:'2027-01-01'},{notes:'private'}].map(fields=>({buying:{...buying,...fields}}))])
    assert.throws(()=>compareTiming(patch),/Cannot verify/);
});

test('replacement follows explicit evidence for one invitation and keeps a late receipt with the old issue',()=>{
  const review=compareTenders({...input,rows:[
    revised,{...original,round:'ITT 22'},{...original,bidder:'Another'},original,
    {...bid,round:'ITT 21',reference:'Draft',status:'pricing'},
  ]});
  assert.deepEqual(review.rows.map(r=>r.revision_state),['replacement','single','single','superseded','pricing']);
  assert.equal(review.rows[3].late_receipt,true);
  assert.equal(review.rows[3].replaced_by,'Q4 R2');
  assert.equal(review.rows[0].receipt_day,undefined);
  assert.equal(review.rows[0].day,'2026-12-09');
  assert.ok(review.rows.every(r=>r.outcome==='unknown'));
  assert.equal(review.contact_authorised,false);
  const third={...revised,reference:'Q4 R0',replaces:'q4  r2',submitted_day:'2026-12-06'};
  const chain=compareTenders({...input,rows:[third,original,revised]});
  assert.deepEqual(chain.rows.map(r=>r.replaced_by),[null,'Q4 R2','Q4 R0']);
  const open=compareTenders({...input,rows:[original,{...revised,replaces:undefined}]});
  assert.deepEqual(open.rows.map(r=>r.revision_state),['compare','compare']);
  assert.equal(open.rows[0].late_receipt,false);
});

test('conflicting dates, ambiguous scope, circular and forked revisions require correction',()=>{
  for(const rows of [
    ...[{submitted_day:'2026-12-09'},{receipt_day:'2026-12-10'},{receipt_day:'2026-02-29'},
      {status:'submitted'},{status:'pricing',receipt_day:undefined},{replaces:'Q4 R1'}]
      .map(patch=>[{...original,...patch}]),
    ...[{trade:'Roofing'},{bidder:'Other'},{round:'ITT 22'},{round:undefined},{status:'pricing'},
      {submitted_day:'2026-11-30'},{replaces:'Unknown'}].map(patch=>[original,{...revised,...patch}]),
    [{...original,round:undefined},{...revised,round:undefined}],
    [{...original,replaces:'Q4 R2',submitted_day:undefined},revised],
    [original,revised,{...revised,reference:'Fork'}],
    [original,{...revised,submitted_day:undefined},
      {...revised,reference:'R3',replaces:'Q4 R2',submitted_day:'2026-11-30'}],
  ]) assert.throws(()=>compareTenders({...input,rows}),/Cannot verify/);
});
