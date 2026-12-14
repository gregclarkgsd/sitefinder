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
    const receipt={ok:true,requested:1,synced:1,failed:0,complete:true,project_ids:['site43'],failed_ids:[]};
    const mirrorResults=new Map([
      ['confirmed',()=>Response.json(receipt)],
      ['missing',()=>Response.json({})],
      ['wrong project',()=>Response.json({...receipt,project_ids:['site42']})],
      ['wrong count',()=>Response.json({...receipt,synced:'1'})],
      ['partial',()=>Response.json({...receipt,ok:false,synced:0,failed:1,project_ids:[],failed_ids:['site43']},{status:207})],
      ['refused mirror',()=>Response.json({...receipt,error:'private details'},{status:500})],
      ['interrupted',()=>{throw Error('private outage')}],
    ]);
    const largeCases=['two batches','mixed batch','overlap'];
    let previousSite:Record<string,unknown>|undefined;
    for(const scenario of ['busy','lost','invalid','refused',...mirrorResults.keys(),...largeCases,'returned']) {
      const seen:string[]=[];
      const many=largeCases.includes(scenario);
      const ids=Array.from({length:many?11:1},(_,i)=>'site'+(43+i));
      const expected={total:ids.length+1,added:ids.length,changed:1,errors:1,baseline:false};
      if(scenario==='returned') Object.assign(expected,{added:0,changed:2});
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
          return Response.json(['site42',...ids].map(Id=>({Id,LaId:'City of London'})));
        }
        if(path==='/rest/v1/ccs_projects' && req.method==='GET'){
          seen.push('read');
          const rows:unknown[]=[{project_id:'site42',payload_hash:'old',is_active:true,
            detail_data:{Id:42,MarkerEmail:'prior@example.test'}}];
          if(scenario==='returned'){
            assert.ok(previousSite);
            rows.push({...previousSite,is_active:false});
          }
          return Response.json(rows,{headers:{'content-range':'0-'+(rows.length-1)+'/'+rows.length}});
        }
        if(path.endsWith('/42/null')) return new Response(null,{status:503});
        const detail=path.match(/\/(\d+)\/null$/);
        if(detail) return Response.json({Id:Number(detail[1]),SiteClosed:false});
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
          if(many) {
            const batch=mirror.project_ids as string[];
            const failed=scenario==='two batches'?0:1;
            return Response.json({ok:!failed,complete:true,requested:batch.length,
              synced:batch.length-failed,failed,project_ids:batch.slice(failed).reverse(),
              failed_ids:failed?[batch[scenario==='overlap'?1:0]]:[]},{status:failed?207:200});
          }
          return mirrorResults.get(scenario)!();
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
      if(scenario==='confirmed') previousSite=publication.p_rows[1];
      if(scenario==='returned'){
        assert.equal(response.status,200);
        assert.equal(result.attioEligibleProjects,0);
        assert.deepEqual(seen,['start','markers','read','publish']);
        continue;
      }
      if(many){
        const complete=scenario==='two batches';
        assert.deepEqual(seen,['start','markers','read','publish','mirror',...(complete?['mirror']:[])]);
        assert.equal(result.attioEligibleProjects,11);
        assert.equal(result.attioRequestedProjects,complete?11:10);
        assert.equal(result.attioSyncedProjects,complete?11:scenario==='overlap'?0:9);
        assert.equal(result.attioSyncErrors.length,complete?0:1);
        assert.deepEqual(mirror.project_ids,complete?ids.slice(10):ids.slice(0,10));
        continue;
      }
      assert.deepEqual(seen,['start','markers','read','publish',mirrorResults.has(scenario)?'mirror':'conditional failure']);
      if(mirrorResults.has(scenario)){
        assert.equal(response.status,200);
        assert.equal(result.ok,true); // Catalogue publication is independent.
        assert.equal(result.attioRequestedProjects,1);
        assert.equal(result.attioSyncedProjects,scenario==='confirmed'?1:0,scenario);
        assert.equal(result.attioSyncErrors.length,scenario==='confirmed'?0:1,scenario);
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
