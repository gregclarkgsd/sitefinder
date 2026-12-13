import { watchRenewalUpdate } from './gmail-reliability.js';
import { readPages } from './read-pages.js';

export function activeMailboxes(db: any) {
  return readPages((options: object) => db.from('outreach_mailbox_state')
    .select('mailbox_email,connected_at,gmail_history_id,refresh_token_ciphertext,refresh_token_iv',options)
    .eq('is_active', true), 'mailbox_email');
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function decryptRefreshToken(mailbox: any) {
  const secret = Deno.env.get('MAILBOX_ENCRYPTION_KEY');
  if (!secret || !mailbox?.refresh_token_ciphertext || !mailbox?.refresh_token_iv) {
    throw new Error('The selected GSD mailbox is not connected');
  }
  const rawKey = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(mailbox.refresh_token_iv) },
    key,
    base64ToBytes(mailbox.refresh_token_ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}

async function accessToken(mailbox: any) {
  const clientId = Deno.env.get('GMAIL_CLIENT_ID');
  const clientSecret = Deno.env.get('GMAIL_CLIENT_SECRET');
  const refreshToken = await decryptRefreshToken(mailbox);
  if (!clientId || !clientSecret || !refreshToken) throw new Error('GSD Gmail OAuth is not configured');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(String(body.error_description || body.error || 'Could not connect to GSD Gmail'));
  }
  return String(body.access_token);
}

export async function renewMailbox(db: any, mailbox: any, topicName: string) {
  const mailboxEmail = String(mailbox.mailbox_email || '').trim().toLowerCase();
  if (!mailboxEmail.endsWith('@gsdecorating.com') || !mailbox.connected_at ||
      !/^\d+$/.test(mailbox.gmail_history_id || '')) {
    return {ok:false, mailbox_email:mailboxEmail, error:'Reconcile this mailbox before renewing its watch'};
  }
  try {
    const token = await accessToken(mailbox);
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

    const update = watchRenewalUpdate(body, new Date().toISOString());
    const { data, error } = await db
      .from('outreach_mailbox_state')
      .update(update)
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
