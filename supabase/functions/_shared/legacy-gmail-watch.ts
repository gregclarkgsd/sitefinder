import { verifiedGmailToken } from './legacy-gmail-identity.ts';
import { legacyGmailKeys } from './legacy-jobs.ts';
import { watchRenewalUpdate } from './gmail-reliability.js';
import { readPages } from './read-pages.js';
import { currentOperator } from './legacy-scopes.ts';

export function activeMailboxes(db: any) {
  return readPages((options: object) => db.from('outreach_mailbox_state')
    .select('mailbox_email,connected_at,connected_by,gmail_history_id,refresh_token_ciphertext,refresh_token_iv',options)
    .eq('is_active', true), 'mailbox_email');
}

export async function renewMailbox(db: any, mailbox: any, topicName: string) {
  const mailboxEmail = String(mailbox.mailbox_email || '').trim().toLowerCase();
  if (!mailboxEmail.endsWith('@gsdecorating.com') || mailboxEmail !== mailbox.mailbox_email ||
      !(Date.parse(mailbox.connected_at) <= Date.now()) ||
      typeof mailbox.gmail_history_id !== 'string' || !/^[1-9]\d*$/.test(mailbox.gmail_history_id)) {
    return {ok:false, mailbox_email:mailboxEmail, error:'Reconcile this mailbox before renewing its watch'};
  }
  const owner = () => currentOperator(db,mailbox.connected_by,'mailbox');
  const denied = {ok:false, mailbox_email:mailboxEmail, error:'Review the current mailbox owner and permissions'};
  if ((await owner())?.email !== mailboxEmail) return denied;
  if (!topicName || legacyGmailKeys()?.topic !== topicName)
    return {ok:false, mailbox_email:mailboxEmail, error:'Watch configuration unavailable'};
  try {
    const token = await verifiedGmailToken(db, mailbox, mailboxEmail);
    if ((await owner())?.email !== mailboxEmail) return denied;
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/watch', {
      method: 'POST', redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicName, labelIds: ['INBOX'], labelFilterBehavior: 'include' }),
      signal: AbortSignal.timeout(25_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(String(body?.error?.message || `Gmail returned ${response.status}`));
    }

    // A successful provider response cannot renew a withdrawn operator grant.
    if ((await owner())?.email !== mailboxEmail) return denied;
    const update = watchRenewalUpdate(body, new Date().toISOString());
    const { data, error } = await db
      .from('outreach_mailbox_state')
      .update(update)
      .eq('connected_by', mailbox.connected_by)
      .eq('mailbox_email', mailboxEmail)
      .eq('connected_at', mailbox.connected_at)
      .eq('is_active', true)
      .select('mailbox_email')
      .maybeSingle();
    if (error) throw new Error(`Could not persist Gmail watch renewal: ${error.message}`);
    if (!data) throw new Error('Mailbox changed or disconnected before watch renewal was saved');

    return {
      ok: true,
      mailbox_email: mailboxEmail,
      watch_expiration: update.watch_expiration,
    };
  } catch {
    // Keep raw credential, provider and database errors out of the mailbox
    // listing and scheduler response.
    const message = 'Gmail watch renewal failed. Check the connection and expiry.';
    const { data, error: persistenceError } = await db
      .from('outreach_mailbox_state')
      .update({
        last_error: message,
        updated_at: new Date().toISOString(),
      })
      .eq('connected_by', mailbox.connected_by)
      .eq('mailbox_email', mailboxEmail)
      .eq('connected_at', mailbox.connected_at)
      .eq('is_active', true)
      .select('mailbox_email')
      .maybeSingle();
    return {
      ok: false,
      mailbox_email: mailboxEmail,
      error: message,
      error_persisted: Boolean(data) && !persistenceError,
      ...(persistenceError
        ? { persistence_error: 'Could not save mailbox error' }
        : !data
          ? { persistence_error: 'Mailbox changed or disconnected before its error could be saved' }
          : {}),
    };
  }
}
