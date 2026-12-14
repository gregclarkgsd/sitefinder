import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesListedContact} from '../supabase/functions/_shared/initial-contact.js';
import {blockedRecipients} from './projectInbox.js';
import {
  canSendInitial,
  projectAllowsInitial,
  outreachFolderFor,
  outreachStatusGuidance,
  outreachStatusLabel,
  outreachTimelineFor,
} from './outreachState.js';

const sent = {status:'sent',sent_at:'2025-01-01T12:00:00.123456+00:00',gmail_message_id:'message'};

test('a clean draft never overrides existing project contact, holds or missing history',()=>{
  const draft={status:'approved'};
  assert.equal(canSendInitial(draft),true);
  for(const summary of [undefined,{group:'review',queued:true,label:'Do not contact'},
    {group:'contacted',queued:true},{group:'review',label:'History unavailable'},
    {group:'queued',contacted:true},{group:'none',queued:true}]){
    assert.equal(projectAllowsInitial(summary),false);
    assert.equal(projectAllowsInitial(summary,true),false);
    assert.equal(outreachFolderFor(draft,projectAllowsInitial(summary,true)),'review');
  }
  assert.equal(projectAllowsInitial({group:'queued'}),false);
  assert.equal(projectAllowsInitial({group:'none'}),true);
  assert.equal(projectAllowsInitial({group:'none'},true),false);
  assert.equal(projectAllowsInitial({group:'queued'},true),true);
});
const follow = {...sent,status:'followup_due',gmail_thread_id:'thread',follow_up_step:0,
  follow_up_enabled:true,next_follow_up_at:'2025-01-06T12:00:00Z'};

test('another project can carry an address hold before the suppression list catches up', () => {
  const blocked=blockedRecipients([{recipient_email:' A@example.test ',last_unsubscribe_at:sent.sent_at},
    {status:'suppressed',recipient_email:'b@example.test'}],[{email:'c@example.test'}]);
  assert.deepEqual(blocked,new Set(['a@example.test','b@example.test','c@example.test']));
  assert.equal(outreachStatusLabel({...follow,last_unsubscribe_at:sent.sent_at}),'Do not contact');
});

test('status, edit time or a partial send never complete a timeline or authorise a chase', () => {
  for (const status of ['sent','followup_due']) {
    for (const change of [{gmail_message_id:null},{gmail_message_id:'\t '},{sent_at:null},
      {sent_at:'2999-01-01T12:00:00Z'},{sent_at:'2025-02-30T12:00:00Z'}]) {
      const lead = {...follow,status,updated_at:sent.sent_at,...change};
      assert.equal(outreachFolderFor(lead),'review');
      assert.equal(outreachTimelineFor(lead)[3].state,'error');
      assert.equal(outreachStatusLabel(lead),'Check history');
      assert.match(outreachStatusGuidance(lead),/Do not retry/);
      assert.equal(canSendInitial(lead),false);
    }
  }
  assert.equal(outreachTimelineFor({status:'replied',updated_at:sent.sent_at})[3].state,'error');
  assert.equal(outreachTimelineFor({...sent,follow_up_step:1})[3].label,'Initial email sent');
  for (const change of [{last_reply_at:sent.sent_at},{last_unsubscribe_at:sent.sent_at},
    {send_claimed_at:sent.sent_at},{gmail_thread_id:' '},{follow_up_enabled:false}]) {
    assert.equal(outreachFolderFor({...follow,...change}),'review');
  }
});

test('stale site contacts return to review without rewriting outreach history', () => {
  const lead={status:'approved',recipient_name:'Sam Test',recipient_email:'buyer@example.test',company_name:'Example'};
  const site={site_manager_name:'Sam Test',marker_email:'Buyer@example.test',main_contractor:'EXAMPLE'};
  const folder=project=>outreachFolderFor(lead,matchesListedContact(lead,project));
  assert.equal(folder(site),'ready');
  assert.equal(folder({...site,main_contractor:null,client:'Example'}),'ready');
  for(const change of [{marker_email:null},{marker_email:'new@example.test'},
    {site_manager_name:'Sam Other'},{site_manager_name:undefined},{main_contractor:'Other'}]){
    assert.equal(folder({...site,...change}),'review');
  }
  assert.equal(outreachFolderFor({status:'followup_due'},false),'review');
  assert.equal(outreachFolderFor(sent,false),'review');
});

test('only queued, approved and failed drafts are eligible for an initial send', () => {
  for (const status of ['queued', 'approved', 'failed']) {
    assert.equal(canSendInitial(status), true, status);
  }
  assert.equal(
    canSendInitial({ status: 'failed', gmail_message_id: 'existing-gmail-message' }),
    false,
    'a failed follow-up must not become a new initial send',
  );
  for (const status of ['reviewing', 'sending', 'sent', 'followup_due', 'replied', 'bounced', 'suppressed', 'skipped', 'reconciliation_required']) {
    assert.equal(canSendInitial(status), false, status);
  }
});

test('unresolved CRM links stay out of ready without hiding suppression or rewriting sent history', () => {
  for (const problem of [{attio_sync_error:'internal detail'}, {attio_sync_error:''},
    {attio_record_id:'a',attio_project_record_id:'b'}, {attio_record_id:' '}]) {
    const lead = {status:'approved',...problem};
    assert.equal(canSendInitial(lead),false);
    assert.equal(outreachFolderFor(lead),'review');
    assert.equal(outreachStatusLabel(lead),'Review Attio link');
    assert.match(outreachStatusGuidance(lead),/Attio/);
    assert.equal(outreachTimelineFor(lead)[2].state,'error');
    assert.doesNotMatch(JSON.stringify(outreachTimelineFor(lead)),/internal detail/);
    assert.equal(outreachStatusLabel({...lead,last_unsubscribe_at:sent.sent_at}),'Do not contact');
    assert.equal(outreachStatusLabel({...sent,...problem}),'Waiting for reply');
  }
});

test('keeps outreach records in their operational folders', () => {
  assert.equal(outreachFolderFor({status: 'queued'}), 'review');
  assert.equal(outreachFolderFor({status: 'failed'}), 'review');
  assert.equal(outreachFolderFor({status: 'approved'}), 'ready');
  assert.equal(outreachFolderFor(sent), 'waiting');
  assert.equal(outreachFolderFor(follow), 'followup');
  assert.equal(outreachFolderFor({status: 'sending'}), 'review');
  assert.equal(outreachFolderFor({status: 'reconciliation_required'}), 'review');
});

test('timeline distinguishes pending, completed and failed integration steps', () => {
  const pending = outreachTimelineFor({
    status: 'queued',
    created_at: '2026-07-29T09:00:00Z',
    email_subject: 'Subject',
    email_body: 'Body',
  });
  assert.deepEqual(pending.map(item => item.state), ['complete', 'complete', 'pending', 'pending']);

  const failed = outreachTimelineFor({
    status: 'failed',
    created_at: '2026-07-29T09:00:00Z',
    email_subject: 'Subject',
    email_body: 'Body',
    attio_sync_error: 'Attio unavailable',
  });
  assert.equal(failed[2].state, 'error');
  assert.equal(failed[2].label, 'Review Attio link');
  assert.equal(failed[3].state, 'error');

  const sent = outreachTimelineFor({
    status: 'sent',
    created_at: '2026-07-29T09:00:00Z',
    email_subject: 'Subject',
    email_body: 'Body',
    attio_record_id: 'attio-project',
    gmail_message_id: 'gmail-message',
    sent_at: '2026-07-29T10:00:00Z',
  });
  assert.deepEqual(sent.map(item => item.state), ['complete', 'complete', 'complete', 'complete']);

  const reconciliation = outreachTimelineFor({
    status: 'reconciliation_required',
    created_at: '2026-07-29T09:00:00Z',
    email_subject: 'Subject',
    email_body: 'Body',
    attio_record_id: 'attio-project',
  });
  assert.equal(reconciliation[3].state, 'error');
  assert.match(reconciliation[3].detail, /Check Gmail/);
});
