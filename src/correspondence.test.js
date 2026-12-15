import test from 'node:test';
import assert from 'node:assert/strict';
import { correspondence, crmRecords } from './correspondence.js';

const expected = {
  workspace_id:'alder', operator_id:'user', role:'member', site_id:'42', task_id:'private-task',
  provider_workspace_id:'alder-crm', board_id:'alder-intake', mailbox:{provider:'gmail',account_id:'secret'},
  bidder_id:'bidder', package_id:'trade', invitation_id:'invitation',
};
const record = {record_id:'sensitive',revision_id:'r1',authorised:true,unique_scope:true};
function checked(channel,scope=expected) {
  const target = {...scope,channel};
  return {...target,state:'checked',checked_at:new Date(Date.now()-1000).toISOString(),
    valid_until:new Date(Date.now()+60000).toISOString(),matches:[{...target,...record}]};
}

test('only exact, authorised records pass, without exporting handles or personal links',()=>{
  const seen=[];
  const review=correspondence(expected,checked,r=>{seen.push(r.channel);return true});
  assert.deepEqual(review.states,{deal:'verified',email:'verified',folder:'verified'});
  assert.doesNotMatch(JSON.stringify(review),/secret|task|sensitive|invitation|alder/);
  assert.equal(review.open('unknown'),false);
  assert.equal(review.open('email'),true);
  assert.deepEqual(seen,['email']);
  assert.equal(correspondence(expected,checked).open('folder'),false);
});

test('zero, multiple, inaccessible and wrong-source results cannot masquerade as checked evidence',()=>{
  const review = transform => correspondence(expected,channel=>transform(checked(channel))).states.email;
  assert.equal(review(v=>({...v,matches:[]})),'missing');
  assert.equal(review(v=>({...v,matches:[...v.matches,...v.matches]})),'ambiguous');
  for (const field of Object.keys(expected).concat('channel')) {
    const other = {[field]:field==='role'?'viewer':field==='mailbox'?{...expected.mailbox,account_id:'other'}:
      field==='site_id'?'43':field==='channel'?'folder':'other'};
    assert.equal(review(v=>({...v,...other,matches:[]})),'unavailable',field);
    assert.equal(review(v=>({...v,matches:[{...v.matches[0],...other}]})),'unavailable',field);
    assert.equal(review(v=>({...v,matches:[...v.matches,{...v.matches[0],...other}]})),'unavailable',field);
  }
  for (const bad of [{authorised:false},{unique_scope:false},{record_id:'https://example.test'},
      {url:'private'},{mailbox:{...expected.mailbox,provider:'outlook'}}]) {
    assert.equal(review(v=>({...v,matches:[{...v.matches[0],...bad}]})),'unavailable');
  }
  assert.equal(review(()=>{throw Error('private') }),'unavailable');
  assert.equal(review(()=>({...expected,channel:'email',state:'private'})),'private');
});

test('a different account, revision, permission or record at open invalidates the original selection',()=>{
  for (const change of [{record_id:'another'},{revision_id:'two'},{operator_id:'other'},
    {mailbox:{...expected.mailbox,account_id:'another'}},null]) {
    let changed=false,opened=0;
    const review=correspondence(expected,channel=>{
      const v=checked(channel);
      if (changed && !change) return {...expected,channel,state:'denied'};
      if (changed) Object.assign(v.matches[0],change);
      return v;
    },()=>{opened++;return true});
    changed=true;
    assert.equal(review.open('email'),false);
    assert.equal(review.states.email,change?'unavailable':'denied');
    changed=false;
    assert.equal(review.open('email'),false);
    assert.equal(opened,0);
  }
  const failed=correspondence(expected,checked,()=>{throw Error('private')});
  assert.equal(failed.open('deal'),false);
  assert.equal(failed.states.deal,'unavailable');
});

test('no CRM, no mailbox and expiry at sub-millisecond precision',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  const scope={...expected,provider_workspace_id:null,mailbox:null};
  const reads=[];
  const review=correspondence(scope,channel=>{
    reads.push(channel);
    return {...checked(channel,scope),valid_until:'2026-12-15T10:00:00.000001Z'};
  },()=>true);
  assert.deepEqual(reads,['folder']);
  assert.deepEqual(review.states,{deal:'not_configured',email:'not_configured',folder:'verified'});
  t.mock.timers.tick(1);
  assert.equal(review.states.folder,'stale');
  assert.equal(review.open('folder'),false);
  assert.deepEqual(reads,['folder']);
  const future=correspondence(scope,c=>({...checked(c,scope),checked_at:'2026-12-15T10:00:00.001001Z'}));
  assert.equal(future.states.folder,'stale');
});

test('a fresh check can narrow the permission window and cannot replay an older grant',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  let change={};
  const make=()=>correspondence(expected,c=>({...checked(c),...change}),()=>true);
  const shorter=make(),replayed=make();
  change={valid_until:'2026-12-15T10:00:01Z'};
  assert.equal(shorter.open('email'),true);
  change={checked_at:'2026-12-15T09:00:00Z'};
  assert.equal(replayed.open('email'),false);
  assert.equal(replayed.states.email,'unavailable');
  t.mock.timers.tick(1000);
  assert.equal(shorter.states.email,'stale');
  assert.equal(shorter.open('email'),false);
});

const {mailbox,...task}=expected;
const crm={...task,crm_workspace_id:'private-crm',person_id:'private-buyer'};
const handles={
  project:{record_id:'private-project',revision_id:'v1'},
  company:{record_id:'private-company',revision_id:'v2'},
  person:{record_id:'private-person',revision_id:'v3'},
};
const selection={...crm,links:handles,checked_at:'2026-12-15T09:00:00Z',valid_until:'2026-12-15T10:01:00Z'};
const readCrm=channel=>{
  const target={...crm,channel};
  return {...target,state:'checked',checked_at:'2026-12-15T10:00:00Z',valid_until:'2026-12-15T11:30:00Z',
    matches:[{...target,...handles[channel],authorised:true,unique_scope:true}]};
};

test('CRM project, company and person each require the selected original record at open',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  const shown=[];
  const review=crmRecords(selection,readCrm,r=>{shown.push(r.record_id);return true});
  assert.deepEqual(review.states,{project:'verified',company:'verified',person:'verified'});
  assert.deepEqual(shown,[]);
  for (const channel of Object.keys(handles)) assert.equal(review.open(channel),true);
  assert.deepEqual(shown,['private-project','private-company','private-person']);
  assert.doesNotMatch(JSON.stringify(review),/private-|alder|revision_id|secret/);
  assert.equal(review.open('deal'),false);
  t.mock.timers.tick(60000);
  assert.equal(review.states.person,'stale');
  assert.equal(review.open('company'),false);
  assert.equal(shown.length,3);
});

test('missing and private CRM links do not trigger fallback searches or expose other people',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  const reads=[];
  const review=crmRecords({...selection,person_id:null,links:{...handles,company:null}},kind=>{
    reads.push(kind);
    return {...crm,person_id:null,channel:kind,state:'private'};
  });
  assert.deepEqual(review.states,{project:'private',company:'unknown',person:'unknown'});
  assert.deepEqual(reads,['project']);
  assert.equal(review.open('person'),false);
  const result=patch=>crmRecords(selection,kind=>{
    const source=readCrm(kind);return {...source,...patch(source)};
  }).states.person;
  assert.equal(result(()=>({matches:[]})),'missing');
  assert.equal(result(s=>({matches:[...s.matches,...s.matches]})),'ambiguous');
  assert.equal(result(()=>({checked_at:'2026-12-15T08:59:59Z'})),'stale');
});

test('reject changed CRM workspaces, source scope, ambiguous grants and revisions on recheck',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  for (const change of [{workspace_id:'other'},{role:'viewer'},{operator_id:'other'},{crm_workspace_id:'other'},
      {provider_workspace_id:'other'},{person_id:'other'},{task_id:'other'},{board_id:'other'},
      {bidder_id:'other'},{site_id:'43'},{package_id:'other'},{invitation_id:'other'},{channel:'company'},
      {authorised:false},{unique_scope:false},{record_id:handles.company.record_id},
      {revision_id:'newer'},{url:'https://example.test'},null]) {
    let switched=false,opened=false;
    const review=crmRecords(selection,kind=>{
      if(switched && !change) return {...crm,channel:kind,state:'denied'};
      const data=readCrm(kind);
      if(switched) Object.assign(data.matches[0],change);
      return data;
    },()=>{opened=true;return true});
    switched=true;
    assert.equal(review.open('person'),false);
    assert.equal(review.states.person,change?.revision_id?'stale':change?'unavailable':'denied');
    switched=false;
    assert.equal(review.open('person'),false);
    assert.equal(opened,false);
  }
});

test('each successful recheck raises the minimum observation time even with a longer expiry',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  for(const channel of ['email','deal','folder','company','person','project']){
    let clock='2026-12-15T09:50:00Z',expiry='2026-12-15T10:00:02Z';
    const privateRecord=Object.hasOwn(handles,channel);
    const make=privateRecord?crmRecords:correspondence;
    const shown=[];
    const review=make(privateRecord?selection:expected,c=>({
      ...(privateRecord?readCrm(c):checked(c)),checked_at:clock,valid_until:expiry,
    }),record=>{shown.push(record.channel);return true});
    clock='2026-12-15T09:59:59.999999Z';
    expiry='2026-12-15T10:00:15Z';
    assert.equal(review.open(channel),true);
    clock='2026-12-15T09:59:59.999998Z';
    assert.equal(review.open(channel),false,channel);
    assert.deepEqual(shown,[channel]);
    assert.equal(review.states[channel],'unavailable');
  }
});

test('a task window rejects stale matches and old empty results, and limits the visible lifetime',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  const task_window={checked_at:'2026-12-15T09:59:30Z',valid_until:'2026-12-15T10:00:08Z'};
  const scope={...expected,task_window};
  for(const count of [0,1,2]){
    const review=correspondence(scope,channel=>{
      const row=checked(channel);
      return {...row,checked_at:'2026-12-15T09:59:29.999999Z',matches:Array(count).fill(row.matches[0])};
    });
    assert.equal(review.states.email,'stale');
  }
  let checkedAt=task_window.checked_at;
  let expires='2026-12-15T10:00:20Z';
  const deadlines=[];
  const review=correspondence(scope,channel=>({...checked(channel),checked_at:checkedAt,valid_until:expires}),
    (row,until)=>{row.record_id='edited';deadlines.push(until);return true});
  assert.equal(review.open('email'),true);
  checkedAt='2026-12-15T09:59:41Z';
  expires='2026-12-15T10:00:02Z';
  assert.equal(review.open('email'),true);
  checkedAt='2026-12-15T09:59:50Z';
  expires='2026-12-15T10:00:14Z';
  assert.equal(review.open('email'),true);
  assert.deepEqual(deadlines,[task_window.valid_until,'2026-12-15T10:00:02Z','2026-12-15T10:00:02Z']);
  t.mock.timers.tick(2000);
  assert.equal(review.states.email,'stale');
  assert.equal(review.open('email'),false);
  assert.equal(review.states.folder,'verified');
  t.mock.timers.tick(6000);
  assert.equal(review.states.folder,'stale');
});
