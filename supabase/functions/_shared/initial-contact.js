// Check the same persisted evidence before approval and at send claim time.
export const contactFields = ['gmail_message_id', 'gmail_thread_id', 'sent_at', 'last_reply_at'];

export function hasPriorContact(lead) {
  return contactFields.some(key => lead[key] != null);
}

export function requireNoPriorContact(query) {
  return contactFields.reduce((q, field) => q.is(field, null), query);
}
