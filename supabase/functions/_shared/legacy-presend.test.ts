// Exercise the legacy entry point with no network or environment permissions.
import assert from 'node:assert/strict';
import { approvalDigest } from './initial-contact.js';

Deno.test('manual and follow-up delivery require policy clearance and quota before submission', async () => {
  const original = globalThis.Deno;
  const originalFetch = globalThis.fetch;
  const stamp = new Date().toISOString();
  const sender = 'fixture@gsdecorating.com';
  const actor = '34567db0-b55a-483f-9ce9-1b1122abe171';
  const site = {is_active:true, site_closed:false, outreach_disposition:'open',
    marker_email:'buyer@example.test',site_manager_name:'Test Buyer',main_contractor:'Test Ltd',
    last_seen_at:stamp, detail_last_checked_at:stamp, detail_error:null};
  const base = {
    id:'10000000-0000-4000-8000-000000000042', project_id:'site42',
    status:'approved', approved_by:actor, approved_at:stamp, updated_at:stamp,
    sender_email:sender, recipient_email:'buyer@example.test', email_subject:'Test',
    recipient_name:'Test Buyer',company_name:'Test Ltd',
    email_body:'Fixture', attio_record_id:'test', attio_project_record_id:'test', attio_synced_at:stamp,attio_sync_error:null,
    ccs_projects:site, follow_up_step:0, follow_up_enabled:true,
  };
  const secret = 'synthetic-only'.repeat(3);
  const bytes = new TextEncoder();
  const rawKey = await crypto.subtle.digest('SHA-256',bytes.encode(secret));
  const key = await crypto.subtle.importKey('raw',rawKey,'AES-GCM',false,['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode('fixture'));
  const mailbox = {mailbox_email:sender,connected_at:stamp,connected_by:actor,
    watch_expiration:new Date(Date.now()+3600000).toISOString(),last_error:null,
    gmail_history_id:'9007199254740992',
    refresh_token_iv:btoa(String.fromCharCode(...iv)),
    refresh_token_ciphertext:btoa(String.fromCharCode(...new Uint8Array(encrypted)))};
  const env:Record<string,string> = {SITEFINDER_ACCESS_MODE:'legacy',SITEFINDER_LEGACY_DELIVERY:'enabled',
    SITEFINDER_LEGACY_FOLLOWUPS:'enabled',
    SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    FOLLOWUP_DISPATCH_SECRET:'dispatch-only',MAILBOX_ENCRYPTION_KEY:secret,GMAIL_CLIENT_ID:'oauth-id',GMAIL_CLIENT_SECRET:'oauth-secret'};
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
        ? {mode:'followup',step:0} : {mode:'initial',approval:await approvalDigest(base),follow_up:true,attio_record_id:'test'})};
      for (const scenario of [...(follow?[]:['new_missing_choice','new_wrong_choice']),'new_contact','new_contractor','late_contact','dry_run','lead_ids','revoked','banned','other_sender','other_owner',
          'new_crm_split','new_crm_error','late_crm',...(follow?[]:['new_crm_changed','new_crm_missing']),
          'tracking_missing','tracking_zero','tracking_error','tracking_expired','tracking_webhook',
          'profile_missing','profile_ahead','profile_behind','profile_unavailable','profile_partial',
          'profile_unread','profile_many','late_tracking','late_cursor',
          'late_owner','late_ban','denied','quota','busy','unavailable','unknown',
          'rejected','log_failed','finish_failed','cleared']) {
        env.SITEFINDER_LEGACY_DELIVERY_OPERATORS = scenario==='revoked'?'':actor;
        env.GMAIL_WEBHOOK_SECRET = scenario==='tracking_webhook'?'':'webhook-only';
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
            return Response.json({emailAddress:sender,historyId:scenario==='profile_missing'?undefined:
              scenario==='profile_behind'?'123':scenario.startsWith('profile_')?'9007199254740993':mailbox.gmail_history_id});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/messages/send')) {
            calls.push('submission');
            if (scenario==='unknown') throw Error('Simulated network failure');
            if (scenario==='rejected') return new Response(null,{status:400});
            return Response.json({id:'fixture-receipt',threadId:'thread'});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/history')) {
            if (scenario==='profile_unavailable') return new Response(null,{status:404});
            if (scenario==='profile_partial') return Response.json({historyId:mailbox.gmail_history_id});
            if (scenario==='profile_many') return Response.json({historyId:'9007199254740993',
              history:[{id:'9007199254740993',messagesAdded:Array.from({length:11},(_,i)=>({message:{id:String(i)}}))}]});
            return Response.json({historyId:'9007199254740993',history:[{id:'9007199254740993',
              messagesAdded:[{message:{id:'unread'}}]}]});
          }
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/messages/unread'))
            return Response.json({id:'unread',labelIds:scenario==='profile_unread'?['INBOX']:['INBOX','SENT']});
          if (url.origin === 'https://gmail.googleapis.com' && url.pathname.endsWith('/messages/fixture-receipt')) {
            return Response.json({});
          }
          if (url.origin !== 'https://fixture.invalid') {
            calls.push('unexpected');
            throw Error('Unexpected provider request');
          }
          const row = (v:unknown)=>Response.json(req.headers.get('accept')==='application/json'?[v]:v);
          switch (url.pathname) {
            case '/rest/v1/rpc/reserve_legacy_dispatch':
              calls.push('reserve');
              if(scenario==='unavailable') return new Response(null,{status:404});
              return Response.json(scenario==='busy'?null:'00000000-0000-4000-8000-000000000002');
            case '/rest/v1/rpc/finish_legacy_dispatch': {
              const finish=await req.json();
              calls.push('finish:'+finish.p_message);
              return Response.json(scenario!=='finish_failed');
            }
            case follow || calls.includes('sending') ? '/auth/v1/admin/users/'+actor : '/auth/v1/user':
              return Response.json({id:actor,email:scenario==='other_sender'?'other@gsdecorating.com':sender,
                email_confirmed_at:stamp,is_anonymous:false,banned_until:scenario==='banned' ||
                 (scenario==='late_ban' && calls.includes('sending'))?'2099-01-01':null});
            case '/rest/v1/outreach_leads': {
              if (req.method==='GET' && scenario==='new_crm_split') return Response.json({...lead,attio_project_record_id:'other'});
              if (req.method==='GET' && scenario==='new_crm_error') return Response.json({...lead,attio_sync_error:''});
              if (req.method==='GET') return Response.json({...lead,ccs_projects:scenario==='new_contact'
                ? {...site,marker_email:'replacement@example.test'} : scenario==='new_contractor'
                ? {...site,main_contractor:'Other Ltd'} : site});
              const update = await req.json();
              calls.push(update.status);
              if (scenario==='late_crm' && update.status==='sending') return row({...lead,...update,attio_project_record_id:'other'});
              return row({...lead,...update});
            }
            case '/rest/v1/ccs_projects': return row(scenario==='late_contact'?{...site,site_manager_name:'New Buyer'}:site);
            case '/rest/v1/ccs_sync_runs': return row({status:'completed',started_at:stamp,completed_at:stamp});
            case '/rest/v1/outreach_mailbox_state':
              if(scenario==='tracking_missing') return row({...mailbox,gmail_history_id:null});
              if(scenario==='tracking_zero') return row({...mailbox,gmail_history_id:'000'});
              if(scenario==='tracking_error') return row({...mailbox,last_error:'private audit detail'});
              if(scenario==='tracking_expired'||(scenario==='late_tracking' && calls.includes('sending')))
                return row({...mailbox,watch_expiration:stamp});
              if(scenario==='late_cursor' && calls.includes('sending')) return row({...mailbox,gmail_history_id:'123'});
              return row(scenario==='other_owner' || (scenario==='late_owner' && calls.includes('sending'))
                ? {...mailbox,connected_by:null}:mailbox);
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
              if (req.method==='POST') return new Response(null,{status:scenario==='log_failed'?503:201});
              return new Response(null,{headers:{'content-range':scenario==='quota'?'0-59/60':'0-58/59'}});
            default: throw Error('Unexpected fixture path');
          }
        };
        const extra = scenario==='new_crm_changed'?{attio_record_id:'other'}:scenario==='new_crm_missing'?{attio_record_id:undefined}:
          scenario==='new_missing_choice'?{follow_up:undefined}:scenario==='new_wrong_choice'?{follow_up:false}:
          scenario==='dry_run'?{dry_run:true}:scenario==='lead_ids'?{lead_ids:[base.id]}:{};
        const req = new Request('https://fixture.invalid/',{method:'POST',
          headers:follow?{'x-sitefinder-cron-secret':'dispatch-only'}:{Authorization:'Bearer fixture'},
          body:JSON.stringify({...body,...extra})});
        const response = await handlers[0](req);
        const result = await response.json();
        if(scenario.startsWith('tracking_')||scenario.startsWith('profile_')){
          assert.deepEqual(calls,scenario.startsWith('profile_')?['policy','refresh','profile']:[],scenario);
          assert.equal(response.status,409);
          assert.equal(result.presend_blocked,true);
          assert.equal(result.reply_tracking_blocked,true);
          assert.equal(result.email_sent,false);
          assert.equal(result.retry_safe,false);
          assert.doesNotMatch(JSON.stringify(result),/private audit detail|900719925/);
          continue;
        }
        if(scenario.startsWith('new_')){
          assert.deepEqual(calls,[],scenario);
          assert.equal(response.status,409);
          continue;
        }
        const reserved=['policy','refresh','profile','sending','HEAD','reserve'];
        if (['busy','unavailable','unknown','rejected','log_failed','finish_failed'].includes(scenario)) {
          const stopped=scenario==='busy'||scenario==='unavailable';
          const rejected=scenario==='rejected';
          assert.deepEqual(calls,[...reserved,...(stopped?[]:['submission']),
            ...(['finish_failed','log_failed'].includes(scenario)?['sent','POST']:[]),
            ...(rejected?[lead.status,'finish:null']:scenario==='finish_failed'
              ?['finish:fixture-receipt']:['reconciliation_required'])],scenario);
          assert.equal(response.status,stopped?409:502);
          assert.equal(result.email_sent,scenario==='unknown'?null:!stopped&&!rejected);
          assert.equal(result.retry_safe,rejected);
          assert.equal(result.reconciliation_required,!rejected);
          continue;
        }
        if (scenario==='cleared') {
          assert.deepEqual(calls,[...reserved,'submission','sent','POST','finish:fixture-receipt']);
          assert.equal(response.status,200);
          assert.equal(result.email_sent,true);
          assert.equal(result.gmail_message_id,'fixture-receipt');
          continue;
        }
        if (scenario.startsWith('late_')) {
          assert.deepEqual(calls,['policy','refresh','profile','sending','reconciliation_required']);
          assert.equal(response.status,409);
          assert.equal(result.email_sent,false);
          assert.equal(result.reconciliation_persisted,true);
          continue;
        }
        assert.deepEqual(calls,scenario==='quota'
          ? ['policy','refresh','profile','sending','HEAD','reconciliation_required']
          : scenario==='denied'?['policy']:[],scenario);
        assert.equal(result.email_sent,false);
        assert.doesNotMatch(JSON.stringify(result),/private audit detail/);
        assert.equal(response.status,['denied','quota','other_owner'].includes(scenario)?409:
          ['banned','revoked','other_sender'].includes(scenario)?403:400,scenario);
        if (scenario==='quota') assert.equal(result.reconciliation_persisted,true);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:original});
  }
});
