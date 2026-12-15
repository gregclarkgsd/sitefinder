import test from 'node:test';
import assert from 'node:assert/strict';
import {currentEnrichment, importWarning, newestFirst, recentActivity} from './projectStatus.js';
import {importCoversSite} from '../supabase/functions/_shared/sync-safety.js';
import {canSendInitial, outreachFolderFor} from './outreachState.js';
import {outreachRecords} from './projectData.js';
import {loadProjectFeed} from './projectSession.js';
import {readPages} from '../supabase/functions/_shared/read-pages.js';
import {requireNoPriorContact} from '../supabase/functions/_shared/initial-contact.js';

const now = Date.parse('2026-12-12T12:00Z');

test('legacy review and provider handoff expire at the next 02:00 UTC even without a new run', () => {
  const row = {is_active:true,first_seen_at:'2026-06-01T02:00:06Z',last_seen_at:'2026-06-01T02:00:06Z'};
  const run = {status:'completed',started_at:'2026-06-01T02:00Z',completed_at:'2026-06-01T02:01Z',
    total_projects:1,detail_projects:1,detail_errors:0};
  const due = Date.parse('2026-06-02T03:00:00+01:00');
  const warning = at => importWarning(run,[{Id:'site42'}],{site42:row},at);
  assert.equal(warning(due-1),'');
  assert.equal(importCoversSite(run,row,due-1),true);
  assert.match(warning(due),/02:00 UTC/);
  assert.equal(importCoversSite(run,row,due),false);
  const late = {...run,started_at:'2026-06-02T02:08Z',completed_at:'2026-06-02T02:09Z'};
  const fresh = {...row,last_seen_at:'2026-06-02T02:08:06Z'};
  assert.equal(importCoversSite(late,fresh,due+600000),true);
  assert.equal(importWarning(late,[{Id:'site42'}],{site42:fresh},due+600000),'');
  assert.equal(importCoversSite({...late,started_at:'2026-06-02T01:59Z'},fresh,due+600000),false);
});

test('newest first uses discovery, not a later edit, and puts unknown dates last', () => {
  const history = {
    a:{first_seen_at:'2026-07-16',last_changed_at:'2026-12-12'},
    b:{first_seen_at:'2026-12-11',discovered_after_baseline:true,last_changed_at:'2026-12-12'},
    c:{first_seen_at:'2027-01-01',discovered_after_baseline:true},
    d:{first_seen_at:'bad',discovered_after_baseline:true},
  };
  const projects = ['e','c','d','a','b'].map(Id=>({Id}));
  assert.deepEqual(newestFirst(projects,history,now).map(p=>p.Id), ['b','a','c','d','e']);
  assert.equal(projects[0].Id,'e');
  assert.deepEqual(Object.values(history).map(meta=>recentActivity(meta,now)), ['updated','new','','']);
  assert.equal(recentActivity({first_seen_at:'2026-12-11',discovered_after_baseline:false},now),'');
  assert.equal(recentActivity({first_seen_at:'2026-12-05T11:59Z',discovered_after_baseline:true},now),'');
});

test('timing ages without a CRM write, preserving classifications and unknown dates', () => {
  const stored = {a:{sector:'Education',months_remaining:11,programme_stage:'early'},b:{months_remaining:9}};
  const history = {a:{site_start_date:'2026-03-02',site_end_date:'2027-07-05'},b:{site_end_date:null}};
  const result = currentEnrichment([{Id:'a'},{Id:'b'},{Id:'c',SiteEndDate:'2026-11-01'}],history,stored,new Date(now));
  assert.deepEqual(result.a,{sector:'Education',months_remaining:7,programme_stage:'mid',gsd_timing:'decorating_3_9m'});
  assert.equal(stored.a.months_remaining,11);
  assert.equal(result.b.months_remaining,null);
  assert.equal(result.c.gsd_timing,'overdue');
});

test('read across the default 1000 limit even when responses are capped further', async () => {
  const fixture = Array.from({length:1445},(_,id)=>({id}));
  const starts = [];
  const data = await readPages(options => ({
    order(key) {assert.equal(key,'id');return this},
    range(from,to) {
      starts.push(from);
      assert.deepEqual(options,from===0?{count:'exact'}:{});
      return {count:from===0?fixture.length:null,data:fixture.slice(from,Math.min(to+1,from+500))};
    }
  }), 'id');
  assert.deepEqual(starts,[0,500,1000]);
  assert.deepEqual(data,fixture);
});

test('missing counts, repeated rows and truncated pages cannot masquerade as complete', async () => {
  for (const [count,data] of [[null,[]],[2,[]],[2,[{id:1},{id:1}]],[1,[{}]],[0,[{id:1}]]]) {
    await assert.rejects(readPages(()=>({order(){return this},range(){return {count,data}}}),'id'));
  }
});

test('outreach requires all three reads; successful empty records remain distinct', async () => {
  const db = failure => ({from:table=>({
    select(){return this},order(){return this},
    range(){return table===failure?{error:new Error('Unavailable')}:{count:0,data:[]}},
  })});
  for (const failure of ['outreach_leads','outreach_communications','outreach_suppressions']) {
    await assert.rejects(outreachRecords(db(failure)),/Unavailable/);
  }
  assert.deepEqual(await outreachRecords(db()),{leads:[],communications:[],suppressions:[]});
});

test('a first send must have no previous activity at both approval and claim', () => {
  const fields = ['gmail_message_id','gmail_thread_id','gmail_rfc_message_id','sent_at',
    'next_follow_up_at','last_reply_at','last_bounce_at','last_unsubscribe_at',
    'reply_message_id','reply_outcome','send_claimed_at','send_error'];
  const guards = [];
  requireNoPriorContact({is(field,value){guards.push(field);assert.equal(value,null);return this}});
  assert.deepEqual(guards,fields);
  for(const field of fields) for(const status of ['failed','queued','approved']) {
    assert.equal(canSendInitial({status,[field]:'recorded'}),false);
    assert.notEqual(outreachFolderFor({status,[field]:'recorded'}),'ready');
  }
});

test('a cached list keeps its stale warning on the client', async () => {
  const feed={projects:[{Id:'site1'}],stale:true};
  assert.deepEqual(await loadProjectFeed(Response.json(feed)),feed);
});
