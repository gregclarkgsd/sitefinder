import assert from 'node:assert/strict';

Deno.test('verified staff need separate explicit project and approved-lead grants', async () => {
  const saved = globalThis.Deno;
  const savedFetch = globalThis.fetch;
  const id = '52e7dfdb-3970-4dba-a1d9-a15bfad63ca6';
  const other = '5098ee32-9ef8-4927-a423-b0fa16154359';
  const env: Record<string,string> = {
    SITEFINDER_ACCESS_MODE:'legacy', SUPABASE_URL:'https://fixture.invalid',
    SUPABASE_ANON_KEY:'public', SUPABASE_SERVICE_ROLE_KEY:'server',
    ATTIO_ACCESS_TOKEN:'synthetic', ATTIO_DEFAULT_OWNER_ID:'fiction',
    SITEFINDER_LEGACY_PROJECT_SYNC:'enabled', SITEFINDER_LEGACY_LEAD_SYNC:'enabled',
    SITEFINDER_LEGACY_DELIVERY:'enabled',
  };
  const handlers: Array<(req:Request)=>Promise<Response>> = [];
  const calls:string[] = [];
  try {
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(saved,{
      serve:{value:(handler:typeof handlers[number])=>handlers.push(handler)},
      env:{value:{get:(k:string)=>env[k]}},
    })});
    globalThis.fetch = (input,init) => {
      const req = new Request(input,init);
      calls.push(req.url);
      return Promise.resolve(Response.json({id,email:'fiction@gsdecorating.com',is_anonymous:false,
        email_confirmed_at:'2025-01-01T00:00:00Z',user_metadata:{role:'admin'}}));
    };
    await import('../sync-ccs-projects-to-attio/index.ts');
    await import('../sync-approved-leads-to-attio/index.ts');
    const keys = ['SITEFINDER_LEGACY_PROJECT_OPERATORS','SITEFINDER_LEGACY_LEAD_OPERATORS'];
    for (const [i,key] of keys.entries()) {
      env[keys[1-i]]=id;
      // Invalid selection distinguishes authorised parsing from an early refusal.
      const post = () => handlers[i](new Request('https://fixture.invalid/',{
        method:'POST',headers:{Authorization:'Bearer fixture'},body:'{}',
      }));
      delete env[key];
      assert.equal((await post()).status,403);
      for (const denied of [other,'*',id+',*',id+',',id+','+id,' '+id]) {
        env[key]=denied;
        assert.equal((await post()).status,403);
      }
      env[key]=other+','+id;
      assert.equal((await post()).status,400);
      assert.deepEqual([...new Set(calls)],['https://fixture.invalid/auth/v1/user']);
    }
  } finally {
    globalThis.fetch=savedFetch;
    Object.defineProperty(globalThis,'Deno',{value:saved,configurable:true});
  }
});
