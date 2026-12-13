// Exercise the legacy entry point with no network or environment permissions.
import assert from 'node:assert/strict';
import { approvalDigest } from './initial-contact.js';

Deno.test('manual and follow-up delivery require policy clearance and quota before submission', async () => {
  const original = globalThis.Deno;
  const originalFetch = globalThis.fetch;
  const stamp = new Date().toISOString();
  const sender = 'fixture@gsdecorating.com';
  const site = {is_active:true, site_closed:false, outreach_disposition:'open',
    last_seen_at:stamp, detail_last_checked_at:stamp, detail_error:null};
  const base = {
    id:'10000000-0000-4000-8000-000000000042', project_id:'site42',
    status:'approved', approved_by:'operator', approved_at:stamp, updated_at:stamp,
    sender_email:sender, recipient_email:'buyer@example.test', email_subject:'Test',
    email_body:'Fixture', attio_record_id:'test', attio_synced_at:stamp,
    ccs_projects:site, follow_up_step:0, follow_up_enabled:true,
  };
  const secret = 'synthetic-only'.repeat(3);
  const bytes = new TextEncoder();
  const rawKey = await crypto.subtle.digest('SHA-256',bytes.encode(secret));
  const key = await crypto.subtle.importKey('raw',rawKey,'AES-GCM',false,['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode('fixture'));
  const mailbox = {mailbox_email:sender,connected_at:stamp,
    refresh_token_iv:btoa(String.fromCharCode(...iv)),
    refresh_token_ciphertext:btoa(String.fromCharCode(...new Uint8Array(encrypted)))};
  const env:Record<string,string> = {SITEFINDER_ACCESS_MODE:'legacy',SITEFINDER_LEGACY_DELIVERY:'enabled',
    SITEFINDER_LEGACY_FOLLOWUPS:'enabled',
    SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    FOLLOWUP_DISPATCH_SECRET:'dispatch-only',MAILBOX_ENCRYPTION_KEY:secret,GMAIL_CLIENT_ID:'fixture',GMAIL_CLIENT_SECRET:'fixture'};
  type Handler = (req:Request)=>Promise<Response>;
  const handlers:Handler[] = [];
  try {
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(original,{
      serve:{value:(handler:Handler)=>handlers.push(handler)},env:{value:{get:(k:string)=>env[k]}},
    })});
    await import('../send-approved-outreach/index.ts');
    assert.equal(handlers.length,1);
    for (const follow of [false,true]) {
      const lead = follow ? {...base,status:'sent',sent_at:'2000-01-01T00:00:00Z',
        gmail_message_id:'first',gmail_thread_id:'thread',next_follow_up_at:stamp} : base;
      const body = {lead_id:base.id,revision:stamp,...(follow
        ? {mode:'followup',step:0} : {mode:'initial',approval:await approvalDigest(base)})};
      for (const scenario of ['dry_run','lead_ids','denied','quota','cleared']) {
        const calls:string[] = [];
        globalThis.fetch = async (input,init) => {
          const req = new Request(input,init);
          const url = new URL(req.url);
          if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') {
            calls.push('refresh');
            return Response.json({token_type:'Bearer',access_token:'fixture'});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/profile')) {
            calls.push('profile');
            return Response.json({emailAddress:sender});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/messages/send')) {
            calls.push('submission');
            return Response.json({id:'fixture-receipt',threadId:'thread'});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/messages/fixture-receipt')) {
            return Response.json({});
          }
          if (url.origin !== 'https://fixture.invalid') {
            calls.push('unexpected');
            throw Error('Unexpected provider request');
          }
          const row = (v:unknown)=>Response.json(req.headers.get('accept')==='application/json'?[v]:v);
          switch (url.pathname) {
            case '/auth/v1/user': return Response.json({id:'operator',email:sender,email_confirmed_at:stamp,is_anonymous:false});
            case '/rest/v1/outreach_leads': {
              if (req.method==='GET') return Response.json(lead);
              const update = await req.json();
              calls.push(update.status);
              return row({...lead,...update});
            }
            case '/rest/v1/ccs_projects': return row(site);
            case '/rest/v1/ccs_sync_runs': return row({status:'completed',started_at:stamp,completed_at:stamp});
            case '/rest/v1/outreach_mailbox_state': return row(mailbox);
            case '/rest/v1/outreach_suppressions': return Response.json([]);
            case '/rest/v1/rpc/phase3_presend_check': {
              calls.push('policy');
              const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'});
              let midnight = Date.parse(stamp.slice(0,13)+':00:00Z');
              while (date.format(midnight-1)===date.format(midnight)) midnight-=3600000;
              return Response.json({pass:scenario!=='denied',dry_run:false,batch_size:1,
                reasons:scenario==='denied'?['private audit detail']:[],daily_cap:60,
                sent_today:{total:59},sender_email:sender,london_day_start:new Date(midnight).toISOString()});
            }
            case '/rest/v1/outreach_communications':
              calls.push(req.method);
              if (req.method==='POST') return new Response(null,{status:201});
              return new Response(null,{headers:{'content-range':scenario==='quota'?'0-59/60':'0-58/59'}});
            default: throw Error('Unexpected fixture path');
          }
        };
        const extra = scenario==='dry_run'?{dry_run:true}:scenario==='lead_ids'?{lead_ids:[base.id]}:{};
        const req = new Request('https://fixture.invalid/',{method:'POST',
          headers:follow?{'x-sitefinder-cron-secret':'dispatch-only'}:{Authorization:'Bearer fixture'},
          body:JSON.stringify({...body,...extra})});
        const response = await handlers[0](req);
        const result = await response.json();
        if (scenario==='cleared') {
          assert.deepEqual(calls,['policy','refresh','profile','sending','HEAD','submission','sent','POST']);
          assert.equal(response.status,200);
          assert.equal(result.email_sent,true);
          assert.equal(result.gmail_message_id,'fixture-receipt');
          continue;
        }
        assert.deepEqual(calls,scenario==='quota'
          ? ['policy','refresh','profile','sending','HEAD','reconciliation_required']
          : scenario==='denied'?['policy']:[],scenario);
        assert.equal(result.email_sent,false);
        assert.doesNotMatch(JSON.stringify(result),/private audit detail/);
        assert.equal(response.status,['denied','quota'].includes(scenario)?409:400);
        if (scenario==='quota') assert.equal(result.reconciliation_persisted,true);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:original});
  }
});
