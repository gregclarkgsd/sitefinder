import assert from 'node:assert/strict';
import test from 'node:test';
import { deliverApprovedDraft } from './initialDelivery.js';

test('an initial delivery needs the persisted send time and revision, not the laptop clock', async () => {
  const stamp='2025-01-02T11:00:00Z';
  const lead={id:'test',status:'approved',approved_by:'operator',approved_at:stamp,updated_at:stamp,
    sender_email:'sender@example.test',recipient_email:'buyer@example.test',email_subject:'Test',
    email_body:'Body',follow_up_step:0,follow_up_enabled:false};
  const recorded='2025-01-02T11:01:01.123+00:00';
  const receipt={lead_id:lead.id,gmail_message_id:'abc',sent_at:recorded,revision:recorded,
    follow_up_step:0,ok:true,email_sent:true,reconciliation_required:false,retry_safe:false};
  const submit=change=>deliverApprovedDraft(async name=>({data:name==='sync-approved-leads-to-attio'
    ? {ok:true,lead_id:lead.id,attio_record_id:'crm',revision:stamp}
    : {...receipt,...change}}),lead,lead);
  assert.equal((await submit({})).receipt.sent_at,recorded);
  for (const change of [{sent_at:undefined},{sent_at:'2025'},{revision:undefined},{revision:stamp},
    {sent_at:'2024-01-01T10:00:00Z'},{follow_up_step:1},{gmail_message_id:' '}]) {
    const result=await submit(change);
    assert.equal(result.reconciliationRequired,true);
    assert.equal(result.sent,undefined);
    assert.match(result.error,/Do not retry/);
  }
});

test('an explicit policy hold retains the Attio link without suggesting a retry', async () => {
  const stamp = '2026-01-02T11:00:00Z';
  const lead = {
    id:'fixture', status:'approved', approved_by:'operator', approved_at:stamp, updated_at:stamp,
    sender_email:'sender@example.test', recipient_email:'buyer@example.test',
    email_subject:'Test', email_body:'Test', follow_up_step:0, follow_up_enabled:false,
  };
  const blocked = {lead_id:lead.id, presend_blocked:true, email_sent:false,
    retry_safe:false, reconciliation_required:false, error:'private audit detail'};
  const tracking = {...blocked,reply_tracking_blocked:true};
  for (const receipt of [blocked, tracking, {...blocked,lead_id:'other'}, {...blocked,email_sent:null}]) {
    const calls = [];
    const outcome = await deliverApprovedDraft(async (name,options) => {
      calls.push(name);
      if (name === 'sync-approved-leads-to-attio') {
        return {data:{ok:true, lead_id:lead.id, attio_record_id:'crm', revision:stamp}};
      }
      assert.equal(options.body.follow_up,false);
      return {error:{context:Response.json(receipt,{status:409})}};
    },lead,lead);
    assert.deepEqual(calls,['sync-approved-leads-to-attio','send-approved-outreach']);
    assert.equal(outcome.link.attio_record_id,'crm');
    assert.equal(outcome.reconciliationRequired,true);
    assert.equal(outcome.sent,undefined);
    assert.doesNotMatch(outcome.error,/private audit detail/);
    if (receipt===tracking) assert.match(outcome.error,/No email sent.*reply tracking/);
    else assert.match(outcome.error,receipt===blocked ? /^No email sent/ : /could not be confirmed/);
  }
});
