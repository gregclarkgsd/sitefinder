// Check the same persisted evidence before approval and at send claim time.
export const stopFields = [
  'last_reply_at', 'last_bounce_at', 'last_unsubscribe_at', 'reply_message_id',
  'reply_outcome', 'send_claimed_at', 'send_error',
];
export const contactFields = [
  'gmail_message_id', 'gmail_thread_id', 'gmail_rfc_message_id', 'sent_at',
  'next_follow_up_at', ...stopFields,
];

export function hasPriorContact(lead) {
  return contactFields.some(key => lead[key] != null);
}

export function requireNoPriorContact(query) {
  return contactFields.reduce((q, field) => q.is(field, null), query);
}

// Revision changes during Attio sync. Keep the reviewed content stable across
// that transition, without putting draft text in requests or filter URLs.
// This is a consistency check, not a credential or proof of authorisation.
export async function approvalDigest(lead) {
  const values = [
    lead.id, lead.project_id, lead.recipient_email, lead.sender_email,
    lead.email_subject, lead.email_body, lead.follow_up_enabled,
    lead.approved_by, Date.parse(lead.approved_at), lead.recipient_name, lead.company_name,
    lead.project_name,
  ];
  const bytes = new TextEncoder().encode(JSON.stringify(values));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
}

export async function matchesApproval(lead, actor, request) {
  return lead.status === 'approved' && Boolean(actor) && lead.approved_by === actor
    && typeof lead.follow_up_enabled === 'boolean'
    && typeof lead.email_subject === 'string' && Boolean(lead.email_subject.trim())
    && !/[\r\n]/.test(lead.email_subject)
    && typeof lead.email_body === 'string' && Boolean(lead.email_body.trim())
    && [lead.recipient_email,lead.sender_email].every(singleMailbox)
    && Date.parse(lead.approved_at) <= Date.now()
    && Boolean(lead.updated_at) && lead.updated_at === request?.revision
    && lead.follow_up_step === 0 && !hasPriorContact(lead)
    && request?.approval === await approvalDigest(lead);
}

export function singleMailbox(value) {
  return typeof value === 'string' && /^[^@\s,;<>:\x00-\x1f\x7f]+@[^@\s,;<>:\x00-\x1f\x7f]+\.[a-z]{2,}$/i.test(value);
}
