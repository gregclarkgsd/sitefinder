import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSendClaimRelease,
  buildSendReconciliationState,
  buildSendClaimState,
  isUnknownGmailFailureStatus,
  legacyClearance,
  legacyQuotaAvailable,
  reserveLegacyDispatch,
  finishLegacyDispatch,
} from './outreach-send-safety.js';

const claimedAt = '2026-07-29T20:00:00.000Z';
const actorId = '11111111-1111-4111-8111-111111111111';

const sender = 'sender@example.test';
const start = '2026-10-24T23:00:00.000Z';
const now = () => Date.parse('2026-10-25T23:30:00Z');
const clearance = {
  sender_email: sender, batch_size: 1, pass: true, dry_run: false, daily_cap: 60,
  sent_today: {total:59}, reasons: [], london_day_start:start,
};

test('legacy clearance requires a recorded, single-sender pass for this London day', async () => {
  const calls = [];
  const db = {rpc:(...args)=>{calls.push(args);return {data:clearance}}};
  assert.equal(await legacyClearance(db,actorId,sender,now),start);
  assert.deepEqual(calls,[['phase3_presend_check',{
    p_lead_ids:[actorId],p_sender:sender,p_dry_run:false,p_caller:'send-approved-outreach',p_other_sent_today:0,
  }]]);
  for (const change of [{pass:false},{pass:'true'},{dry_run:true},{sender_email:'wrong@example.test'},
    {batch_size:2},{daily_cap:61},{sent_today:{total:60}},{sent_today:null},{reasons:['blocked']},
    {london_day_start:'2026-10-25T00:00:00Z'},{london_day_start:'bad'}]) {
    assert.equal(await legacyClearance({rpc:()=>({data:{...clearance,...change}})},actorId,sender,now),null);
  }
  for (const rpc of [()=>({data:clearance,error:{}}),()=>({}),()=>{throw Error()}]) {
    assert.equal(await legacyClearance({rpc},actorId,sender,now),null);
  }
});

test('post-claim count fails closed at quota, on missing evidence and at London midnight', async () => {
  const query = result => ({
    from(table){ assert.equal(table,'outreach_communications'); return this; },
    select(field,opts){ assert.deepEqual([field,opts],['id',{count:'exact',head:true}]); return this; },
    eq(key,value){ assert.equal(value,({direction:'outbound',channel:'email',status:'sent',sender_email:sender})[key]); return this; },
    gte(field,day){ assert.equal(field,'occurred_at'); assert.ok(day); return result; },
  });
  const ok = query({count:59});
  assert.equal(await legacyQuotaAvailable(ok,sender,start,now),true);
  for (const result of [{count:60},{count:null},{count:-1},{count:0,error:{}},{}]) {
    assert.equal(await legacyQuotaAvailable(query(result),sender,start,now),false);
  }
  for (const [midnight,next] of [[start,'2026-10-26T00:00:00Z'],['2026-03-29T00:00:00Z','2026-03-29T23:00:00Z']]) {
    assert.equal(await legacyQuotaAvailable(ok,sender,midnight,()=>Date.parse(next)-1),true);
    assert.equal(await legacyQuotaAvailable(ok,sender,midnight,()=>Date.parse(next)),false);
  }
});

test('dispatch tickets bind to the claim and never survive a lost response or midnight', async () => {
  const ticket='00000000-0000-4000-8000-000000000002';
  const claim={lead:{id:ticket,project_id:'42',attio_record_id:'crm',recipient_email:'buyer@example.test',follow_up_enabled:true},
    previous:{next_follow_up_at:start},claimedAt,version:start};
  const calls=[];
  const db={rpc:(...args)=>{calls.push(args);return {data:calls.length===1?ticket:true}}};
  assert.equal(await reserveLegacyDispatch(db,claim,sender,start,actorId,claimedAt,'123',now),ticket);
  assert.equal(await finishLegacyDispatch(db,ticket,'receipt'),true);
  assert.deepEqual(calls,[
    ['reserve_legacy_dispatch',{p_lead:ticket,p_claim:claimedAt,p_version:start,
      p_project:'42',p_attio:'crm',p_recipient:'buyer@example.test',p_follow:true,p_due:start,
      p_sender:sender,p_day:start,p_actor:actorId,p_connected:claimedAt,p_history:'123'}],
    ['finish_legacy_dispatch',{p_ticket:ticket,p_message:'receipt'}],
  ]);
  for (const rpc of [()=>({data:'true'}),()=>({data:ticket,error:{}}),()=>({data:[ticket]}),
    ()=>({data:null}),()=>{throw Error('lost')}]) {
    assert.equal(await reserveLegacyDispatch({rpc},claim,sender,start,actorId,claimedAt,'123',now),null);
    assert.equal(await finishLegacyDispatch({rpc},ticket,null),false);
  }
  let ms=now();
  const delay={rpc:()=>{ms=Date.parse('2026-10-26T00:00:00Z');return {data:ticket}}};
  assert.equal(await reserveLegacyDispatch(delay,claim,sender,start,actorId,claimedAt,'123',()=>ms),null);
});

test('initial send claim becomes non-retryable before Gmail is called', () => {
  const claim = buildSendClaimState({
    status: 'approved',
    sent_at: null,
    follow_up_step: 0,
    next_follow_up_at: null,
  }, false, 0, actorId, claimedAt);
  assert.deepEqual(claim.updates, {
    status: 'sending',
    send_claimed_at: claimedAt,
    send_error: null,
    follow_up_step: 0,
    next_follow_up_at: null,
    updated_at: claimedAt,
    updated_by: actorId,
  });
  assert.equal(claim.previous.status, 'approved');
});

test('follow-up claim consumes the due timestamp and advances the step atomically', () => {
  const claim = buildSendClaimState({
    status: 'followup_due',
    sent_at: '2026-07-20T10:00:00.000Z',
    follow_up_step: 1,
    next_follow_up_at: '2026-07-29T19:00:00.000Z',
  }, true, 2, actorId, claimedAt);
  assert.equal(claim.updates.status, 'sending');
  assert.equal(claim.updates.follow_up_step, 2);
  assert.equal(claim.updates.next_follow_up_at, null);
  assert.equal(claim.previous.follow_up_step, 1);
  assert.equal(claim.previous.next_follow_up_at, '2026-07-29T19:00:00.000Z');
});

test('a definitive Gmail rejection can restore the exact pre-claim state', () => {
  const claim = buildSendClaimState({
    status: 'sent',
    sent_at: '2026-07-20T10:00:00.000Z',
    follow_up_step: 0,
    next_follow_up_at: '2026-07-29T19:00:00.000Z',
  }, true, 1, actorId, claimedAt);
  assert.deepEqual(
    buildSendClaimRelease(claim, actorId, '2026-07-29T20:00:02.000Z'),
    {
      status: 'sent',
      sent_at: '2026-07-20T10:00:00.000Z',
      follow_up_step: 0,
      next_follow_up_at: '2026-07-29T19:00:00.000Z',
      send_claimed_at: null,
      send_error: null,
      updated_at: '2026-07-29T20:00:02.000Z',
      updated_by: actorId,
    },
  );
});

test('an unknown Gmail outcome becomes a durable reconciliation state', () => {
  const claimState = buildSendClaimState({
    status: 'approved',
    sent_at: null,
    follow_up_step: 0,
    next_follow_up_at: null,
  }, false, 0, actorId, claimedAt);
  const claim = {
    claimedAt,
    previous: claimState.previous,
  };
  assert.deepEqual(
    buildSendReconciliationState(
      claim,
      actorId,
      '2026-07-29T20:00:03.000Z',
      'Network response lost',
    ),
    {
      status: 'reconciliation_required',
      send_claimed_at: claimedAt,
      send_error: 'Network response lost',
      updated_at: '2026-07-29T20:00:03.000Z',
      updated_by: actorId,
    },
  );
});

test('conservatively treats Gmail timeouts and server failures as unknown outcomes', () => {
  assert.equal(isUnknownGmailFailureStatus(408), true);
  assert.equal(isUnknownGmailFailureStatus(500), true);
  assert.equal(isUnknownGmailFailureStatus(503), true);
  assert.equal(isUnknownGmailFailureStatus(400), false);
  assert.equal(isUnknownGmailFailureStatus(401), false);
  assert.equal(isUnknownGmailFailureStatus(429), false);
});
