import assert from 'node:assert/strict';
import test from 'node:test';
import { deliverApprovedDraft } from './initialDelivery.js';

test('an explicit policy hold retains the Attio link without suggesting a retry', async () => {
  const stamp = '2026-01-02T11:00:00Z';
  const lead = {
    id:'fixture', status:'approved', approved_by:'operator', approved_at:stamp, updated_at:stamp,
    sender_email:'sender@example.test', recipient_email:'buyer@example.test',
    email_subject:'Test', email_body:'Test', follow_up_step:0, follow_up_enabled:false,
  };
  const blocked = {lead_id:lead.id, presend_blocked:true, email_sent:false,
    retry_safe:false, reconciliation_required:false, error:'private audit detail'};
  for (const receipt of [blocked, {...blocked,lead_id:'other'}, {...blocked,email_sent:null}]) {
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
    assert.match(outcome.error,receipt===blocked ? /^No email sent/ : /could not be confirmed/);
  }
});
