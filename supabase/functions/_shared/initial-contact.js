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

// An unsynced draft can have no ID. Once a link is claimed, all known
// spellings on the reviewed draft, saved lead and receipt must agree.
export function consistentAttioLinks(...rows) {
  const ids = rows.flatMap(row => [row.attio_record_id, row.attio_project_record_id])
    .filter(value => value != null);
  return rows.every(row => row.attio_sync_error == null) &&
    ids.every(id => typeof id === 'string' && id.trim() !== '' && id === id.trim() && id === ids[0]);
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

// Legacy drafts snapshot the listed contact, not a separately verified buyer.
// Never combine an old address with a replacement manager's details or switch
// the recipient under an existing approval. Missing fields in a projection
// are distinct from a database NULL.
export function matchesListedContact(lead, site) {
  const normal = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
  return singleMailbox(lead?.recipient_email) && singleMailbox(site?.marker_email)
    && lead.recipient_email.toLowerCase() === site.marker_email.toLowerCase()
    && lead.recipient_name !== undefined && site.site_manager_name !== undefined
    && (lead.recipient_name === null) === (site.site_manager_name === null)
    && normal(lead.recipient_name) === normal(site.site_manager_name)
    && Boolean(normal(lead.company_name))
    && normal(lead.company_name) === normal(site.main_contractor ?? site.client);
}
