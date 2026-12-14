import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { jobKey } from '../_shared/legacy-jobs.ts';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import {
  classifyFollowupStateAfterInvocation,
  classifyFollowupResponse,
  summariseFollowupResults,
} from '../_shared/gmail-reliability.js';

const SEND_REQUEST_TIMEOUT_MS = 60_000;
const PROCESSING_BUDGET_MS = 110_000;
const MINIMUM_REQUEST_BUDGET_MS = 5_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  const startedAt = Date.now();
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (Deno.env.get('SITEFINDER_LEGACY_DELIVERY') !== 'enabled' ||
      Deno.env.get('SITEFINDER_LEGACY_FOLLOWUPS') !== 'enabled')
    return json({ error: 'Legacy email delivery is disabled' }, 503);
  const cronSecret = jobKey('followups');
  if (!cronSecret || req.headers.get('x-sitefinder-cron-secret') !== cronSecret) {
    return json({ error: 'Unauthorised' }, 401);
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const dispatchKey = jobKey('delivery');
  if (!dispatchKey) return json({ error: 'Follow-up dispatch unavailable' }, 503);
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const gatewayKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !serviceKey || !gatewayKey || gatewayKey === serviceKey)
    return json({ error: 'Follow-up processor not configured' }, 503);

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: queue, error } = await db.rpc('legacy_followup_queue')
    .abortSignal(AbortSignal.timeout(15_000));
  const {total,held,batch:due}=queue || {};
  if (error || !Number.isSafeInteger(total) || !Number.isSafeInteger(held) ||
      held<0 || total<held || !Array.isArray(due) || due.length!==Math.min(total-held,20) ||
      due.some(row=>!row?.id || !row.gmail_message_id || !row.updated_at || ![0,1].includes(row.follow_up_step)) ||
      new Set(due.map(row=>row.id)).size!==due.length)
    return json({error:'Cannot verify follow-up eligibility'},502);

  const results = [];
  for (const lead of due || []) {
    const remainingBudget = PROCESSING_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudget < MINIMUM_REQUEST_BUDGET_MS) break;
    const requestTimeout = Math.min(
      SEND_REQUEST_TIMEOUT_MS,
      remainingBudget - 1_000,
    );
    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/send-approved-outreach`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${gatewayKey}`,
          'Content-Type': 'application/json',
          'x-sitefinder-cron-secret': dispatchKey,
        },
        body: JSON.stringify({ lead_id: lead.id, mode: 'followup', revision: lead.updated_at, step: lead.follow_up_step }),
        redirect: 'error',
        signal: AbortSignal.timeout(requestTimeout),
      });
      const responseText = await response.text();
      let body: any = {};
      try {
        body = responseText ? JSON.parse(responseText) : {};
      } catch {
        body = { error: `Send function returned a non-JSON response (${response.status})` };
      }
      if (body?.ok === true && (body.lead_id !== lead.id ||
          body.follow_up_step !== lead.follow_up_step + 1 ||
          !body.gmail_message_id || body.gmail_message_id === lead.gmail_message_id)) {
        throw new Error('Follow-up receipt does not match the requested step');
      }
      results.push({
        lead_id: lead.id,
        ...classifyFollowupResponse(response.status, response.ok, body),
      });
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error).slice(0, 1000);
      const { data: currentLead, error: stateError } = await db
        .from('outreach_leads')
        .select('status,gmail_message_id,send_error,follow_up_step,next_follow_up_at')
        .eq('id', lead.id)
        .abortSignal(AbortSignal.timeout(10_000))
        .maybeSingle();
      results.push({
        lead_id: lead.id,
        ...classifyFollowupStateAfterInvocation(lead, currentLead),
        error: `Follow-up invocation did not complete: ${message}`,
        ...(stateError
          ? { state_error: `Could not verify the atomic send state: ${stateError.message}` }
          : {}),
      });
    }
    // A failed or uncertain message stops this run; never advance to the
    // next recipient when the sending service cannot confirm its state.
    if (!results.at(-1)?.ok) break;
  }
  const summary = summariseFollowupResults(results, total);
  return json({
    ...summary,
    due: total, held,
    results,
  }, summary.ok ? 200 : 502);
});
