import { singleMailbox } from './initial-contact.js';
import { replyTrackingCurrent } from './gmail-reliability.js';

// Legacy single-company handlers only. The Gmail address must match exactly;
// never treat an alias, display name or domain alone as proof of ownership.
function validAddress(value: unknown): value is string {
  return typeof value === 'string' && singleMailbox(value) &&
    value.endsWith('@gsdecorating.com');
}

export async function verifyGmailAddress(token: string, expected: string) {
  if (!validAddress(expected) || typeof token !== 'string' || !/^\S+$/.test(token)) {
    throw new Error('Invalid mailbox connection');
  }
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: {Authorization: 'Bearer ' + token},
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
  });
  const profile = response.ok ? await response.json().catch(() => null) : null;
  if (typeof profile?.emailAddress !== 'string' || profile.emailAddress.toLowerCase() !== expected) {
    throw new Error('Gmail did not confirm the selected mailbox');
  }
  return profile.historyId as unknown;
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function decryptRefreshToken(mailbox: any) {
  const secret = Deno.env.get('MAILBOX_ENCRYPTION_KEY');
  if (!secret || secret.length < 32 || !mailbox?.refresh_token_ciphertext || !mailbox?.refresh_token_iv) {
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

async function refresh(mailbox: any) {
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
  if (!response.ok || body?.token_type !== 'Bearer') throw new Error('Gmail refresh failed');
  return body.access_token;
}

// Re-read only the binding, not the token. Watch renewal updates updated_at
// but only a new connection changes connected_at.
export async function stillConnected(db: any, mailbox: any, forDelivery = false): Promise<boolean> {
  try {
    const {data, error} = await db.from('outreach_mailbox_state')
      .select(forDelivery
        ? 'mailbox_email,connected_at,connected_by,gmail_history_id,watch_expiration,last_error'
        : 'mailbox_email,connected_at,connected_by')
      .eq('mailbox_email', mailbox.mailbox_email)
      .eq('connected_at', mailbox.connected_at)
      .eq('is_active', true)
      .maybeSingle();
    return !error && data?.mailbox_email === mailbox.mailbox_email &&
      data.connected_at === mailbox.connected_at && data.connected_by === mailbox.connected_by &&
      (!forDelivery || (replyTrackingCurrent(data) && data.gmail_history_id === mailbox.gmail_history_id));
  } catch {
    return false;
  }
}

export async function verifiedGmailToken(db: any, mailbox: any, expected: string): Promise<string> {
  return (await verifiedGmailProfile(db,mailbox,expected)).token;
}

export async function verifiedGmailProfile(db: any, mailbox: any, expected: string) {
  try {
    if (!validAddress(expected) || mailbox.mailbox_email !== expected ||
        !mailbox.connected_at || !Number.isFinite(Date.parse(mailbox.connected_at))) {
      throw new Error();
    }
    const token = await refresh(mailbox);
    const historyId = await verifyGmailAddress(token, expected);
    if (!await stillConnected(db, mailbox)) throw new Error();
    return {token,historyId};
  } catch {
    // No upstream body, token or profile data in browser or scheduler responses.
    throw new Error('Could not verify the active Gmail mailbox. Check the connection.');
  }
}
