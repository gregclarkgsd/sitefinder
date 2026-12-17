import test from 'node:test';
import assert from 'node:assert/strict';
import { demoRegister,demoDetail } from './demoRegister.js';
import { personalEnquiry } from './personalEnquiry.js';

function fixture(provider='gmail',review='manager_review'){
  const feed=demoRegister('alder','admin');
  const project=demoDetail(feed.projects[0]);
  const focus=feed.shortlistProfile.focus;
  focus.channels.personal_email=review;
  const ids={operator_id:'u1',role:'member',workspace_id:'alder',provider,account_id:'private-inbox'};
  const active={...ids,project,focus};
  const expected={...ids,site_id:project.Id,contractor_id:String(project.MainContractorId),
    package_id:'trade-4',trade:project.Package.trade,project_name:project.Name,contractor_name:project.MainContractor,
    site_checked_at:project.SiteDetailsCheckedAt,person_id:'buyer-2',review,
    from:'operator@alder.example.test',to:'buyer+test@sample.example.test',
    subject:'Package enquiry',body:'Fictional request\nfor the buying team.'};
  const checked_at=new Date(Date.now()-1000).toISOString();
  const row={...expected,revision:'v1',state:'reviewed',checked_at,valid_until:new Date(Date.now()+60000).toISOString(),
    sender_authorised:true,recipient_verified:true,history:'checked',campaign:'clear',contact_holds:[],
    owner_id:ids.operator_id,reviewer_id:review==='owner_review'?ids.operator_id:'manager'};
  const reads=[],writes=[];
  const start=()=>personalEnquiry(expected,()=>active,()=>{reads.push(true);return row});
  const write=value=>{writes.push(value);return true};
  return {start,expected,row,active,reads,writes,write};
}

test('new enquiry copies only the requested plain text after checking From and the same source again',()=>{
  for(const provider of ['gmail','outlook'])for(const review of ['owner_review','manager_review']){
    const {start,expected,reads,writes,write}=fixture(provider,review);
    const handoff=start();
    assert.equal(handoff.state,'ready');
    assert.equal(handoff.contact_authorised,false);
    assert.equal(handoff.copy('draft','different@sample.example.test',write),false);
    assert.equal(handoff.copy('reply',expected.from,write),false);
    assert.equal(reads.length,1);
    assert.deepEqual(writes,[]);
    assert.equal(handoff.copy('address',expected.from,write),true);
    assert.equal(handoff.copy('draft',expected.from,write),true);
    assert.equal(reads.length,3);
    assert.deepEqual(writes,[expected.to,expected.subject+'\n\n'+expected.body]);
    assert.doesNotMatch(JSON.stringify(handoff),/@|buyer|Fictional|private-inbox|Package enquiry/);
    handoff.discard();
    assert.equal(handoff.copy('draft',expected.from,write),false);
    assert.equal(writes.length,2);
  }
});

test('an unavailable project, channel, owner or history suppresses new email before reading a recipient',()=>{
  for(const change of [
    a=>a.workspace_id='birch',a=>a.account_id='different',a=>a.operator_id='other',a=>a.role='viewer',
    a=>a.provider='outlook',a=>a.focus=undefined,a=>a.focus.mail='unknown',a=>a.focus.mail='not_configured',
    a=>a.focus.channels=undefined,a=>a.focus.channels.personal_email='disabled',
    a=>a.focus.channels.personal_email='unknown',a=>a.focus.channels.personal_email='owner_review',
    ...[{Id:'43'},{Name:'Other site'},{MainContractorId:101},{MainContractor:'Other company'},
      {SiteClosed:true},{SiteEndDate:'2000-01-01'},{SiteDetailsAvailable:false},{Package:undefined},
      {Package:{trade:'Roofing'}},{Package:{trade:'Decorating',check_contractor:true}},
      {Contact:null},{DiscoveredAfterBaseline:false}].map(patch=>a=>Object.assign(a.project,patch)),
    ...[{queued:true},{contacted:true},{last:{}},{next:{}},{quoteReview:{}},{group:'review'},
      {label:'History unavailable'},{referenceConflict:true},{assignment:{status:'other'}},
      {assignment:{status:'verify'}}].map(patch=>a=>Object.assign(a.project.Contact,patch)),
  ]){
    const {active,start,reads}=fixture();
    change(active);
    assert.notEqual(start().state,'ready');
    assert.equal(reads.length,0);
  }
});

test('no copying after changes to recipient, scope, approval, complete history or current campaign stops',()=>{
  for(const change of [
    {workspace_id:'birch'},{site_id:'99'},{operator_id:'u2'},{role:'admin'},{person_id:'different'},
    {contractor_id:'101'},{package_id:'trade-5'},{provider:'outlook'},{account_id:'another'},
    {review:'owner_review'},{revision:'v2'},{owner_id:'u2'},{reviewer_id:'other'},
    {to:'other@example.test'},{from:'sales@example.test'},{subject:'Revised'},{body:'Edited'},
    {sender_authorised:false},{recipient_verified:false},{campaign:'active'},{history:'unknown'},
    {contact_holds:['stop']},{contact_holds:['check_reply']},{contact_holds:['leaver']},
    {contact_holds:['bounce']},{contact_holds:['callback']},{unexpected:'link'},
    {valid_until:'invalid'},{checked_at:'2000-01-01T00:00:00Z'},
  ]){
    const {expected,start,row,writes,write}=fixture();
    const handoff=start(),original={...row};
    assert.equal(handoff.state,'ready');
    Object.assign(row,change);
    assert.equal(handoff.copy('draft',expected.from,write),false,JSON.stringify(change));
    Object.keys(row).forEach(k=>delete row[k]);
    Object.assign(row,original);
    assert.equal(handoff.copy('draft',expected.from,write),false);
    assert.deepEqual(writes,[]);
  }
});

test('rechecks cannot extend a short grant or outlive an account switch during a read',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T12:00:00Z')});
  const {expected,start,row,active,write,writes}=fixture();
  const handoff=start();
  row.valid_until='2026-12-15T12:00:01Z';
  assert.equal(handoff.copy('address',expected.from,write),true);
  row.valid_until='2026-12-15T12:05:00Z';
  t.mock.timers.tick(1000);
  assert.equal(handoff.copy('draft',expected.from,write),false);
  assert.equal(handoff.state,'stale');
  assert.deepEqual(writes,[expected.to]);
  assert.equal(personalEnquiry(expected,()=>active,()=>{active.operator_id='other';return row}).state,'unavailable');
});

test('unsafe addressing and ambiguous review data cannot become a new email',()=>{
  for(const patch of [{role:'viewer'},{to:'one@example.test,two@example.test'},
    {to:'one@example.test?bcc=two@example.test'},{from:'a@example.test\nbcc: b@example.test'},
    {subject:'Package\r\nCC: extra@example.test'},{to:'operator@alder.example.test'}]){
    const {start,expected,row}=fixture();
    Object.assign(expected,patch);Object.assign(row,patch);
    assert.equal(start().state,'unavailable');
  }
});
