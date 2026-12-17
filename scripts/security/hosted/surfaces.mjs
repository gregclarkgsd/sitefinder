import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {stableResearchTaskId} from '../../../research-agent-ingest.js';

const bucket='sitefinder-phase-zero';

// Exercise the same pinned briefing before and after an Auth or membership
// transition. No third-party credentials or external connector involved.
export async function agentAccess(request,actor,team,status,expected=team) {
  const i=Number(team.endsWith('2'));
  const name=['Alder Mill','Birch Hall'][i];
  const call=async(name,args={})=>{
    const response=await request(actor,team,'/mcp',status,{
      jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args},
    });
    if(status!==200)return;
    const result=response.result;
    const text=result.content[0].text;
    if(expected!==team){
      assert.equal(result.isError,true);
      assert.match(text,/Workspace changed/);
      assert.doesNotMatch(text,/Alder|Birch|Hillmere|Fenbrook/);
      return;
    }
    assert.ok(!result.isError);
    const item=JSON.parse(text);
    assert.equal(item.workspace_id,team);
    return item;
  };
  if(expected===team){
    const identity=await call('get_workspace_context');
    if(status===200)assert.equal(identity.role,actor===2?'viewer':'admin');
  }
  const args={expected_workspace_id:expected};
  const context=await call('get_task_project_context',{...args,site_ids:['42']});
  const brief=await call('get_bd_brief',args);
  if(status===200 && expected===team){
    assert.deepEqual(context.results.map(p=>p.project),[name]);
    assert.equal(context.results[0].contact,i?'Call logged':'No contact logged');
    assert.equal(brief.contacted.total,i);
    assert.equal(brief.new_without_contact.total,1-i);
  }
  if(expected!==team){
    for (const name of ['list_contractors','list_locations','sitefinder_status','search_projects','get_project'])
      await call(name,name==='get_project'?{...args,site_id:'42'}:args);
  }
}
export async function denyDirectFiles(db,teams) {
  for(const j of [0,1]) {
    const storage=db.storage.from(bucket);
    const list=await storage.list(teams[j]);
    assert.equal(list.error,null);
    assert.deepEqual(list.data,[]);
    const result=await storage.download(teams[j]+'/fixture.txt');
    assert.equal(result.data,null);
    assert.ok(result.error);
  }
}

async function observe(db,seen) {
  await db.realtime.setAuth((await db.auth.getSession()).data.session.access_token);
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>finish(false),15000);
    function finish(ok){
      clearTimeout(timeout);
      if(ok)resolve();
      else reject(Error('Subscription failed'));
    }
    watchMarkers(db,seen,status=>{
      if(status==='READY')finish(true);
      if(['TIMED_OUT','CHANNEL_ERROR','CLOSED'].includes(status))finish(false);
    });
  });
}

// Joining a channel alone does not mean the database changefeed is listening.
export function watchMarkers(db,seen,report){
  let joined=false,replicating=false,ready=false;
  function check(){
    if(joined&&replicating&&!ready){
      ready=true;
      report('READY');
    }
  }
  return db.channel('refresh-'+randomUUID()).on('system',{},message=>{
    if(message.extension!=='postgres_changes')return;
    if(message.status==='ok'){
      replicating=true;
      check();
    }else{
      replicating=ready=false;
      report('CHANNEL_ERROR','database subscription');
    }
  }).on('postgres_changes',
    {event:'INSERT',schema:'public',table:'workspace_refresh'},p=>seen.push(p.new)
  ).subscribe((status,error)=>{
    if(status==='SUBSCRIBED')joined=true;
    else joined=replicating=ready=false;
    if(status==='CHANNEL_ERROR'){
      // Never expose raw SDK errors: a handshake may contain secrets.
      const category=error?.message?.match(/\b(InitializingProjectConnection|IncreaseConnectionPool|DatabaseLackOfConnections|UnableToConnectToProject|RealtimeRestarting|InvalidJWTExpiration|Unauthorized|MalformedJWT|JwtSignatureError|ConnectionRateLimitReached|ClientJoinRateLimitReached|ChannelRateLimitReached|TenantNotFound)\b/)?.[1];
      report(status,category||'channel or transport');
    }else report(status);
    check();
  },10000);
}

export async function marker(db,tenant_id) {
  const {data,error}=await db.from('workspace_refresh').insert({tenant_id}).select('id,tenant_id').single();
  assert.equal(error,null);
  return data;
}

export async function expectMarkers(seen,expected) {
  for(let tries=0;tries<100 && seen.length<expected.length;tries++)
    await new Promise(resolve=>setTimeout(resolve,100));
  if(seen.length!==expected.length || seen.some((r,i)=>r.id!==expected[i].id)){
    console.log('CHECK delivery order (expected index)',seen.map(r=>expected.findIndex(e=>e.id===r.id)), 'expected count',expected.length);
  }
  assert.deepEqual(seen.map(r=>[r.id,r.tenant_id]),expected.map(r=>[r.id,r.tenant_id]));
}

// Deliveries to different tenants can arrive in either order. Confirm each
// initial marker separately. After revocation, also require an independent
// receipt for the denied marker before issuing the viewer's positive control.
export async function viewerRevocation(clients,teams,revoke) {
  const viewer=clients[2],seen=[],owner=clients[0],ownerSeen=[],ownerExpected=[];
  async function confirmOwner(){
    ownerExpected.push(await marker(owner,teams[0]));
    await expectMarkers(ownerSeen,ownerExpected);
    return ownerExpected.at(-1);
  }
  async function confirmRetained(visible,prior){
    await confirmOwner();
    const allowed=await marker(clients[1],teams[1]);
    const expected=[...prior,allowed];
    await expectMarkers(visible,expected);
    // Keep listening through another delivery on the retained side. Never
    // discard or filter a late foreign event before comparing exact IDs.
    expected.push(await marker(clients[1],teams[1]));
    await expectMarkers(visible,expected);
    return expected;
  }
  try {
    await Promise.all([observe(owner,ownerSeen),observe(viewer,seen)]);
    const before=[await confirmOwner()];
    await expectMarkers(seen,before);
    before.push(await marker(clients[1],teams[1]));
    await expectMarkers(seen,before);
    await revoke();
    const retained=await confirmRetained(seen,before);
    await viewer.removeAllChannels();
    assert.equal(viewer.realtime.isConnected(),false);
    await expectMarkers(seen,retained);
    const after=[];
    await observe(viewer,after);
    const expected=await confirmRetained(after,[]);
    await Promise.all([viewer.removeAllChannels(),owner.removeAllChannels()]);
    await expectMarkers(after,expected);
    await expectMarkers(ownerSeen,ownerExpected);
  } finally {
    await Promise.all([viewer.removeAllChannels(),owner.removeAllChannels()]);
  }
}

export async function subscriptions(clients,teams){
  const seen=[[],[]];
  try{
    await Promise.all(clients.slice(0,2).map((c,i)=>observe(c,seen[i])));
    // Each own marker is an ordered positive control after the other tenant's insert.
    const expected=[[],[]];
    for(const i of [0,1,0,1]){
      expected[i].push(await marker(clients[i],teams[i]));
    }
    for(const i of [0,1]){
      await expectMarkers(seen[i],expected[i]);
      console.log('CHECK realtime',i,'received',seen[i].length,'foreign',seen[i].filter(r=>r.tenant_id!==teams[i]).length);
    }
    for(const i of [0,1]) {
      const denied=await clients[i].from('workspace_refresh').insert({tenant_id:teams[1-i]});
      assert.equal(denied.error?.code,'42501');
    }
  }finally{
    await Promise.all(clients.slice(0,2).map(c=>c.removeAllChannels()));
  }
}

export async function research(clients,teams,request,mark){
  const companies=['Alder','Birch'].map(companyName=>({companyId:'same',companyName,domain:companyName.toLowerCase()+'.test'}));
  const queue=i=>({name:'Synthetic '+companies[i].companyName,companies:[companies[i]],
    sources:{website:true,apollo:false,companiesHouse:false,procurement:false},apolloMaxPeople:1,procurementDays:0});
  const claim={workerId:'isolated-test',availableSources:['website']};
  const runs=[];
  for(const i of [0,1]){
    mark('queue '+i);
    const tenant=teams[i];
    const bot=clients[3+i];
    assert.deepEqual((await bot.from('ccs_projects').select('project_id')).data,[]);
    // A later binding must not inherit historical research, even for the
    // identical synthetic account, requester, company ID and domain.
    assert.deepEqual((await bot.from('research_runs').select('id').limit(1)).data,[]);
    assert.deepEqual((await clients[i].from('research_workers').select('user_id')).data,[]);
    await request(2,tenant,'/api/research/runs',403,queue(i));
    await request(i,tenant,'/api/research/runs',409,queue(1-i));
    await request(i,tenant,'/api/research/worker/claim',403,claim);
    await request(3+i,teams[1-i],'/api/research/worker/claim',403,claim);
    await request(3+i,tenant,'/api/projects',403);
    const queued=await request(i,tenant,'/api/research/runs',201,queue(i));
    runs.push(queued.runId);
  }
  for(const i of [0,1]){
    mark('worker claim '+i);
    const tenant=teams[i],runId=runs[i],worker=3+i;
    const taskId=stableResearchTaskId(runId,'same');
    assert.deepEqual((await clients[worker].from('research_runs').select('id').eq('status','queued')).data,[{id:runId}]);
    await request(worker,tenant,'/api/research/runs/'+runs[1-i]+'/control',404);
    const result=await request(worker,tenant,'/api/research/worker/claim',200,claim);
    assert.equal(result.run.id,runId);
    assert.deepEqual(result.run.companies,[companies[i]]);
    assert.equal((await request(worker,tenant,'/api/research/worker/claim',200,claim)).claimed,false);
    mark('worker progress '+i);
    const id=randomUUID();
    const candidate={id,runId,taskId,externalCandidateId:'same',companyId:'same',name:'Synthetic Buyer',
      jobTitle:'Buyer',roleCategory:'Commercial',sourceKind:'website',sourceUrl:'https://'+companies[i].domain+'/',
      crmComparison:'missing_from_both',emailStatus:'public_email_found',confidence:0.9};
    const submit=(body,status=202)=>request(worker,tenant,'/api/research/ingest',status,body);
    const event={runId,sequence:1,eventType:'company',message:'Fixture started'};
    const log={type:'event.append',event};
    const evidence={type:'candidate.upsert',candidate};
    mark('evidence race '+i);
    for(const body of [log,evidence]){
      const replies=await Promise.all([submit(body),submit(body)]);
      for(const reply of replies) assert.deepEqual(reply,{accepted:true,type:body.type});
      await request(4-i,teams[1-i],'/api/research/ingest',409,body);
    }
    await submit({...log,event:{...event,message:'Changed'}},409);
    await submit({...log,event:{...event,sequence:0}},409);
    const logs=await clients[i].from('research_events').select('sequence,message,created_by')
      .eq('run_id',runId).eq('sequence',1);
    assert.deepEqual(logs.data,[{sequence:1,message:event.message,created_by:null}]);
    mark('human review '+i);
    const review='/api/research/candidates/'+id+'/review';
    await request(1-i,teams[1-i],review,409,{decision:'approved'});
    await request(2,tenant,review,403,{decision:'approved'});
    const approval=await request(i,tenant,review,200,{decision:'approved'});
    assert.equal(approval.crmWritebackAuthorized,false);
    const reviewed=()=>clients[i].from('research_candidates').select('*').eq('id',id).single();
    const before=await reviewed();
    assert.equal(before.data?.review_status,'approved');
    await submit(evidence);
    await submit({...evidence,candidate:{...candidate,confidence:0.9001}},409);
    await submit({...evidence,candidate:{...candidate,name:'Changed'}},409);
    assert.deepEqual((await reviewed()).data,before.data);
    mark('terminal receipt '+i);
    const run={id:runId,status:'completed',companiesChecked:1,pagesInspected:1,peopleFound:1,
      completedAt:new Date().toISOString().replace('Z','123Z')};
    const finish={type:'run.status',run};
    const replies=await Promise.all([submit(finish),submit(finish)]);
    for(const reply of replies) assert.deepEqual(reply,{accepted:true,type:'run.status'});
    const readRun=async()=>{
      const result=await clients[i].from('research_runs').select('*').eq('id',runId).single();
      assert.equal(result.data?.status,'completed');
      return result.data;
    };
    const saved=await readRun();
    await submit(finish);
    for(const change of [{status:'failed'},{companiesChecked:0},{pagesInspected:2},{peopleFound:0},
        {failureMessage:'Changed'},{completedAt:run.completedAt.slice(0,-4)+'124Z'},{completedAt:undefined}])
      await submit({...finish,run:{...run,...change}},409);
    await request(4-i,teams[1-i],'/api/research/ingest',409,finish);
    await request(i,tenant,'/api/research/ingest',403,finish);
    assert.deepEqual(await readRun(),saved);
    await submit(evidence,409);
    await submit(log,409);
    const after=await clients[i].from('research_candidates').select('review_status').eq('id',id);
    assert.deepEqual(after.data,[{review_status:'approved'}]);
    assert.deepEqual((await clients[1-i].from('research_candidates').select('id').eq('id',id)).data,[]);
  }
}
