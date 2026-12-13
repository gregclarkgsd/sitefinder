import assert from 'node:assert/strict';

Deno.test('legacy importer requires a matching atomic receipt before any CRM handoff',async()=>{
  const original=globalThis.Deno;
  const originalFetch=globalThis.fetch;
  const env:Record<string,string>={
    SITEFINDER_ACCESS_MODE:'legacy',SUPABASE_URL:'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY:'fixture',CCS_SYNC_TOKEN:'import',
    CCS_ATTIO_AUTO_SYNC_ENABLED:'true',CCS_ATTIO_MIRROR_TOKEN:'mirror',
  };
  type Handler=(req:Request)=>Promise<Response>;
  const handlers:Handler[]=[];
  try {
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:Object.create(original,{
      serve:{value:(handler:Handler)=>handlers.push(handler)},env:{value:{get:(k:string)=>env[k]}},
    })});
    await import('../sync-ccs-projects/index.ts');
    assert.equal(handlers.length,1);
    for(const scenario of ['busy','lost','invalid','refused','confirmed']) {
      const seen:string[]=[];
      const expected={total:2,added:1,changed:1,errors:1,baseline:false};
      let publication:any;
      let failedStatus:string|null=null;
      let mirror:any;
      globalThis.fetch=async(input,init)=>{
        const req=new Request(input,init);
        const url=new URL(req.url);
        const path=url.pathname;
        if(path==='/rest/v1/ccs_sync_runs' && req.method==='POST'){
          seen.push('start');
          return scenario==='busy'?Response.json({code:'23505',message:'private'},{status:409}):Response.json({id:17});
        }
        if(path.endsWith('/sitemarkers.json')){
          seen.push('markers');
          return Response.json(['site42','site43'].map(Id=>({Id,LaId:'City of London'})));
        }
        if(path==='/rest/v1/ccs_projects' && req.method==='GET'){
          seen.push('read');
          return Response.json([{project_id:'site42',payload_hash:'old',is_active:true,
            detail_data:{Id:42,MarkerEmail:'prior@example.test'}}],{headers:{'content-range':'0-0/1'}});
        }
        if(path.endsWith('/42/null')) return new Response(null,{status:503});
        if(path.endsWith('/43/null')) return Response.json({Id:43,SiteClosed:false});
        if(path==='/rest/v1/rpc/publish_legacy_catalogue'){
          seen.push('publish');
          publication=await req.json();
          if(scenario==='lost') throw Error('private lost receipt');
          if(scenario==='refused') return Response.json({message:'private details'},{status:400});
          return Response.json({...expected,run:scenario==='invalid'?18:17});
        }
        if(path==='/rest/v1/ccs_sync_runs' && req.method==='PATCH'){
          seen.push('conditional failure');
          failedStatus=url.searchParams.get('status');
          return Response.json(scenario==='refused'?[{id:17}]:[]);
        }
        if(path==='/functions/v1/sync-ccs-projects-to-attio'){
          seen.push('mirror');
          mirror=await req.json();
          return Response.json({synced:1});
        }
        seen.push('unexpected');
        throw Error('No other writes or connections');
      };
      const response=await handlers[0](new Request('https://fixture.invalid/',{
        method:'POST',headers:{'x-sync-token':'import'},
      }));
      const result=await response.json();
      assert.doesNotMatch(JSON.stringify(result),/private|prior@example/);
      if(scenario==='busy'){
        assert.equal(response.status,409);
        assert.deepEqual(seen,['start']);
        continue;
      }
      assert.equal(publication.p_run,17);
      assert.deepEqual(publication.p_expected,expected);
      assert.equal(publication.p_rows[0].marker_email,null);
      assert.equal(publication.p_rows[0].detail_data,null);
      assert.equal(publication.p_rows[1].project_id,'site43');
      assert.deepEqual(seen,['start','markers','read','publish',scenario==='confirmed'?'mirror':'conditional failure']);
      if(scenario==='confirmed'){
        assert.equal(response.status,200);
        assert.deepEqual(mirror,{action:'sync',project_ids:['site43']});
      } else {
        assert.equal(response.status,500);
        assert.equal(failedStatus,'eq.running');
        assert.equal(!!result.run_persistence_error,scenario!=='refused');
      }
    }
  } finally {
    globalThis.fetch=originalFetch;
    Object.defineProperty(globalThis,'Deno',{configurable:true,value:original});
  }
});
