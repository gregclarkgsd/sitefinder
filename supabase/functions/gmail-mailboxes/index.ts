import { legacyBoundary, legacyOperator } from '../_shared/legacy-boundary.js';
import { currentOperator, scopedOperator } from '../_shared/legacy-scopes.ts';
import { verifyGmailAddress } from '../_shared/legacy-gmail-identity.ts';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.7';
import { initialWatchState, latestHistoryCursor } from '../_shared/gmail-reliability.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// Bind the single-use state to this operator and connection generation.
// Do not bind the history cursor: a concurrent reply can legitimately move it.
async function setupSnapshot(db: SupabaseClient, operator: {id:string,email:string}, nonce:string) {
  const {data: prior, error} = await db.from('outreach_mailbox_state')
    .select('is_active,connected_at,gmail_history_id,connected_by')
    .eq('mailbox_email', operator.email)
    .maybeSingle();
  if (error || (prior && (prior.connected_by !== operator.id ||
      typeof prior.is_active !== 'boolean' || typeof prior.connected_at !== 'string' ||
      !Number.isFinite(Date.parse(prior.connected_at))))) return null;
  const generation = prior ? [prior.is_active, prior.connected_at] : null;
  const binding = await digest(JSON.stringify([nonce,operator.id,operator.email,generation]));
  return {prior, state: nonce + '.' + binding};
}

async function encryptionKey() {
  const secret = Deno.env.get('MAILBOX_ENCRYPTION_KEY');
  if (!secret || secret.length < 32) throw new Error('Mailbox encryption is not configured');
  const keyBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
}

async function encryptRefreshToken(refreshToken: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await encryptionKey(),
    new TextEncoder().encode(refreshToken),
  );
  return {
    refresh_token_ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    refresh_token_iv: bytesToBase64(iv),
  };
}

async function authenticatedUser(req: Request, supabaseUrl: string, anonKey: string) {
  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser();
  return error ? null : data.user;
}

function setupReturn() {
  const site = Deno.env.get('SITEFINDER_URL');
  if (Deno.env.get('SITEFINDER_LEGACY_MAILBOX_SETUP') !== 'enabled' ||
      Deno.env.get('SITEFINDER_LEGACY_WATCH') !== 'enabled' || !site || !URL.canParse(site)) return null;
  const url = new URL(site);
  if (url.protocol !== 'https:' || (site !== url.origin && site !== url.origin + '/')) return null;
  return url.origin + '/?view=outreach';
}

function setupResult(destination: string, status: 'connected' | 'error') {
  const url = new URL(destination);
  url.searchParams.set('gmail', status);
  return new Response(null, {status: 302, headers: {
    Location: url.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  }});
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const clientId = Deno.env.get('GMAIL_CLIENT_ID');
  const clientSecret = Deno.env.get('GMAIL_CLIENT_SECRET');
  const topicName = Deno.env.get('GMAIL_PUBSUB_TOPIC');
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: 'Mailbox service is not configured' }, 503);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const redirectUri = `${supabaseUrl}/functions/v1/gmail-mailboxes`;

  if (req.method === 'GET') {
    const destination = setupReturn();
    if (!destination) return json({ error: 'Mailbox setup unavailable' }, 503);
    const url = new URL(req.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state || !/^[\w-]{43}\.[a-f0-9]{64}$/.test(state) || url.searchParams.has('error') ||
        url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1 ||
        !clientId || !clientSecret || !topicName) {
      return new Response('Invalid Gmail OAuth callback', { status: 400 });
    }
    const stateHash = await digest(state);
    const { data: oauthState, error: stateError } = await db
      .from('outreach_oauth_states')
      .delete()
      .eq('state_hash', stateHash)
      .gt('expires_at', new Date().toISOString())
      .select('*')
      .maybeSingle();
    if (stateError) {
      return new Response('The Gmail connection state could not be verified.', { status: 502 });
    }
    if (!oauthState) return new Response('This Gmail connection link has expired or was already used.', { status: 400 });

    try {
      if (oauthState.return_to !== destination || !oauthState.requested_by) return setupResult(destination, 'error');
      const owner = () => currentOperator(db, oauthState.requested_by, 'mailbox');
      const operator = await owner();
      if (!operator) return setupResult(destination, 'error');
      const snapshot = await setupSnapshot(db, operator, state.split('.')[0]);
      if (snapshot?.state !== state) return setupResult(destination, 'error');
      const {prior} = snapshot;
      if (prior?.is_active) latestHistoryCursor(prior.gmail_history_id);
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        redirect: 'error',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const tokens = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || tokens?.token_type !== 'Bearer' ||
          typeof tokens.access_token !== 'string' || !tokens.access_token ||
          typeof tokens.refresh_token !== 'string' || !tokens.refresh_token) {
        throw new Error('Google did not return an offline mailbox connection');
      }
      const profileResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        redirect: 'error',
        headers: { Authorization: `Bearer ${tokens.access_token}` },
        signal: AbortSignal.timeout(20_000),
      });
      const profile = await profileResponse.json().catch(() => ({}));
      const mailboxEmail = typeof profile?.email === 'string' ? profile.email.toLowerCase() : '';
      if (!profileResponse.ok || profile?.verified_email !== true || mailboxEmail !== operator.email) {
        throw new Error('Operator mailbox required');
      }
      await verifyGmailAddress(tokens.access_token, mailboxEmail);
      const encrypted = await encryptRefreshToken(String(tokens.refresh_token));
      // Neither the original OAuth state nor Google's verified profile
      // proves the requester still has the operator grant.
      if ((await owner())?.email !== mailboxEmail ||
          (await setupSnapshot(db, operator, state.split('.')[0]))?.state !== state)
        return setupResult(destination, 'error');
      const watchResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/watch', {
        redirect: 'error',
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ topicName, labelIds: ['INBOX'], labelFilterBehavior: 'include' }),
        signal: AbortSignal.timeout(25_000),
      });
      const watch = await watchResponse.json().catch(() => ({}));
      if (!watchResponse.ok) throw new Error('Could not start Gmail reply tracking');
      if ((await owner())?.email !== mailboxEmail) return setupResult(destination, 'error');

      const connectedAt = new Date().toISOString();
      const watchState = initialWatchState(watch, connectedAt);
      const connection = {
        mailbox_email: mailboxEmail,
        connected_by: oauthState.requested_by,
        display_name: String(profile.name || mailboxEmail),
        ...encrypted,
        is_active: true,
        connected_at: connectedAt,
        watch_expiration: watchState.watch_expiration,
        last_error: null,
        updated_at: connectedAt,
        // Omit the cursor entirely for an active connection. A concurrent
        // webhook may already have committed a newer checkpoint.
        ...(prior?.is_active ? {} : {gmail_history_id:watchState.gmail_history_id}),
      };
      const table = db.from('outreach_mailbox_state');
      if (prior) {
        const update = table.update(connection)
          .eq('connected_by', operator.id)
          .eq('mailbox_email', mailboxEmail)
          .eq('is_active', prior.is_active);
        const guarded = update.eq('connected_at', prior.connected_at);
        const {data, error} = await guarded.select('mailbox_email').maybeSingle();
        if (error || !data) throw new Error('Mailbox changed during setup. Check its status before reconnecting.');
      } else {
        const {error} = await table.insert(connection);
        if (error) throw new Error('Could not confirm the new mailbox. Check its status before reconnecting.');
      }
      return setupResult(destination, 'connected');
    } catch {
      return setupResult(destination, 'error');
    }
  }

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const account = await authenticatedUser(req, supabaseUrl, anonKey);
  if (!account) return json({ error: 'Authorised GSD account required' }, 403);
  const requestBody = await req.json().catch(() => ({}));
  const action = String(requestBody?.action || 'list');
  // Removing a setup grant must never prevent the owner disconnecting.
  const user = action === 'disconnect' ? legacyOperator(account) : scopedOperator(account, 'mailbox');
  if (!user) return json({ error: 'Authorised GSD account required' }, 403);

  if (action === 'list') {
    const { data, error } = await db
      .from('outreach_mailbox_state')
      .select('mailbox_email,display_name,is_active,connected_at,watch_expiration,last_error')
      .eq('connected_by', user.id)
      .eq('mailbox_email', user.email)
      .eq('is_active', true)
      .order('mailbox_email');
    if (error) return json({ error: error.message }, 502);
    return json({ mailboxes: data || [] });
  }

  if (action === 'begin') {
    const destination = setupReturn();
    if (!destination) return json({ error: 'Mailbox setup unavailable' }, 503);
    if (!clientId || !clientSecret || !topicName) return json({ error: 'Google OAuth is not configured yet' }, 503);
    await encryptionKey();
    const nonce = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const snapshot = await setupSnapshot(db, user, nonce);
    if (!snapshot) return json({error:'Check mailbox ownership and connection before setup'},409);
    const {state} = snapshot;
    const { error: cleanupError } = await db
      .from('outreach_oauth_states')
      .delete()
      .lt('expires_at', new Date().toISOString());
    if (cleanupError) return json({ error: `Could not clean up expired OAuth states: ${cleanupError.message}` }, 502);
    const { error } = await db.from('outreach_oauth_states').insert({
      state_hash: await digest(state),
      requested_by: user.id,
      return_to: destination,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (error) return json({ error: error.message }, 502);
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent select_account',
      login_hint: user.email,
      scope: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/gmail.send',
      ].join(' '),
      state,
    }).toString();
    return json({ auth_url: authUrl.toString() });
  }

  if (action === 'disconnect') {
    const mailboxEmail = String(requestBody.mailbox_email || '').trim().toLowerCase();
    if (mailboxEmail !== user.email) return json({ error: 'Operator mailbox required' }, 403);
    const { data, error } = await db.from('outreach_mailbox_state').update({
      is_active: false,
      refresh_token_ciphertext: null,
      refresh_token_iv: null,
      gmail_history_id: null,
      watch_expiration: null,
      updated_at: new Date().toISOString(),
    }).eq('mailbox_email', mailboxEmail)
      .eq('connected_by', user.id)
      .eq('is_active', true)
      .select('mailbox_email')
      .maybeSingle();
    if (error) return json({ error: error.message }, 502);
    if (!data) return json({ error: 'Connected GSD mailbox not found' }, 404);
    return json({ ok: true });
  }

  return json({ error: 'Unknown action' }, 400);
});
