import assert from 'node:assert/strict';

Deno.test('Gmail setup binds a single callback to the configured site, current operator and owned mailbox', async () => {
  const original = globalThis.Deno;
  const originalFetch = globalThis.fetch;
  const site = 'https://app.invalid';
  const endpoint = 'https://fixture.invalid/functions/v1/gmail-mailboxes';
  const user = {id:'ab50ae70-05c0-44fe-8a61-48b86b28e512', email:'fixture@gsdecorating.com',
    is_anonymous:false, email_confirmed_at:'2026-01-01T00:00:00Z'};
  const other = 'someoneelse@gsdecorating.com';
  const env: Record<string,string> = {
    SITEFINDER_ACCESS_MODE:'legacy', SUPABASE_URL:'https://fixture.invalid',
    SUPABASE_ANON_KEY:'public', SUPABASE_SERVICE_ROLE_KEY:'server',
    GMAIL_CLIENT_ID:'client', GMAIL_CLIENT_SECRET:'secret', GMAIL_PUBSUB_TOPIC:'topic',
    MAILBOX_ENCRYPTION_KEY:'fixture-£,'.repeat(4), SITEFINDER_URL:site,
  };
  type Handler = (req:Request) => Promise<Response>;
  const handlers: Handler[] = [];
  let pending: Record<string,string> = {};
  let current: object = user;
  let googleEmail = user.email;
  let suspendDuringRefresh = false;
  let revokeDuringWatch = false;
  let disconnectAt = '';
  let prior: Record<string,unknown> | null = null;
  const writes: Record<string,string>[] = [];
  const calls: string[] = [];
  const unexpected: string[] = [];
  try {
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(original,{
      serve:{value:(handler:Handler)=>handlers.push(handler)},env:{value:{get:(k:string)=>env[k]}},
    })});
    globalThis.fetch = async (input,init) => {
      const req = new Request(input,init);
      const {hostname,pathname,searchParams:q} = new URL(req.url);
      const row = (v:unknown) => Response.json(req.headers.get('accept') === 'application/json' ? [v] : v);
      if (hostname === 'fixture.invalid') {
        if (pathname === '/auth/v1/user') return Response.json(user);
        if (pathname === '/auth/v1/admin/users/'+user.id) {
          calls.push('operator');
          return Response.json(current);
        }
        if (pathname === '/rest/v1/outreach_oauth_states') {
          if (req.method === 'POST') {
            pending = await req.json();
            return new Response(null,{status:201});
          }
          if (req.method === 'DELETE' && q.get('expires_at')?.startsWith('lt.')) return new Response(null,{status:204});
          if (req.method === 'DELETE' && q.get('expires_at')?.startsWith('gt.')) {
            if (!pending.state_hash || q.get('state_hash') !== 'eq.'+pending.state_hash) return Response.json([]);
            const result = pending;
            pending = {};
            return row(result);
          }
        }
        if (pathname === '/rest/v1/outreach_mailbox_state') {
          if (req.method === 'GET') {
            if (q.get('order') === 'mailbox_email.asc')
              return Response.json([prior],{headers:{'Content-Range':'0-0/1'}});
            if (q.get('select')?.includes('display_name') &&
                (q.get('connected_by') !== 'eq.'+user.id || q.get('mailbox_email') !== 'eq.'+user.email))
              unexpected.push('unscoped mailbox list');
            return Response.json(prior ? [prior] : []);
          }
          if (req.method === 'POST' || (req.method === 'PATCH' && q.get('connected_by') === 'eq.'+user.id)) {
            if (req.method === 'PATCH' && q.has('connected_at') &&
                (q.get('is_active') !== 'eq.'+prior?.is_active ||
                 q.get('connected_at') !== 'eq.'+prior?.connected_at)) return Response.json([]);
            writes.push(await req.json());
            return req.method === 'PATCH' ? row({mailbox_email:user.email}) : new Response(null,{status:201});
          }
        }
      }
      if (hostname === 'oauth2.googleapis.com' && pathname === '/token') {
        calls.push('token');
        if (suspendDuringRefresh) current = {...user,banned_until:'2099-01-01'};
        if (disconnectAt==='token') prior={...prior,is_active:false};
        return Response.json({token_type:'Bearer',access_token:'access',refresh_token:'private-fixture'});
      }
      if (hostname === 'www.googleapis.com' && pathname.endsWith('/userinfo')) {
        calls.push('identity');
        return Response.json({email:googleEmail,verified_email:true});
      }
      if (hostname === 'gmail.googleapis.com') {
        if (pathname.endsWith('/profile')) {
          calls.push('profile');
          return Response.json({emailAddress:googleEmail});
        }
        if (pathname.endsWith('/watch')) {
          calls.push('watch');
          if (revokeDuringWatch) delete env.SITEFINDER_LEGACY_MAILBOX_OPERATORS;
          if (disconnectAt==='watch') prior={...prior,is_active:false};
          return Response.json({expiration:String(Date.now()+3600000),historyId:'123'});
        }
      }
      unexpected.push(pathname);
      throw Error('Unexpected fixture request');
    };
    await import('../gmail-mailboxes/index.ts');
    await import('../connect-gmail-watch/index.ts');
    await import('../renew-gmail-watches/index.ts');
    const post = (action:string,mailbox_email=user.email,handler=handlers[0]) => handler(new Request(endpoint,{
      method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify({action,mailbox_email}),
    }));
    const begin = async () => {
      const response = await post('begin');
      assert.equal(response.status,200);
      const state = new URL((await response.json()).auth_url).searchParams.get('state');
      assert.ok(state && pending.state_hash.length === 64 && pending.state_hash !== state);
      assert.equal(pending.requested_by,user.id);
      return endpoint+'?code=fiction&state='+state;
    };
    const callback = (url:string) => handlers[0](new Request(url));
    const result = (response:Response,status='error') => {
      assert.equal(response.status,302);
      assert.equal(response.headers.get('location'),site+'/?view=outreach&gmail='+status);
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    };
    assert.equal((await post('begin')).status,403);
    assert.equal((await post('list')).status,403);
    env.SITEFINDER_LEGACY_MAILBOX_OPERATORS = user.id;
    assert.equal((await post('list')).status,200);
    assert.equal((await post('begin')).status,503);
    env.SITEFINDER_LEGACY_MAILBOX_SETUP = 'enabled';
    assert.equal((await post('begin')).status,503);
    env.SITEFINDER_LEGACY_WATCH = 'enabled';
    for (const invalid of ['', 'http://app.invalid', site+'/path', site+'?q', 'https://user@app.invalid']) {
      env.SITEFINDER_URL = invalid;
      assert.equal((await post('begin')).status,503);
    }
    env.SITEFINDER_URL = site+'/';
    const validEnv={...env};
    for (const [key, value] of [
      ['GMAIL_CLIENT_ID',env.GMAIL_CLIENT_SECRET],
      ['GMAIL_CLIENT_SECRET',env.SUPABASE_SERVICE_ROLE_KEY],
      ['GMAIL_CLIENT_SECRET',env.MAILBOX_ENCRYPTION_KEY],
      ['GMAIL_PUBSUB_TOPIC',env.MAILBOX_ENCRYPTION_KEY],
      ['ATTIO_LEAD_TOKEN',env.GMAIL_CLIENT_SECRET],
      ['ATTIO_PROJECT_TOKEN',env.MAILBOX_ENCRYPTION_KEY],
      ['GMAIL_CLIENT_SECRET','   '],
      ['MAILBOX_ENCRYPTION_KEY','too-short'],
      ['MAILBOX_ENCRYPTION_KEY',' '.repeat(40)],
    ]) {
      const validLink=await begin();
      env[key]=value;
      assert.equal((await post('begin')).status,503,key);
      assert.equal((await callback(validLink)).status,503,key);
      assert.deepEqual(calls,[]);
      assert.equal(writes.length,0);
      if (key in validEnv) env[key]=validEnv[key]; else delete env[key];
    }
    const revoked = await begin();
    delete env.SITEFINDER_LEGACY_MAILBOX_OPERATORS;
    assert.equal((await post('watch',user.email,handlers[1])).status,403);
    result(await callback(revoked));
    assert.deepEqual(calls.splice(0),['operator']);
    env.SITEFINDER_LEGACY_MAILBOX_OPERATORS = user.id;
    const first = await begin();
    delete env.SITEFINDER_LEGACY_MAILBOX_SETUP;
    assert.equal((await callback(first)).status,503);
    env.SITEFINDER_LEGACY_MAILBOX_SETUP = 'enabled';
    for (const suffix of ['&code=duplicate','&state=duplicate','&error=denied'])
      assert.equal((await callback(first+suffix)).status,400);
    pending.return_to = 'https://elsewhere.invalid/';
    result(await callback(first));
    assert.equal((await callback(first)).status,400);
    assert.deepEqual(calls,[]);
    for (current of [{...user,id:'other'}, {...user,deleted_at:'2026-01-02'},
      {...user,banned_until:'2099-01-01'}, {...user,email_confirmed_at:null},
      {...user,email_confirmed_at:'2099-01-01'}]) {
      result(await callback(await begin()));
      assert.deepEqual(calls.splice(0),['operator']);
    }
    current = user;
    googleEmail = other;
    result(await callback(await begin()));
    assert.deepEqual(calls.splice(0),['operator','token','identity']);
    googleEmail = user.email;
    prior = {connected_by:null};
    assert.equal((await post('begin')).status,409);
    assert.deepEqual(calls,[]);
    assert.equal((await post('disconnect',other)).status,403);
    assert.equal((await post('watch',other,handlers[1])).status,403);
    assert.equal(writes.length,0);
    prior = null;
    // A successful initial lookup must not outlive a suspension during
    // token exchange or a grant removed while the provider starts tracking.
    suspendDuringRefresh=true;
    const suspended=await begin();
    result(await callback(suspended));
    assert.deepEqual(calls.splice(0),['operator','token','identity','profile','operator']);
    suspendDuringRefresh=false;
    current=user;
    assert.equal((await callback(suspended)).status,400);
    revokeDuringWatch=true;
    const withdrawn=await begin();
    result(await callback(withdrawn));
    assert.deepEqual(calls.splice(0),['operator','token','identity','profile','operator','watch','operator']);
    assert.equal(writes.length,0);
    revokeDuringWatch=false;
    env.SITEFINDER_LEGACY_MAILBOX_OPERATORS=user.id;
    assert.equal((await callback(withdrawn)).status,400);
    const link = await begin();
    result(await callback(link),'connected');
    assert.equal((await callback(link)).status,400);
    assert.deepEqual(calls.splice(0),['operator','token','identity','profile','operator','watch','operator']);
    assert.equal(writes.length,1);
    assert.equal(writes[0].connected_by,user.id);
    assert.ok(writes[0].refresh_token_ciphertext && !JSON.stringify(writes).includes('private-fixture'));
    prior = {...writes[0],gmail_history_id:'99'};
    const reconnect=await begin();
    prior = {...writes[0],is_active:false,gmail_history_id:null};
    result(await callback(reconnect));
    assert.deepEqual(calls.splice(0),['operator']);
    assert.equal(writes.length,1);
    const inactive=await begin();
    prior = {...writes[0],connected_at:'2026-01-01T00:00:00Z'};
    result(await callback(inactive));
    assert.deepEqual(calls.splice(0),['operator']);
    const replaced=await begin();
    prior = {...writes[0],gmail_history_id:'99'};
    result(await callback(replaced));
    assert.deepEqual(calls.splice(0),['operator']);
    assert.equal(writes.length,1);
    for (disconnectAt of ['token','watch']) {
      prior={...writes[0]};
      result(await callback(await begin()));
      assert.deepEqual(calls.splice(0),['operator','token','identity','profile','operator',
        ...(disconnectAt==='watch' ? ['watch','operator'] : [])]);
      assert.equal(writes.length,1);
    }
    disconnectAt='';
    prior={...writes[0]};
    const same=await begin();
    prior = {...writes[0],gmail_history_id:'100'};
    result(await callback(same),'connected');
    assert.equal(writes[1].gmail_history_id,undefined);
    calls.length=0;
    env.GMAIL_WATCH_CRON_SECRET='renew-only';
    for (const handler of [handlers[1],handlers[2]]) {
      const renew=()=>handler(new Request(endpoint,{method:'POST',
        headers:{'x-sitefinder-cron-secret':'renew-only'},body:'{}'}));
      delete env.SITEFINDER_LEGACY_MAILBOX_OPERATORS;
      assert.equal((await renew()).status,502);
      assert.deepEqual(calls.splice(0),['operator']);
      env.SITEFINDER_LEGACY_MAILBOX_OPERATORS=user.id;
      for (current of [{...user,email:other},{...user,deleted_at:'2026-01-02'}]) {
        assert.equal((await renew()).status,502);
        assert.deepEqual(calls.splice(0),['operator']);
      }
      current=user;
      env.ATTIO_LEAD_TOKEN=env.GMAIL_CLIENT_SECRET;
      assert.equal((await renew()).status,502);
      assert.deepEqual(calls.splice(0),['operator']);
      assert.equal(writes.length,2);
      delete env.ATTIO_LEAD_TOKEN;
      suspendDuringRefresh=true;
      assert.equal((await renew()).status,502);
      assert.deepEqual(calls.splice(0),['operator','token','profile','operator']);
      suspendDuringRefresh=false;
      current=user;
      revokeDuringWatch=true;
      assert.equal((await renew()).status,502);
      assert.deepEqual(calls.splice(0),['operator','token','profile','operator','watch','operator']);
      assert.equal(writes.length,2);
      revokeDuringWatch=false;
      env.SITEFINDER_LEGACY_MAILBOX_OPERATORS=user.id;
      assert.equal((await renew()).status,200);
      assert.deepEqual(calls.splice(0),['operator','token','profile','operator','watch','operator']);
      assert.equal(writes.length,3);
      const update=writes.pop()!;
      assert.equal(update.gmail_history_id,undefined);
      assert.ok(Date.parse(update.watch_expiration)>Date.now());
    }
    delete env.SITEFINDER_LEGACY_MAILBOX_OPERATORS;
    delete env.SITEFINDER_LEGACY_MAILBOX_SETUP;
    env.ATTIO_PROJECT_TOKEN=env.MAILBOX_ENCRYPTION_KEY;
    assert.equal((await post('disconnect')).status,200);
    delete env.ATTIO_PROJECT_TOKEN;
    assert.equal(writes[2].refresh_token_ciphertext,null);
    env.SITEFINDER_LEGACY_MAILBOX_OPERATORS=user.id;
    env.SITEFINDER_LEGACY_MAILBOX_SETUP='enabled';
    prior={...writes[0],...writes[2]};
    result(await callback(await begin()),'connected');
    assert.equal(writes[3].gmail_history_id,'123');
    assert.deepEqual(unexpected,[]);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis,'Deno',{value:original,configurable:true});
  }
});
