import { stillConnected, verifiedGmailProfile } from '../_shared/legacy-gmail-identity.ts';
import { readMailboxHistory, replyTrackingCurrent } from '../_shared/gmail-reliability.js';
import { approvalDigest, consistentAttioLinks, matchesApproval, matchesListedContact, requireNoPriorContact, singleMailbox, stopFields } from '../_shared/initial-contact.js';
import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { currentApprover, scopedOperator } from '../_shared/legacy-scopes.ts';
import { jobKey } from '../_shared/legacy-jobs.ts';
import { canContactSite, latestImportCovers } from '../_shared/sync-safety.js';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import {
  buildSendClaimRelease,
  buildSendReconciliationState,
  buildSendClaimState,
  isUnknownGmailFailureStatus,
  legacyClearance,
  legacyQuotaAvailable,
  reserveLegacyDispatch,
  finishLegacyDispatch,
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
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: init.signal || AbortSignal.timeout(25_000),
    });
  } catch {
    throw new GmailRequestError(
      outcomeUnknownOnNetworkFailure
        ? 'Gmail send outcome is unknown after a network failure'
        : 'Gmail request failed before completion',
      outcomeUnknownOnNetworkFailure,
    );
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GmailRequestError(
      `Gmail returned ${response.status}`,
      outcomeUnknownOnNetworkFailure && isUnknownGmailFailureStatus(response.status),
    );
  }
  return body;
}

// Inbox notifications need not fire for our own sent copies. When the
// profile is newer, permit only a small, complete, read-only delta with
// no incoming messages. Do not acknowledge or persist any checkpoint.
async function noPendingReplies(token:string, saved:string, current:unknown) {
  if (current === saved) return true;
  if (typeof current !== 'string' || !/^[1-9]\d*$/.test(current) ||
      current.length < saved.length || (current.length === saved.length && current < saved)) return false;
  try {
    const signal = AbortSignal.timeout(10_000);
    const {messageIds,nextCursor} = await readMailboxHistory(saved,current,
      (path:string)=>gmailRequest(token,path,{signal}));
    if (nextCursor !== current || messageIds.length > 10) return false;
    for (const id of messageIds) {
      const message = await gmailRequest(token,'/messages/'+encodeURIComponent(id)+'?format=minimal',{signal});
      if (message.id !== id || !Array.isArray(message.labelIds) ||
          !message.labelIds.includes('SENT') || message.labelIds.includes('INBOX')) return false;
    }
    return true;
  } catch {
    return false;
  }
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
    .eq('attio_record_id', lead.attio_record_id)
    .eq('attio_project_record_id', lead.attio_record_id)
    .is('attio_sync_error', null)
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
  const isCron = Boolean(cronSecret && cronSecret === jobKey('delivery'));
  if (req.headers.has('x-sitefinder-cron-secret') && !isCron)
    return json({ error: 'Unauthorised' }, 401);
  if (isCron && Deno.env.get('SITEFINDER_LEGACY_FOLLOWUPS') !== 'enabled')
    return json({ error: 'Follow-ups disabled' }, 503);
  let requestBody;
  try {
    requestBody = await req.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }
  // The legacy scheduler cannot grant approval or initiate a conversation.
  if (requestBody?.mode !== (isCron ? 'followup' : 'initial'))
    return json({ error: 'Unsupported delivery request' }, 403);
  // Older clients can request dry_run or a batch. Never reinterpret either
  // as authorisation to send, even when a valid single lead is also present.
  const fields = ['mode', 'lead_id', 'revision', ...(isCron ? ['step'] : ['approval','follow_up','attio_record_id'])];
  if (Object.keys(requestBody).some(key => !fields.includes(key))) {
    return json({error:'Only a single reviewed delivery is supported', email_sent:false},400);
  }
  const leadId = requestBody.lead_id;
  if (typeof leadId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(leadId))
    return json({ error: 'Valid lead_id required' }, 400);
  let operator: ReturnType<typeof scopedOperator> = null;
  if (!isCron) {
    const authorization = req.headers.get('Authorization') || '';
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    operator = userError ? null : scopedOperator(userData.user, 'delivery');
    if (!operator) {
      return json({ error: 'Authorised GSD account required', email_sent:false }, 403);
    }
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: lead, error: leadError } = await db
    .from('outreach_leads')
    .select('*,ccs_projects(is_active,site_closed,outreach_disposition,last_seen_at,detail_last_checked_at,detail_error,marker_email,site_manager_name,main_contractor,client)')
    .eq('id', leadId)
    .single();
  if (leadError || !lead) return json({ error: 'Outreach lead not found' }, 404);
  const project = Array.isArray(lead.ccs_projects) ? lead.ccs_projects[0] : lead.ccs_projects;
  if (!canContactSite(project) || !await latestImportCovers(db,[project]))
    return json({error:'Review the project status before sending'},409);
  const isFollowUp = isCron;
  if (!matchesListedContact(lead,project))
    return json({error:'Review the current site contact and contractor before sending.',email_sent:false},409);
  // A scheduler credential is not permission to keep sending on behalf
  // of a removed or suspended approver.
  if (isFollowUp) operator = await currentApprover(db, lead.approved_by);
  if (!operator || operator.id !== lead.approved_by ||
      typeof lead.sender_email !== 'string' || operator.email !== lead.sender_email.toLowerCase()) {
    return json({error:'Current approval from the sending account required',email_sent:false},403);
  }
  const actorId = operator.id;
  if (!actorId || !lead.updated_at || !(Date.parse(lead.approved_at) <= Date.now()) ||
      (!isFollowUp && (requestBody.follow_up !== lead.follow_up_enabled ||
        !await matchesApproval(lead, actorId, requestBody)))) {
    return json({ error: 'Approval changed. Refresh and review the draft again.' }, 409);
  }
  if (!lead.attio_record_id || lead.attio_project_record_id !== lead.attio_record_id ||
      lead.attio_sync_error !== null || !consistentAttioLinks(lead) ||
      !(Date.parse(lead.attio_synced_at) <= Date.now()) ||
      (!isFollowUp && (requestBody.attio_record_id !== lead.attio_record_id ||
        lead.attio_synced_at !== lead.updated_at))) {
    return json({lead_id:lead.id, attio_blocked:true, email_sent:false,
      error: 'Complete the approved Attio Project handoff before sending email' }, 409);
  }
  const senderEmail = cleanHeader(lead.sender_email).toLowerCase();
  if (!singleMailbox(lead.sender_email) || !senderEmail.endsWith('@gsdecorating.com')) {
    return json({ error: 'Choose a connected GSD sending mailbox first' }, 409);
  }
  const { data: mailbox, error: mailboxError } = await db
    .from('outreach_mailbox_state')
    .select('*')
    .eq('mailbox_email', senderEmail)
    .eq('connected_by', actorId)
    .eq('is_active', true)
    .maybeSingle();
  if (mailboxError || !mailbox || mailbox.connected_by !== actorId)
    return json({ error: 'The selected GSD mailbox is not connected to this operator',email_sent:false }, 409);
  const trackingHold = () => json({
    lead_id:leadId, error:'Check reply tracking and reconcile mailbox history before sending.',
    presend_blocked:true, reply_tracking_blocked:true, email_sent:false, retry_safe:false,
    reconciliation_required:false,
  },409);
  if (!jobKey('webhook') || !replyTrackingCurrent(mailbox)) return trackingHold();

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

  const clearedDay = await legacyClearance(db, leadId, senderEmail);
  if (!clearedDay) {
    return json({
      lead_id: leadId, error: 'Pre-send policy did not clear this message.',
      presend_blocked: true, email_sent: false, retry_safe: false,
      reconciliation_required: false,
    }, 409);
  }

  let accessToken;
  try {
    const profile = await verifiedGmailProfile(db, mailbox, senderEmail);
    // A valid watch can still be behind. Never advance the cursor here:
    // only the inbound handler can process the missing history.
    if (!await noPendingReplies(profile.token,mailbox.gmail_history_id,profile.historyId) ||
        !replyTrackingCurrent(mailbox)) return trackingHold();
    accessToken = profile.token;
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
  const site = await db.from('ccs_projects')
    .select('is_active,site_closed,outreach_disposition,last_seen_at,detail_last_checked_at,detail_error,marker_email,site_manager_name,main_contractor,client')
    .eq('project_id',lead.project_id).maybeSingle();
  if (check.error || check.data || site.error || !canContactSite(site.data) ||
      !matchesListedContact(claim.lead,site.data) ||
      site.data?.last_seen_at !== project.last_seen_at || !await latestImportCovers(db,[site.data]) ||
      !await stillConnected(db, mailbox, true) ||
      (await currentApprover(db, actorId))?.email !== senderEmail ||
      claim.lead.attio_record_id !== lead.attio_record_id ||
      claim.lead.attio_project_record_id !== lead.attio_record_id ||
      claim.lead.attio_synced_at !== lead.attio_synced_at ||
      claim.lead.attio_sync_error !== null || await approvalDigest(claim.lead) !== await approvalDigest(lead)) {
    const message = 'Mailbox, clearance or reviewed details changed. No email submitted. Review before retrying.';
    const reconciliation = await markSendReconciliation(db, claim, actorId, message);
    return json({
      lead_id:lead.id, error:message, email_sent:false, retry_safe:false,
      reconciliation_required:true, reconciliation_persisted:reconciliation.persisted,
    },409);
  }
  const ticket = await legacyQuotaAvailable(db, senderEmail, clearedDay)
    ? await reserveLegacyDispatch(db, claim, senderEmail, clearedDay, actorId, mailbox.connected_at, mailbox.gmail_history_id)
    : null;
  if (!ticket || !replyTrackingCurrent(mailbox)) {
    const message = 'Mailbox tracking or send reservation could not be confirmed. No email submitted. Review the claim.';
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
    if (!(error instanceof GmailRequestError) || error.outcomeUnknown) {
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
    const released = await finishLegacyDispatch(db, ticket, null);
    return json({
      error: released ? message : 'Submission rejected. Review the mailbox reservation before retrying.',
      email_sent: false,
      retry_safe: released,
      reconciliation_required: !released,
      lead_id: lead.id,
    }, 502);
  }

  if (typeof sent?.id !== 'string' || !sent.id.trim() || sent.id === claim.lead.gmail_message_id) {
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
    .select('id,updated_at,sent_at')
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

  if (!await finishLegacyDispatch(db, ticket, sent.id)) {
    return json({
      error: 'Email sent and recorded. Verify the mailbox reservation before continuing.',
      email_sent: true, retry_safe: false, reconciliation_required: true,
      gmail_message_id: sent.id, lead_id: lead.id, lead_status: 'sent',
    }, 502);
  }
  return json({
    ok: true,
    email_sent: true,
    retry_safe: false,
    reconciliation_required: false,
    lead_id: lead.id,
    sent_at: persistedLead.sent_at,
    revision: persistedLead.updated_at,
    gmail_message_id: sent.id,
    gmail_thread_id: sent.threadId || lead.gmail_thread_id,
    follow_up_step: followUpStep,
    next_follow_up_at: nextFollowUpAt,
    sequence_complete: sequenceComplete,
  });
});
