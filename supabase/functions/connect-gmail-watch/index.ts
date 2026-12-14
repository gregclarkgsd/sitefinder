import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { scopedOperator } from '../_shared/legacy-scopes.ts';
import { jobKey } from '../_shared/legacy-jobs.ts';
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.110.7/cors';
import { activeMailboxes, renewMailbox } from '../_shared/legacy-gmail-watch.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (Deno.env.get('SITEFINDER_LEGACY_WATCH') !== 'enabled') return json({error: 'Watch disabled'}, 503);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const topicName = Deno.env.get('GMAIL_PUBSUB_TOPIC');
  if (!supabaseUrl || !anonKey || !serviceKey || !topicName) {
    return json({ error: 'Gmail watch is not fully configured' }, 503);
  }

  const suppliedCronSecret = req.headers.get('x-sitefinder-cron-secret');
  const isCron = Boolean(suppliedCronSecret && suppliedCronSecret === jobKey('watch'));
  if (suppliedCronSecret !== null && !isCron) return json({ error: 'Unauthorised' }, 401);
  let operator: ReturnType<typeof scopedOperator> = null;
  if (!isCron) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    operator = userError ? null : scopedOperator(userData.user, 'mailbox');
    if (!operator) {
      return json({ error: 'Authorised GSD account required' }, 403);
    }
  }

  try {
    const requestBody = await req.json().catch(() => ({}));
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    let mailboxes: any[] = [];
    if (isCron) {
      mailboxes = await activeMailboxes(db);
    } else {
      const mailboxEmail = String(requestBody.mailbox_email || '').trim().toLowerCase();
      if (!operator || mailboxEmail !== operator.email) {
        return json({ error: 'Operator mailbox required' }, 403);
      }
      const { data, error } = await db
        .from('outreach_mailbox_state')
        .select('*')
        .eq('mailbox_email', mailboxEmail)
        .eq('connected_by', operator.id)
        .eq('is_active', true)
        .maybeSingle();
      if (error) return json({ error: `Could not load connected Gmail mailbox: ${error.message}` }, 502);
      if (!data) return json({ error: 'Connected GSD mailbox not found' }, 404);
      mailboxes = [data];
    }

    const results = await Promise.all(
      mailboxes.map(mailbox => renewMailbox(db, mailbox, topicName)),
    );
    const renewed = results.filter(result => result.ok).length;
    const failed = results.length - renewed;
    const singleResult = !isCron ? results[0] : null;
    return json({
      ok: failed === 0,
      partial: renewed > 0 && failed > 0,
      mode: isCron ? 'cron' : 'user',
      requested: results.length,
      renewed,
      failed,
      results,
      ...(singleResult
        ? {
            mailbox_email: singleResult.mailbox_email,
            ...(singleResult.watch_expiration
              ? { watch_expiration: singleResult.watch_expiration }
              : {}),
            ...('error' in singleResult && singleResult.error ? { error: singleResult.error } : {}),
          }
        : {}),
    }, failed ? 502 : 200);
  } catch (error) {
    return json({ error: String(error instanceof Error ? error.message : error) }, 502);
  }
});
