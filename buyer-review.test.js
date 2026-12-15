import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewBuyer } from './mcp/buyer-review.js';
import { buyerEvidence } from './src/buyerEvidence.js';

// Summer midnight has passed in London, but not yet in UTC.
const now='2026-06-15T23:30:00.123Z';
const today='2026-06-16';
const target={
  workspace_id:'20000000-0000-4000-8000-000000000001', operator_id:'private-operator',
  role:'member', company_id:'private-firm', person_id:'private-person',
  crm_workspace_id:'private-crm', site_id:'421', package_id:'private-package',
};
const job={question:'employment',answer:'yes',source:'employer',day:today,through:today,confidence:1};
const site={...job,question:'involvement',source:'project_team',confidence:null};
const buyer={...job,question:'authority',source:'tender',confidence:0.75};
const reject=error=>/Discard/.test(error.message) && !/private-|20000000|@/.test(error.message);

function fixture(t) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
  return (facts=[],patch={},scope=target)=>reviewBuyer(scope,{
    ...scope,state:'checked',authorised:true,complete:true,decision:'approved',holds:[],
    checked_at:'2026-06-15T23:15:00Z',valid_until:'2026-06-16T00:00:00Z',
    observations:facts.map((fact,i)=>({...scope,observation_id:'private-row-'+i,...fact})),
    ...patch,
  });
}

test('a current private grant returns only the shared buyer assessment for the UK day',t=>{
  const review=fixture(t);
  const observations=[job,site,buyer];
  for (const role of ['viewer','member','admin']) {
    for (const decision of ['pending','approved','investigate','rejected']) {
      const result=review(observations,{decision},{...target,role});
      assert.deepEqual(result,buyerEvidence({site:true,packageSelected:true,decision,holds:[],observations},today));
      assert.equal(result.contact_authorised,false);
      assert.equal(result.lookup_authorised,false);
      assert.equal(result.field_change_authorised,false);
      assert.doesNotMatch(JSON.stringify(result),/private-|20000000|member|viewer|admin/);
      if (decision==='rejected') assert.ok(result.holds.includes('rejected'));
    }
  }
  const employment=review([job]);
  assert.equal(employment.checks.employment.state,'supported');
  assert.equal(employment.checks.involvement.state,'unknown');
  assert.equal(employment.checks.authority.state,'unknown');
});

test('a company-only target and a site without a selected package cannot borrow authority',t=>{
  const review=fixture(t);
  const company={...target,site_id:null,package_id:null,crm_workspace_id:null};
  const result=review([{...job,source:'directory'}],{},company);
  assert.equal(result.checks.involvement.state,'out_of_scope');
  assert.equal(result.checks.authority.state,'out_of_scope');
  for (const fact of [site,buyer,{...job,source:'crm'}]) assert.throws(()=>review([fact],{},company),reject);
  const noPackage={...target,package_id:null};
  assert.equal(review([site],{},noPackage).checks.authority.state,'out_of_scope');
  assert.throws(()=>review([buyer],{},noPackage),reject);
  for (const source of ['employer','directory']) for (const fact of [site,buyer])
    assert.throws(()=>review([{...fact,source}]),reject);
  for (const patch of [{site_id:null},{site_id:'site421'},{site_id:'0421'},{site_id:'0'},
      {site_id:undefined},{package_id:undefined},{crm_workspace_id:undefined},{person_id:''},
      {role:'owner'},{person_id:'private@example.test'}])
    assert.throws(()=>review([],{}, {...target,...patch}),reject);
});

test('each observation and grant must match every part of the independent selection',t=>{
  const review=fixture(t);
  for (const patch of [
    {workspace_id:'20000000-0000-4000-8000-000000000002'}, {operator_id:'private-other'},
    {role:'admin'}, {company_id:'other'}, {person_id:'other'}, {crm_workspace_id:'other'},
    {site_id:'422'}, {package_id:'other'}, {package_id:null}, {crm_workspace_id:null},
    {email:'private@example.test'}, {name:'private-name'}, {title:'private-title'}, {token:'private-key'},
  ]) {
    assert.throws(()=>review([job],patch),reject);
    assert.throws(()=>review([job,{...buyer,...patch}]),reject);
  }
  for (const key of Object.keys(target))
    assert.throws(()=>review([{...job,[key]:undefined}]),reject);
});

test('access expiry, invalid clocks and future observations are distinct from older evidence',t=>{
  const review=fixture(t);
  for (const patch of [{state:'denied'},{authorised:false},{authorised:undefined},{decision:undefined},
      {holds:undefined},{complete:undefined},{observations:undefined},{valid_until:now},
      {valid_until:'2026-06-15T23:00:00Z'},{checked_at:'2026-06-15T23:30:00.123001Z'},
      {checked_at:'2026-06-15T22:59:59Z'}]) assert.throws(()=>review([job],patch),reject);
  for (const patch of [{day:'2026-02-29'}, {day:'2026-06-17',through:null},
      {through:'2026-06-15'}, {through:'2026-06-31'}, {confidence:1.01}, {confidence:-1},
      {confidence:undefined}, {answer:'maybe'}, {source:'job_title'}])
    assert.throws(()=>review([{...job,...patch}]),reject);
  assert.equal(review([{...job,through:null}]).checks.employment.state,'stale');
  const older={...job,answer:'no',day:'2026-06-01',through:'2026-06-15',confidence:0};
  assert.deepEqual(review([job,older]),buyerEvidence({
    site:true,packageSelected:true,decision:'approved',holds:[],observations:[job,older],
  },today));
});

test('replayed evidence counts once, conflicting replays fail and distinct disagreements survive',t=>{
  const review=fixture(t);
  const record={...buyer,observation_id:'private-repeat'};
  assert.deepEqual(review([record,{...record}]),review([record]));
  for (const patch of [{answer:'no'},{source:'crm'},{question:'employment'},
      {day:'2026-06-15'},{through:null},{confidence:null}])
    assert.throws(()=>review([record,{...record,...patch}]),reject);
  const conflict=review([record,{...buyer,answer:'no',source:'conversation'}]);
  assert.equal(conflict.checks.authority.state,'conflict');
});

test('incomplete histories preserve every explicit hold even for approved buyers',t=>{
  const review=fixture(t);
  const holds=['bounce','leaver','suppression','objection','ownership','identity','reply','contact_hold','stale'];
  const result=review([job,site,buyer],{holds,complete:false});
  for (const hold of [...holds,'unknown_history']) assert.ok(result.holds.includes(hold));
  assert.equal(result.contact_authorised,false);
  assert.throws(()=>review([],{holds:['private-reason']}),reject);
});

test('source dates, confidence and contradictions are preserved without inferring a job or buyer',()=>{
  const assess=observations=>buyerEvidence({
    site:true,packageSelected:true,decision:'approved',holds:['bounce','leaver'],observations,
  },today);
  const formerly={...job,answer:'no',day:'2026-01-25',through:'2026-03-01',confidence:0.35};
  const findings=assess([formerly,job,{...site,through:null}]);
  assert.equal(findings.checks.employment.state,'conflict');
  assert.deepEqual(findings.checks.employment.evidence.map(e=>[e.answer,e.confidence,e.freshness]),[
    ['yes',1,'current'],['no',0.35,'expired'],
  ]);
  assert.equal(findings.checks.involvement.state,'stale');
  assert.equal(findings.checks.involvement.evidence[0].freshness,'unknown');
  assert.equal(findings.checks.authority.state,'unknown');
  assert.equal(assess([{...job,answer:'no'}]).checks.employment.state,'contradicted');
  assert.deepEqual(assess([job,site,buyer]).holds,['bounce','leaver']);
  assert.deepEqual(assess([]).checks.employment.evidence,[]);
});

test('manual checks cannot promote titles, undated claims, invented sources or out-of-scope rows',()=>{
  const base={site:true,packageSelected:true,decision:'approved',holds:[],observations:[]};
  for (const change of [{source:'job_title'},{day:'2026-06-17'},{day:null},{through:'2026-06-14'},
    {confidence:1.01},{answer:'unsure'},{question:'seniority'},{source:'employer'},{source:'directory'}])
    assert.throws(()=>buyerEvidence({...base,observations:[{...buyer,...change}]},today),/Check/);
  for(const change of [{holds:['clear']},{site:false},{site:false,packageSelected:false,observations:[site]},
    {packageSelected:false,observations:[buyer]}])
    assert.throws(()=>buyerEvidence({...base,...change},today),/Check/);
});
