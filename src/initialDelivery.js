import { approvalDigest, consistentAttioLinks, matchesApproval } from '../supabase/functions/_shared/initial-contact.js';
import { pairedSend, recordedAt } from './projectInbox.js';

function holdForAttio() {
  const message = 'Review the Attio project and contact links before trying again.';
  return {link:{attio_sync_error:message}, error:message + ' No email was requested.'};
}

// Use the persisted approval (including the database timestamp representation).
// The CRM handoff must return the next revision of this exact lead.
export async function deliverApprovedDraft(invoke, reviewed, saved) {
  let link;
  try {
    const approval = await approvalDigest(reviewed);
    const request = {lead_id: reviewed.id, revision: saved.updated_at, approval};
    if (!await matchesApproval(saved, reviewed.approved_by, request)) {
      return {error:'Approval changed. Refresh and review the draft again. No email was requested.'};
    }
    if (!consistentAttioLinks(reviewed, saved)) return holdForAttio();
    const crm = await invoke('sync-approved-leads-to-attio', {body: request});
    const receipt = crm?.data;
    const checkedAt = Date.now();
    if (crm?.error || receipt?.error || receipt?.ok !== true || receipt.lead_id !== reviewed.id ||
        !receipt.attio_record_id || receipt.attio_project_record_id !== receipt.attio_record_id ||
        !consistentAttioLinks(reviewed, saved, receipt) ||
        !recordedAt(receipt.revision, checkedAt) || !recordedAt(receipt.attio_synced_at, checkedAt) ||
        Date.parse(receipt.revision) !== Date.parse(receipt.attio_synced_at) ||
        !recordedAt(saved.updated_at, Date.parse(receipt.revision))) {
      return holdForAttio();
    }
    link = {
      attio_record_id: receipt.attio_record_id,
      attio_project_record_id: receipt.attio_record_id,
      attio_company_record_id: receipt.attio_company_record_id || null,
      attio_person_record_id: receipt.attio_person_record_id || null,
      attio_synced_at: receipt.attio_synced_at,
      attio_sync_error: null,
      updated_at: receipt.revision,
    };
    const {data,error} = await invoke('send-approved-outreach', {
      body: {...request, revision:receipt.revision, attio_record_id:receipt.attio_record_id,
        mode:'initial',follow_up:reviewed.follow_up_enabled},
    });
    const result = error?.context ? await error.context.clone().json() : data;
    if (result?.lead_id === reviewed.id && result.attio_blocked === true &&
        result.email_sent === false && !result.gmail_message_id && !result.ok &&
        result.reconciliation_required == null) {
      return {link:{...link,attio_sync_error:'Review the Attio link.'},
        error:'No email sent. The Attio link could not be confirmed. Review the project before trying again.'};
    }
    if (result?.lead_id === reviewed.id && result.reconciliation_required === true) {
      const confirmed = result.email_sent === true && typeof result.gmail_message_id === 'string' &&
        Boolean(result.gmail_message_id.trim());
      if (confirmed) return {
        link, sent:true, reconciliationRequired:true, receipt:result,
        error:'Gmail reports the email was sent, but the record is incomplete. Do not retry. Reconcile the project first.',
      };
      if (result.email_sent === false && !result.gmail_message_id) return {
        link, reconciliationRequired:true,
        error:'The send was stopped. Check the project and do-not-contact list before taking any further action.',
      };
    }
    if (result?.lead_id === reviewed.id && result.reconciliation_required === false) {
      if (result.presend_blocked === true && result.email_sent === false &&
          result.retry_safe === false && !result.gmail_message_id && !result.ok) {
        return {link, reconciliationRequired:true,
          error:result.reply_tracking_blocked === true
            ? 'No email sent. Check reply tracking and reconcile the mailbox history before sending.'
            : 'No email sent. Review the sender, contact history and daily allowance before retrying.'};
      }
      const now = Date.now();
      if (!error && !result.error && result.ok === true && result.email_sent === true && result.retry_safe === false &&
          result.follow_up_step === 0 && pairedSend(result, now) && recordedAt(result.revision, now) &&
          Date.parse(result.sent_at) >= Date.parse(receipt.revision) &&
          Date.parse(result.revision) >= Date.parse(result.sent_at)) {
        return {link, sent:true, receipt:result};
      }
      if (result.email_sent === false && result.retry_safe === true && !result.gmail_message_id && !result.ok) {
        return {link, error:'Gmail did not send the email. Refresh and review the draft before trying again.'};
      }
    }
  } catch {
    if (!link) return holdForAttio();
  }
  // A timeout or malformed response may follow a successful send. Never
  // manufacture a sent timestamp or leave a one-click retry on this screen.
  return {
    link, reconciliationRequired:true,
    error:'Delivery could not be confirmed. Do not retry. Check Gmail and reconcile this project first.',
  };
}
