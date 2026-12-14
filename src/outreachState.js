import {consistentAttioLinks, hasPriorContact, stopFields} from '../supabase/functions/_shared/initial-contact.js';
import {needsHistoryReview} from './projectInbox.js';
import {authorHold} from '../supabase/functions/_shared/gmail-author.js';

export function needsSenderReview(lead) {
  return lead?.status === 'reconciliation_required' && lead.send_error === authorHold;
}

const INITIAL_SEND_STATUSES = new Set(['queued', 'approved', 'failed']);

// The draft's own history is not the entire project history. This only
// narrows the UI; it cannot authorise delivery or replace send-time checks.
export function projectAllowsInitial(summary, existingDraft = false) {
  return summary?.group === (existingDraft ? 'queued' : 'none') &&
    !summary.contacted && !summary.last && !summary.next && !summary.quoteReview &&
    !summary.queued && summary.label !== 'History unavailable';
}

export function canSendInitial(status) {
  const lead = status && typeof status === 'object' ? status : { status };
  return INITIAL_SEND_STATUSES.has(String(lead.status || ''))
    && (lead.follow_up_step ?? 0) === 0
    && consistentAttioLinks(lead)
    && !hasPriorContact(lead);
}

function displayStatus(lead, now = Date.now()) {
  if (!lead) return '';
  if (lead.status === 'suppressed' || lead.last_unsubscribe_at != null) return 'suppressed';
  if (INITIAL_SEND_STATUSES.has(lead.status) && !hasPriorContact(lead) &&
      !consistentAttioLinks(lead)) return 'check_attio';
  if (['reconciliation_required','failed','bounced','sending'].includes(lead.status)) return lead.status;
  if (lead.last_bounce_at != null || needsHistoryReview(lead, now)
      || (lead.status !== 'replied' && stopFields.some(key => lead[key] != null))
      || (INITIAL_SEND_STATUSES.has(lead.status) && !canSendInitial(lead))) return 'check_history';
  return lead.status;
}

export function outreachFolderFor(lead, cleared = true) {
  if (!cleared) return 'review';
  const status = displayStatus(lead);
  if (lead?.status === 'approved' && canSendInitial(lead)) return 'ready';
  if (status === 'followup_due') return 'followup';
  if (status === 'sent') return 'waiting';
  return 'review';
}

export function outreachStatusLabel(lead) {
  const status = displayStatus(lead);
  return {
    queued: 'Needs review',
    reviewing: 'Needs review',
    approved: 'Ready to send',
    check_attio: 'Review Attio link',
    check_history: 'Check history',
    sending: 'Send not confirmed',
    sent: 'Waiting for reply',
    followup_due: 'Review follow-up',
    skipped: 'Saved for later',
    replied: 'Replied',
    bounced: 'Bounced',
    failed: 'Failed',
    reconciliation_required: 'Reconciliation required',
    suppressed: 'Do not contact',
  }[status] || status || 'Status unknown';
}

function step(id, label, state, detail) {
  return { id, label, state, detail };
}

export function outreachTimelineFor(lead = {}) {
  const created = lead.created_at
    ? step('found', 'New project found', 'complete', lead.created_at)
    : step('found', 'New project found', 'pending', 'Discovery time not recorded');

  const draftReady = Boolean(
    String(lead.email_subject || '').trim()
    && String(lead.email_body || '').trim(),
  );
  const draft = draftReady
    ? step('draft', 'Email draft ready', 'complete', lead.updated_at || lead.created_at)
    : step('draft', 'Email draft ready', 'pending', 'Draft incomplete');

  let attio = step('attio', 'Project linked to Attio', 'pending', 'CRM sync pending');
  if (!consistentAttioLinks(lead)) {
    attio = step('attio', 'Review Attio link', 'error', 'Confirm the project and contact in Attio');
  } else if (lead.attio_record_id) {
    attio = step(
      'attio',
      'Project linked to Attio',
      'complete',
      lead.attio_synced_at || 'Linked',
    );
  }

  const status = displayStatus(lead);
  let email = step('email', 'Email status', 'pending', outreachStatusLabel(lead));
  if (status === 'suppressed') {
    email = step('email', 'Email status', 'error', 'Do not contact');
  } else if (status === 'check_attio') {
    email = step('email', 'Email on hold', 'error', 'Check the Attio link first');
  } else if (status === 'check_history') {
    email = step('email', 'Check history', 'error', 'Check Gmail before taking any further action');
  } else if (status === 'failed') {
    email = step('email', 'Email status', 'error', 'Send failed');
  } else if (needsSenderReview(lead)) {
    email = step('email', 'Check sender', 'error', 'Follow-up paused');
  } else if (lead.status === 'reconciliation_required') {
    email = step('email', 'Email status', 'error', 'Check Gmail before taking any further action');
  } else if (lead.status === 'bounced') {
    email = step('email', 'Email delivery', 'error', 'Email bounced');
  } else if (status === 'replied') {
    email = step('email', 'Reply received', 'complete', lead.last_reply_at);
  } else if (status === 'sent' || status === 'followup_due') {
    email = step('email', 'Initial email sent', 'complete', lead.sent_at);
  }

  return [created, draft, attio, email];
}

export function outreachStatusGuidance(lead) {
  const status = displayStatus(lead);
  return {
    reviewing: 'This draft is still being prepared and cannot be sent yet.',
    check_attio: 'Check the project and contact in Attio. Have the saved link reconciled before sending.',
    check_history: 'The email history is incomplete or conflicting. Do not retry. Check Gmail and reconcile this record first.',
    sending: 'The send result is not yet recorded. Do not retry. Refresh and check Gmail.',
    sent: 'An initial send is recorded. Check the original thread for replies before any further contact.',
    followup_due: 'Check the thread and the current buyer. A review date does not confirm a scheduled send.',
    replied: 'A reply has been recorded. No further automated follow-up will be sent.',
    bounced: 'This email bounced. Check the contact before creating any new outreach.',
    suppressed: 'This address is on the do-not-contact list and cannot be emailed.',
    skipped: 'This outreach has been saved for later and is not eligible to send.',
    failed: 'A previous email action failed after this thread was created. Check Gmail and the project history before taking another action.',
    reconciliation_required: 'SiteFinder could not confirm the final Gmail state. Do not retry. Check Gmail and reconcile this record first.',
  }[status] || 'This outreach record is not eligible for an initial email.';
}
