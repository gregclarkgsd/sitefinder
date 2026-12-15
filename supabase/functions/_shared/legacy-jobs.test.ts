import assert from 'node:assert/strict';
import { jobKey } from './legacy-jobs.ts';

Deno.test('machine credentials are purpose-specific, fail closed and never fall back to operator auth', async () => {
  const original = globalThis.Deno;
  const originalFetch = globalThis.fetch;
  type Handler = (req: Request) => Promise<Response>;
  const handlers: Handler[] = [];
  const env: Record<string,string> = {
    SITEFINDER_ACCESS_MODE: 'legacy', SITEFINDER_LEGACY_DELIVERY: 'enabled',
    SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'server',
    OUTREACH_CRON_SECRET: 'retired', GMAIL_WEBHOOK_SECRET: 'webhook', GMAIL_WATCH_CRON_SECRET: 'watch',
    FOLLOWUP_CRON_SECRET: 'schedule', FOLLOWUP_DISPATCH_SECRET: 'dispatch', GMAIL_PUBSUB_TOPIC: 'topic',
    CCS_SYNC_TOKEN: 'import', CCS_ATTIO_MIRROR_TOKEN: 'mirror', ATTIO_ACCESS_TOKEN: 'crm',
    ATTIO_PROJECT_TOKEN:'project-only', ATTIO_LEAD_TOKEN:'lead-only',
    CCS_ATTIO_AUTO_SYNC_ENABLED: 'true',
  };
  let calls = 0;
  try {
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(original,{
      serve:{value:(handler:Handler)=>handlers.push(handler)},env:{value:{get:(k:string)=>env[k]}},
    })});
    globalThis.fetch = () => { calls++; throw Error('No external connections'); };
    await import('../connect-gmail-watch/index.ts');
    await import('../renew-gmail-watches/index.ts');
    await import('../process-outreach-followups/index.ts');
    await import('../send-approved-outreach/index.ts');
    await import('../sync-ccs-projects/index.ts');
    await import('../sync-ccs-projects-to-attio/index.ts');
    await import('../gmail-outreach-webhook/index.ts');
    const expected = ['watch','watch','schedule','dispatch','import','mirror','webhook'];
    assert.equal(handlers.length,expected.length);
    const post = (i:number, key:string, body = {}) => handlers[i](new Request(
      'https://fixture.invalid/' + (i === 6 ? '?token='+encodeURIComponent(key) : ''), {
        method:'POST', body:JSON.stringify(body),
        headers:{Authorization:'Bearer fixture',[i < 4 ? 'x-sitefinder-cron-secret' : 'x-sync-token']:key},
      }));
    for (const value of ['', 'true', 'Enabled']) {
      env.SITEFINDER_LEGACY_FOLLOWUPS = env.SITEFINDER_LEGACY_WATCH = env.SITEFINDER_LEGACY_PROJECT_SYNC = value;
      for (const i of [0,1,2,3]) assert.equal((await post(i,expected[i])).status,503);
      const manual = await handlers[5](new Request('https://fixture.invalid/', {
        method:'POST', headers:{Authorization:'Bearer fixture'}, body:JSON.stringify({action:'inspect'}),
      }));
      assert.equal(manual.status,503);
    }
    env.SITEFINDER_LEGACY_FOLLOWUPS = env.SITEFINDER_LEGACY_WATCH = 'enabled';
    for (const [i, correct] of expected.entries()) {
      for (const key of new Set([...expected, 'retired', '', 'public', 'crm'])) {
        if (key !== correct) assert.equal((await post(i,key)).status,401);
      }
    }
    assert.equal((await post(5,'mirror',{action:'inspect'})).status,403);
    assert.equal((await post(5,'mirror',{action:'sync_batch',offset:0,limit:1})).status,403);
    env.CCS_ATTIO_AUTO_SYNC_ENABLED = 'false';
    assert.equal((await post(5,'mirror')).status,401);
    env.CCS_ATTIO_MIRROR_TOKEN = 'import';
    assert.equal(jobKey('mirror'),undefined);
    assert.equal(jobKey('import'),undefined);
    delete env.FOLLOWUP_DISPATCH_SECRET;
    assert.equal((await post(2,'schedule')).status,503);
    env.FOLLOWUP_DISPATCH_SECRET = 'retired';
    assert.equal((await post(3,'retired')).status,401);
    assert.equal(jobKey('watch'),'watch');
    for (const value of ['lead-only','project-only','topic']) {
      env.FOLLOWUP_DISPATCH_SECRET=value;
      assert.equal(jobKey('delivery'),undefined);
    }
    env.FOLLOWUP_CRON_SECRET = 'watch';
    assert.equal((await post(1,'watch')).status,401);
    assert.equal((await post(2,'watch')).status,401);
    assert.equal(calls,0);

    // An equal-size result is not a receipt for the selected project.
    env.CCS_ATTIO_AUTO_SYNC_ENABLED='true';
    env.CCS_ATTIO_MIRROR_TOKEN='mirror';
    const lookups:string[]=[];
    globalThis.fetch=(input,init)=>{
      lookups.push(new URL(new Request(input,init).url).pathname);
      return Promise.resolve(Response.json([{project_id:'site43'}]));
    };
    const mismatch=await post(5,'mirror',{action:'sync',project_ids:['site42']});
    assert.equal(mismatch.status,409);
    assert.deepEqual(lookups,['/rest/v1/ccs_projects']);
    assert.doesNotMatch(await mismatch.text(),/site43/);

    // Synthetic due lead. Only the dispatch credential can cross this boundary.
    env.FOLLOWUP_CRON_SECRET = 'schedule';
    env.FOLLOWUP_DISPATCH_SECRET = 'dispatch';
    const requests: Request[] = [];
    globalThis.fetch = (input, init) => {
      const req = new Request(input,init);
      requests.push(req);
      if (requests.length === 1) return Promise.resolve(Response.json({total:1,held:0,batch:[
        {id:'fiction', follow_up_step:0, gmail_message_id:'previous', updated_at:'revision'},
      ]}));
      return Promise.resolve(Response.json({ok:true, email_sent:true, lead_id:'fiction',
        follow_up_step:1, gmail_message_id:'next'}));
    };
    assert.equal((await post(2,'schedule')).status,200);
    assert.equal(requests.length,2);
    assert.equal(new URL(requests[0].url).pathname,'/rest/v1/rpc/legacy_followup_queue');
    const dispatch = requests[1];
    assert.equal(dispatch.url,'https://fixture.invalid/functions/v1/send-approved-outreach');
    assert.equal(dispatch.headers.get('authorization'),'Bearer public');
    assert.equal(dispatch.headers.get('x-sitefinder-cron-secret'),'dispatch');
    assert.equal(dispatch.redirect,'error');
    assert.deepEqual(await dispatch.json(),{lead_id:'fiction',mode:'followup',revision:'revision',step:0});
    for (const queue of [null,{total:1,held:2,batch:[]},{total:1,held:0,batch:[]}]){
      let hits=0;
      globalThis.fetch=()=>{
        hits++;
        return Promise.resolve(Response.json(queue));
      };
      assert.equal((await post(2,'schedule')).status,502);
      assert.equal(hits,1);
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis,'Deno',{value:original,configurable:true});
  }
});
