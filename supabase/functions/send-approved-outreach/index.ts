import { approvalDigest, matchesApproval, requireNoPriorContact, singleMailbox, stopFields } from '../_shared/initial-contact.js';
import { legacyBoundary } from '../_shared/legacy-boundary.js';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import {
  buildSendClaimRelease,
  buildSendReconciliationState,
  buildSendClaimState,
  isUnknownGmailFailureStatus,
} from '../_shared/outreach-send-safety.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function cleanHeader(value: unknown) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

function base64Url(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function firstName(value: unknown) {
  return String(value || '').trim().split(/\s+/)[0] || 'there';
}

function followUpCopy(lead: any, step: number, senderName: string) {
  const greeting = `Hi ${firstName(lead.recipient_name)},`;
  const signoff = senderName || 'GSD Decorating';
  if (step === 1) {
    return `${greeting}

I wanted to follow up on my note about ${lead.project_name}.

GSD Decorating would be pleased to price the relevant painting, decorating or spray packages. Please let me know if you are the right person to speak with.

Kind regards,
${signoff}
GSD Decorating`;
  }
  return `${greeting}

Just a final follow-up regarding ${lead.project_name}.

If the package is still available, we would welcome the opportunity to introduce GSD and price the work. If it is not relevant, no problem at all and I will close this out.

Kind regards,
${signoff}
GSD Decorating`;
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

async function gmailAccessToken(mailbox: any) {
  const clientId = Deno.env.get('GMAIL_CLIENT_ID');
  const clientSecret = Deno.env.get('GMAIL_CLIENT_SECRET');
  const refreshToken = await decryptRefreshToken(mailbox);
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('GSD Gmail connection is not configured');
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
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

class GmailRequestError extends Error {
  outcomeUnknown: boolean;

  constructor(message: string, outcomeUnknown = false) {
    super(message);
    this.name = 'GmailRequestError';
    this.outcomeUnknown = outcomeUnknown;
  }
}

async function gmailRequest(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  outcomeUnknownOnNetworkFailure = false,
) {
  let response;
  try {
    response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: init.signal || AbortSignal.timeout(25_000),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new GmailRequestError(
      outcomeUnknownOnNetworkFailure
        ? `Gmail send outcome is unknown after a network failure: ${detail}`
        : `Gmail request failed before completion: ${detail}`,
      outcomeUnknownOnNetworkFailure,
    );
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GmailRequestError(
      String(body?.error?.message || `Gmail returned ${response.status}`).slice(0, 1000),
      outcomeUnknownOnNetworkFailure && isUnknownGmailFailureStatus(response.status),
    );
  }
  return body;
}

async function claimSend(
  db: any,
  lead: any,
  isFollowUp: boolean,
  followUpStep: number,
  actorId: string,
) {
  const claimedAt = new Date().toISOString();
  const claimState = buildSendClaimState(
    lead,
    isFollowUp,
    followUpStep,
    actorId,
    claimedAt,
  );
  let query = db
    .from('outreach_leads')
    .update(claimState.updates)
    .eq('id', lead.id)
    .eq('approved_by', lead.approved_by)
    .eq('approved_at', lead.approved_at)
    .eq('follow_up_enabled', lead.follow_up_enabled)
    .eq('updated_at', lead.updated_at);
  if (isFollowUp) {
    for (const field of stopFields) query = query.is(field, null);
    query = query
      .eq('status', lead.status)
      .eq('gmail_thread_id', lead.gmail_thread_id)
      .eq('gmail_message_id', lead.gmail_message_id)
      .eq('follow_up_step', Number(lead.follow_up_step || 0))
      .eq('next_follow_up_at', lead.next_follow_up_at);
  } else {
    query = requireNoPriorContact(query.eq('status', 'approved').eq('follow_up_step', 0));
  }
  const { data, error } = await query.select('*').maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    lead: data,
    claimedAt: String(data.send_claimed_at || claimedAt),
    version: String(data.updated_at || claimedAt),
    previous: claimState.previous,
  };
}

async function releaseSendClaim(db: any, claim: any, actorId: string) {
  const releasedAt = new Date().toISOString();
  const { data, error } = await db
    .from('outreach_leads')
    .update(buildSendClaimRelease(claim, actorId, releasedAt))
    .eq('id', claim.lead.id)
    .eq('status', 'sending')
    .eq('send_claimed_at', claim.claimedAt)
    .eq('updated_at', claim.version)
    .select('id')
    .maybeSingle();
  return {
    released: Boolean(data) && !error,
    error: error?.message || (!data ? 'send claim changed before it could be released' : null),
  };
}

async function markSendReconciliation(
  db: any,
  claim: any,
  actorId: string,
  message: string,
  providerFields: Record<string, unknown> = {},
  expectedStatus = 'sending',
  expectedVersion = claim.version,
) {
  const reconciledAt = new Date().toISOString();
  let query = db
    .from('outreach_leads')
    .update({
      ...buildSendReconciliationState(claim, actorId, reconciledAt, message),
      ...providerFields,
    })
    .eq('id', claim.lead.id)
    .eq('status', expectedStatus);
  if (expectedStatus === 'sending') {
    query = query.eq('send_claimed_at', claim.claimedAt);
  }
  if (expectedVersion) {
    query = query.eq('updated_at', expectedVersion);
  }
  const { data, error } = await query.select('id,updated_at').maybeSingle();
  return {
    persisted: Boolean(data) && !error,
    version: data?.updated_at || null,
    error: error?.message || (!data
      ? 'send state changed before reconciliation could be recorded'
      : null),
  };
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (Deno.env.get('SITEFINDER_LEGACY_DELIVERY') !== 'enabled')
    return json({ error: 'Legacy email delivery is disabled' }, 503);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: 'Outreach sending is not fully configured' }, 503);
  }

  const cronSecret = req.headers.get('x-sitefinder-cron-secret');
  const isCron = Boolean(
    cronSecret
    && Deno.env.get('OUTREACH_CRON_SECRET')
    && cronSecret === Deno.env.get('OUTREACH_CRON_SECRET'),
  );
  if (req.headers.has('x-sitefinder-cron-secret') && !isCron)
    return json({ error: 'Unauthorised' }, 401);
  let requestBody;
  try {
    requestBody = await req.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }
  // The legacy scheduler cannot grant approval or initiate a conversation.
  if (requestBody?.mode !== (isCron ? 'followup' : 'initial'))
    return json({ error: 'Unsupported delivery request' }, 403);
  const leadId = requestBody.lead_id;
  if (typeof leadId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(leadId))
    return json({ error: 'Valid lead_id required' }, 400);
  let authenticatedUserId = '';
  if (!isCron) {
    const authorization = req.headers.get('Authorization') || '';
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    const userEmail = String(userData.user?.email || '').toLowerCase();
    if (userError || !userData.user?.email_confirmed_at || userData.user.is_anonymous ||
        !userEmail.endsWith('@gsdecorating.com')) {
      return json({ error: 'Authorised GSD account required' }, 403);
    }
    authenticatedUserId = String(userData.user?.id || '');
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: lead, error: leadError } = await db
    .from('outreach_leads')
    .select('*,ccs_projects(is_active,site_closed,outreach_disposition)')
    .eq('id', leadId)
    .single();
  if (leadError || !lead) return json({ error: 'Outreach lead not found' }, 404);
  const project = Array.isArray(lead.ccs_projects) ? lead.ccs_projects[0] : lead.ccs_projects;
  if (project?.is_active !== true || project.site_closed !== false || project.outreach_disposition !== 'open')
    return json({error:'Review the project status before sending'},409);
  const isFollowUp = isCron;
  const actorId = authenticatedUserId || String(lead.approved_by || '');
  if (!actorId || !lead.updated_at || !(Date.parse(lead.approved_at) <= Date.now()) ||
      (!isFollowUp && !await matchesApproval(lead, authenticatedUserId, requestBody))) {
    return json({ error: 'Approval changed. Refresh and review the draft again.' }, 409);
  }
  if (!lead.attio_record_id || lead.attio_sync_error ||
      (!isFollowUp && Date.parse(lead.attio_synced_at) !== Date.parse(lead.updated_at))) {
    return json({ error: 'Complete the approved Attio Project handoff before sending email' }, 409);
  }
  const senderEmail = cleanHeader(lead.sender_email).toLowerCase();
  if (!singleMailbox(lead.sender_email) || !senderEmail.endsWith('@gsdecorating.com')) {
    return json({ error: 'Choose a connected GSD sending mailbox first' }, 409);
  }
  const { data: mailbox, error: mailboxError } = await db
    .from('outreach_mailbox_state')
    .select('*')
    .eq('mailbox_email', senderEmail)
    .eq('is_active', true)
    .maybeSingle();
  if (mailboxError || !mailbox) return json({ error: 'The selected GSD mailbox is not connected' }, 409);

  const recipient = cleanHeader(lead.recipient_email).toLowerCase();
  if (!singleMailbox(lead.recipient_email)) {
    return json({ error: 'A valid recipient email is required' }, 409);
  }
  const { data: suppression, error: suppressionError } = await db
    .from('outreach_suppressions')
    .select('id,reason')
    .eq('email', recipient)
    .maybeSingle();
  if (suppressionError) {
    return json({
      error: `The email was not sent because SiteFinder could not verify the do-not-contact register: ${
        suppressionError.message
      }`,
      email_sent: false,
      retry_safe: true,
      reconciliation_required: false,
    }, 502);
  }
  if (suppression || ['suppressed', 'replied', 'bounced'].includes(lead.status)) {
    return json({ error: suppression ? `Do not contact: ${suppression.reason}` : `Lead is ${lead.status}` }, 409);
  }

  if (isFollowUp) {
    if (lead.follow_up_enabled !== true || !['sent', 'followup_due'].includes(lead.status) ||
        !lead.gmail_message_id || !lead.gmail_thread_id || stopFields.some(field => lead[field] != null) ||
        requestBody.revision !== lead.updated_at || requestBody.step !== lead.follow_up_step) {
      return json({ error: 'Follow-up is not enabled for this lead' }, 409);
    }
    if (!(Date.parse(lead.sent_at) < Date.parse(lead.next_follow_up_at) &&
          Date.parse(lead.next_follow_up_at) <= Date.now())) {
      return json({ error: 'Follow-up is not due yet' }, 409);
    }
    if (![0, 1].includes(lead.follow_up_step)) {
      return json({ error: 'The approved follow-up sequence is complete' }, 409);
    }
  }

  const followUpStep = isFollowUp ? Number(lead.follow_up_step || 0) + 1 : 0;
  const subject = cleanHeader(
    isFollowUp ? `Re: ${String(lead.email_subject || '').replace(/^Re:\s*/i, '')}` : lead.email_subject,
  );
  const body = isFollowUp
    ? followUpCopy(lead, followUpStep, String(mailbox.display_name || '').trim())
    : String(lead.email_body || '').trim();
  if (!subject || !body) return json({ error: 'Approved email subject and body are required' }, 409);

  const headers = [
    `From: ${senderEmail}`,
    `To: ${recipient}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];
  if (isFollowUp && lead.gmail_rfc_message_id) {
    headers.push(`In-Reply-To: ${cleanHeader(lead.gmail_rfc_message_id)}`);
    headers.push(`References: ${cleanHeader(lead.gmail_rfc_message_id)}`);
  }
  const raw = `${headers.join('\r\n')}\r\n\r\n${body.replace(/\r?\n/g, '\r\n')}`;

  let accessToken;
  try {
    accessToken = await gmailAccessToken(mailbox);
  } catch (error) {
    return json({
      error: String(error instanceof Error ? error.message : error).slice(0, 1000),
      email_sent: false,
      retry_safe: true,
      reconciliation_required: false,
    }, 502);
  }

  let claim;
  try {
    claim = await claimSend(db, lead, isFollowUp, followUpStep, actorId);
  } catch (error) {
    return json({
      error: `The email was not sent because SiteFinder could not claim the lead: ${
        String(error instanceof Error ? error.message : error).slice(0, 900)
      }`,
      email_sent: false,
      retry_safe: true,
      reconciliation_required: false,
    }, 502);
  }
  if (!claim) {
    return json({
      error: 'Another send request already claimed or changed this lead',
      email_sent: false,
      retry_safe: false,
      reconciliation_required: false,
    }, 409);
  }

  // The access-token request may have taken several seconds. Re-read
  // suppression and compare the row actually claimed, even if an older
  // writer changed a draft without advancing updated_at.
  const check = await db.from('outreach_suppressions')
    .select('id').eq('email', recipient).maybeSingle();
  if (check.error || check.data || claim.lead.attio_record_id !== lead.attio_record_id ||
      claim.lead.attio_sync_error || await approvalDigest(claim.lead) !== await approvalDigest(lead)) {
    const message = 'Clearance or reviewed details changed. No Gmail request made. Review before retrying.';
    const reconciliation = await markSendReconciliation(db, claim, actorId, message);
    return json({
      lead_id:lead.id, error:message, email_sent:false, retry_safe:false,
      reconciliation_required:true, reconciliation_persisted:reconciliation.persisted,
    },409);
  }
  let sent;
  try {
    sent = await gmailRequest(accessToken, '/messages/send', {
      method: 'POST',
      body: JSON.stringify({
        raw: base64Url(raw),
        ...(isFollowUp && lead.gmail_thread_id ? { threadId: lead.gmail_thread_id } : {}),
      }),
    }, true);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 1000);
    if (error instanceof GmailRequestError && error.outcomeUnknown) {
      const reconciliation = await markSendReconciliation(
        db,
        claim,
        actorId,
        message,
      );
      return json({
        error: message,
        email_sent: null,
        retry_safe: false,
        reconciliation_required: true,
        reconciliation_persisted: reconciliation.persisted,
        reconciliation_error: reconciliation.error,
        lead_id: lead.id,
        lead_status: reconciliation.persisted ? 'reconciliation_required' : 'unknown',
      }, 502);
    }
    const release = await releaseSendClaim(db, claim, actorId);
    if (!release.released) {
      const reconciliationMessage = `${message}. Gmail rejected the request, but SiteFinder could not safely release the send claim: ${
        release.error || 'unknown persistence error'
      }`;
      const reconciliation = await markSendReconciliation(
        db,
        claim,
        actorId,
        reconciliationMessage,
      );
      return json({
        error: reconciliationMessage,
        email_sent: false,
        retry_safe: false,
        reconciliation_required: true,
        reconciliation_persisted: reconciliation.persisted,
        reconciliation_error: reconciliation.error,
        release_error: release.error,
        lead_id: lead.id,
        lead_status: reconciliation.persisted ? 'reconciliation_required' : 'unknown',
      }, 502);
    }
    return json({
      error: message,
      email_sent: false,
      retry_safe: true,
      reconciliation_required: false,
      lead_id: lead.id,
    }, 502);
  }

  if (!sent?.id) {
    const message = 'Gmail accepted the send request but returned no message identifier';
    const reconciliation = await markSendReconciliation(
      db,
      claim,
      actorId,
      message,
      sent?.threadId ? { gmail_thread_id: sent.threadId } : {},
    );
    return json({
      error: message,
      email_sent: true,
      retry_safe: false,
      reconciliation_required: true,
      reconciliation_persisted: reconciliation.persisted,
      reconciliation_error: reconciliation.error,
      lead_id: lead.id,
      lead_status: reconciliation.persisted ? 'reconciliation_required' : 'unknown',
    }, 502);
  }

  let messageIdHeader = null;
  try {
    const metadata = await gmailRequest(
      accessToken,
      `/messages/${encodeURIComponent(sent.id)}?format=metadata&metadataHeaders=Message-ID`,
    );
    messageIdHeader = (metadata?.payload?.headers || [])
      .find((header: any) => String(header.name).toLowerCase() === 'message-id')?.value || null;
  } catch {
    // The Gmail API send response is authoritative; metadata is optional.
  }
  const now = new Date();
  const sequenceComplete = followUpStep >= 2;
  const nextFollowUpAt = lead.follow_up_enabled && !sequenceComplete
    ? new Date(now.getTime() + 5 * 86400000).toISOString()
    : null;

  const { data: persistedLead, error: updateError } = await db.from('outreach_leads').update({
    status: 'sent',
    sender_email: senderEmail,
    sent_at: lead.sent_at || now.toISOString(),
    gmail_message_id: sent.id,
    gmail_thread_id: sent.threadId || lead.gmail_thread_id,
    gmail_rfc_message_id: messageIdHeader || lead.gmail_rfc_message_id,
    follow_up_step: followUpStep,
    next_follow_up_at: nextFollowUpAt,
    send_claimed_at: null,
    send_error: null,
    updated_at: now.toISOString(),
    updated_by: actorId,
  })
    .eq('id', lead.id)
    .eq('status', 'sending')
    .eq('send_claimed_at', claim.claimedAt)
    .eq('updated_at', claim.version)
    .select('id,updated_at')
    .maybeSingle();
  if (updateError || !persistedLead) {
    const message = `Email was sent, but lead status could not be finalised: ${
      updateError?.message || 'send claim changed before finalisation'
    }`;
    const reconciliation = await markSendReconciliation(
      db,
      claim,
      actorId,
      message,
      {
        sender_email: senderEmail,
        sent_at: lead.sent_at || now.toISOString(),
        gmail_message_id: sent.id,
        gmail_thread_id: sent.threadId || lead.gmail_thread_id,
        gmail_rfc_message_id: messageIdHeader || lead.gmail_rfc_message_id,
        follow_up_step: followUpStep,
        next_follow_up_at: null,
      },
    );
    return json({
      error: message,
      email_sent: true,
      retry_safe: false,
      reconciliation_required: true,
      reconciliation_persisted: reconciliation.persisted,
      reconciliation_error: reconciliation.error,
      gmail_message_id: sent.id,
      gmail_thread_id: sent.threadId || lead.gmail_thread_id,
      lead_id: lead.id,
      lead_status: reconciliation.persisted ? 'reconciliation_required' : 'unknown',
    }, 502);
  }

  const { error: communicationError } = await db.from('outreach_communications').insert({
    project_id: lead.project_id,
    outreach_lead_id: lead.id,
    direction: 'outbound',
    channel: 'email',
    status: 'sent',
    sender_email: senderEmail,
    recipient_email: recipient,
    subject,
    body,
    provider: 'gmail',
    provider_message_id: sent.id,
    occurred_at: now.toISOString(),
    created_by: actorId,
  });
  if (communicationError) {
    const message = `Email was sent, but communication history could not be saved: ${communicationError.message}`;
    const reconciliation = await markSendReconciliation(
      db,
      claim,
      actorId,
      message,
      {
        sender_email: senderEmail,
        sent_at: lead.sent_at || now.toISOString(),
        gmail_message_id: sent.id,
        gmail_thread_id: sent.threadId || lead.gmail_thread_id,
        gmail_rfc_message_id: messageIdHeader || lead.gmail_rfc_message_id,
        follow_up_step: followUpStep,
        next_follow_up_at: null,
      },
      'sent',
      String(persistedLead.updated_at || ''),
    );
    return json({
      error: message,
      email_sent: true,
      retry_safe: false,
      reconciliation_required: true,
      reconciliation_persisted: reconciliation.persisted,
      reconciliation_error: reconciliation.error,
      lead_id: lead.id,
      gmail_message_id: sent.id,
      gmail_thread_id: sent.threadId || lead.gmail_thread_id,
      lead_status: reconciliation.persisted ? 'reconciliation_required' : 'sent',
    }, 502);
  }

  return json({
    ok: true,
    email_sent: true,
    retry_safe: false,
    reconciliation_required: false,
    lead_id: lead.id,
    gmail_message_id: sent.id,
    gmail_thread_id: sent.threadId || lead.gmail_thread_id,
    follow_up_step: followUpStep,
    next_follow_up_at: nextFollowUpAt,
    sequence_complete: sequenceComplete,
  });
});
