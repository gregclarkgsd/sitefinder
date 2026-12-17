// Existing single-company cron target only. No user authentication fallback,
// mailbox selection from the request, new mailbox setup or email delivery.
import 'jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { legacyBoundary } from '../_shared/legacy-boundary.js';
import { jobKey } from '../_shared/legacy-jobs.ts';
import { activeMailboxes, renewMailbox } from '../_shared/legacy-gmail-watch.ts';

function reply(body: unknown, status: number) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store'}});
}

Deno.serve(async req => {
  const blocked = legacyBoundary(req, Deno.env.get('SITEFINDER_ACCESS_MODE'));
  if (blocked) return blocked;
  if (req.method !== 'POST') return reply({error:'Method not allowed'}, 405);
  if (Deno.env.get('SITEFINDER_LEGACY_WATCH') !== 'enabled') return reply({error:'Watch disabled'}, 503);
  const secret = jobKey('watch');
  if (!secret || req.headers.get('x-sitefinder-cron-secret') !== secret)
    return reply({error:'Unauthorised'}, 401);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const topic = Deno.env.get('GMAIL_PUBSUB_TOPIC');
  if (!url || !key || !topic) return reply({error:'Watch renewal unavailable'}, 503);
  try {
    const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const mailboxes = await activeMailboxes(db);
    const results = [];
    for (const mailbox of mailboxes) results.push(await renewMailbox(db, mailbox, topic));
    const ok = results.every(result => result.ok);
    return reply({ok, processed:results.length, results}, ok ? 200 : 502);
  } catch {
    return reply({error:'Could not confirm Gmail watch renewal'},502);
  }
});
