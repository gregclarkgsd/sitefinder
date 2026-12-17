import { stillConnected, verifiedGmailToken } from '../_shared/legacy-gmail-identity.ts';
import { authorHold, matchesBuyer, messageAuthor } from '../_shared/gmail-author.js';
import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { jobKey } from '../_shared/legacy-jobs.ts';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import {
  inboundLeadStatus,
  latestHistoryCursor,
  readMailboxHistory,
} from '../_shared/gmail-reliability.js';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function decodeBase64Url(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return atob(padded);
}

async function gmail(token: string, path: string) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    redirect: 'error',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Gmail returned ${response.status}`);
  return body;
}

function header(message: any, name: string) {
  return String((message?.payload?.headers || [])
    .find((item: any) => String(item.name).toLowerCase() === name.toLowerCase())?.value || '');
}

// Never overwrite a send in progress, an existing reconciliation or a
// suppression. An unresolved thread cannot acknowledge the mailbox batch.
async function holdForReview(db: any, lead: any) {
  if (!['sent','followup_due','replied','bounced'].includes(lead.status) ||
      lead.send_claimed_at || lead.send_error || !lead.updated_at) return;
  const {data, error} = await db.from('outreach_leads').update({
    status: 'reconciliation_required',
    send_error: authorHold,
    follow_up_enabled: false,
    next_follow_up_at: null,
    updated_at: new Date().toISOString(),
  }).eq('id', lead.id).eq('status', lead.status).eq('updated_at', lead.updated_at)
    .is('send_claimed_at', null).is('send_error', null).select('id').maybeSingle();
  if (error || !data) throw new Error('Could not pause the thread for sender review');
}

function isUniqueViolation(error: any) {
  return String(error?.code || '') === '23505';
}

async function suppressBuyer(db: any, from: string, lead: any) {
  const {error} = await db.from('outreach_suppressions').insert({
    email: from,
    reason: 'Recipient requested no further contact',
    source: 'gmail-reply',
    created_by: lead.approved_by || lead.created_by,
  });
  if (!error) return;
  if (isUniqueViolation(error)) {
    const previous = await db.from('outreach_suppressions').select('email').eq('email', from).maybeSingle();
    if (!previous.error && previous.data?.email === from) return;
  }
  throw new Error('Could not confirm buyer suppression');
}

async function recordReceipt(db: any, receipt: Record<string, string>) {
  const {error} = await db.from('outreach_communications').insert(receipt);
  if (!error) return;
  if (isUniqueViolation(error)) {
    // A retry may be resuming after an interrupted lead update. Do not
    // treat a different lead or a changed receipt as that same operation.
    const prior = await db.from('outreach_communications')
      .select('outreach_lead_id,project_id,direction,channel,status,sender_email,recipient_email,occurred_at,subject,body')
      .eq('provider', 'gmail').eq('provider_message_id', receipt.provider_message_id)
      .eq('recipient_email', receipt.recipient_email).eq('direction', 'inbound').maybeSingle();
    const fields = ['outreach_lead_id','project_id','direction','channel','status',
                    'sender_email','recipient_email','subject','body'];
    if (!prior.error && prior.data &&
        fields.every(key => prior.data[key] === receipt[key]) &&
        Date.parse(prior.data.occurred_at) === Date.parse(receipt.occurred_at)) return;
  }
  throw new Error('Could not confirm the original Gmail receipt');
}

async function advanceMailboxCursor(
  db: any,
  mailboxEmail: string,
  connectedAt: string,
  previousCursor: string,
  nextCursor: string,
) {
  const query = db
    .from('outreach_mailbox_state')
    .update({
      gmail_history_id: nextCursor,
      updated_at: new Date().toISOString(),
    })
    .eq('mailbox_email', mailboxEmail)
    .eq('is_active', true)
    .eq('connected_at', connectedAt)
    .eq('gmail_history_id', previousCursor);
  const { data, error } = await query.select('mailbox_email').maybeSingle();
  if (error) throw new Error('Could not advance the Gmail history cursor');
  if (!data) {
    throw new Error('Could not advance the Gmail history cursor because another webhook changed it');
  }
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const expectedSecret = jobKey('webhook');
  const suppliedSecret = new URL(req.url).searchParams.get('token');
  if (!expectedSecret || suppliedSecret !== expectedSecret) return json({ error: 'Unauthorised' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'Webhook not configured' }, 503);

  try {
    const envelope = await req.json();
    const encoded = String(envelope?.message?.data || '');
    if (!encoded) return json({ ok: true, ignored: true });
    const notification = JSON.parse(decodeBase64Url(encoded));
    const senderEmail = String(notification.emailAddress || '').trim().toLowerCase();
    if (!senderEmail.endsWith('@gsdecorating.com')) return json({ ok: true, ignored: true });
    const notificationHistoryId = latestHistoryCursor(notification.historyId);
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: state, error: stateError } = await db
      .from('outreach_mailbox_state')
      .select('*')
      .eq('mailbox_email', senderEmail)
      .eq('is_active', true)
      .maybeSingle();
    if (stateError) throw new Error('Could not load the notified mailbox');
    if (!state) return json({ ok: true, ignored: true });
    if (!state?.gmail_history_id) {
      throw new Error(
        'The active mailbox has no Gmail history cursor; reconcile it before acknowledging notifications',
      );
    }

    if (!state.connected_at) throw new Error('Mailbox connection requires reconciliation');
    const token = await verifiedGmailToken(db, state, senderEmail);
    const startHistoryId = String(state.gmail_history_id);
    const {messageIds, pagesFetched, nextCursor} = await readMailboxHistory(
      startHistoryId, notificationHistoryId, (path: string) => gmail(token, path),
    );

    let processed = 0;
    let held = 0;

    for (const messageId of messageIds) {
      const message = await gmail(token, `/messages/${encodeURIComponent(messageId)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject`);
      if (message.id !== messageId) throw new Error('Incomplete Gmail message metadata');
      if (Array.isArray(message.labelIds) &&
          message.labelIds.some((label: string) => label === 'SENT' || label === 'DRAFT')) continue;
      const threadId = String(message.threadId || '').trim();
      if (!threadId) throw new Error('Missing Gmail thread reference');
      const { data: lead, error: leadLookupError } = await db
        .from('outreach_leads')
        .select('*')
        .eq('gmail_thread_id', threadId)
        .eq('sender_email', senderEmail)
        .maybeSingle();
      if (leadLookupError) {
        throw new Error('Could not identify a unique outreach thread');
      }
      if (!lead) continue;
      // A cursor guard alone would not protect the earlier communication,
      // lead and suppression writes if a connection changed during history.
      if (!await stillConnected(db, state)) throw new Error('Mailbox changed while processing history');

      const from = messageAuthor(message.payload?.headers);
      const snippet = String(message.snippet || '').trim();
      // A subject line is not delivery evidence. Treat possible delivery
      // reports as review items, never as a confirmed bounce or a reply.
      if (!matchesBuyer(from, lead.recipient_email) || from === senderEmail ||
          /^(mailer-daemon|postmaster)@/i.test(from) ||
          /delivery status notification|undeliverable|delivery failed/i.test(header(message, 'Subject'))) {
        await holdForReview(db, lead);
        held++;
        continue;
      }
      const isOptOut = /\b(unsubscribe|remove me|do not contact|stop emailing)\b/i.test(snippet);
      // An exact opt-out must still stop other projects if this lead is
      // already held. It does not resolve the earlier sender mismatch.
      if (isOptOut) await suppressBuyer(db, from, lead);
      const internalDate = Number(message.internalDate);
      if (!Number.isSafeInteger(internalDate) || internalDate <= 0 || internalDate > Date.now() ||
          !(Date.parse(lead.sent_at) <= internalDate) || !lead.updated_at ||
          !['sent','followup_due','replied','bounced','suppressed'].includes(lead.status) ||
          lead.send_claimed_at || lead.send_error) {
        await holdForReview(db, lead);
        held++;
        continue;
      }
      const detectedStatus = isOptOut ? 'suppressed' : 'replied';
      const nextStatus = inboundLeadStatus(lead.status, detectedStatus);
      const now = new Date().toISOString();
      const occurredAt = new Date(internalDate).toISOString();

      await recordReceipt(db, {
        project_id: lead.project_id,
        outreach_lead_id: lead.id,
        direction: 'inbound',
        channel: 'email',
        status: 'received',
        sender_email: from,
        recipient_email: senderEmail,
        subject: header(message, 'Subject'),
        body: snippet || 'Incoming Gmail message',
        provider: 'gmail',
        provider_message_id: messageId,
        occurred_at: occurredAt,
        created_by: lead.approved_by || lead.created_by,
      });
      const evidenceField = isOptOut ? 'last_unsubscribe_at' : 'last_reply_at';
      if (Date.parse(lead[evidenceField]) >= internalDate &&
          lead.follow_up_enabled === false && !lead.next_follow_up_at &&
          (!isOptOut || lead.status === 'suppressed')) continue;
      const leadUpdate = db.from('outreach_leads').update({
        status: nextStatus,
        follow_up_enabled: false,
        next_follow_up_at: null,
        [evidenceField]: Date.parse(lead[evidenceField]) > internalDate ? lead[evidenceField] : occurredAt,
        updated_at: now,
      }).eq('id', lead.id).eq('updated_at', lead.updated_at).eq('status', lead.status)
        .is('send_claimed_at', null).is('send_error', null);
      const { data: updatedLead, error: leadUpdateError } = await leadUpdate
        .select('id')
        .maybeSingle();
      if (leadUpdateError || !updatedLead) throw new Error('Could not update the outreach lead');

      processed += 1;
    }

    if (held) return json({ok:false, held, processed, error:'Review unmatched Gmail messages before resuming history'}, 409);
    await advanceMailboxCursor(db, senderEmail, state.connected_at, startHistoryId, nextCursor);
    return json({
      ok: true,
      pages_fetched: pagesFetched,
      messages_examined: messageIds.length,
      processed,
      gmail_history_id: nextCursor,
    });
  } catch {
    return json({error:'Gmail processing incomplete. Reconcile mailbox history before resuming.'}, 502);
  }
});
