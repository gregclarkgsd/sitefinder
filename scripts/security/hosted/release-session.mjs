// Real read-only HTTP routes and MCP transport. Synthetic Auth and PostgREST
// replies only; the sole allowed network destination is this loopback port.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {loadRoutes} from './local-api.mjs';
import {stageURL} from './prepare.mjs';
import {openWorkspaceSession} from '../../../mcp/workspace-session.js';
import {checkWorkspaceAgent} from '../../../mcp/agent-readiness.js';
import {preparePrivateDay} from '../../../mcp/prepare-day.js';

const rollback=process.argv[2]==='--rollback';
const releases=rollback ? await import('./release-pair.mjs') : null;
const revision=releases?.candidate??'a'.repeat(40),old=releases?.previous??'b'.repeat(40);
const url=stageURL('ezkqrrufvstfvbtrdjao');
const teams=[1,2].map(n=>'20000000-0000-4000-8000-00000000000'+n);
const now=new Date(Date.now()-10000).toISOString();
const server=createServer();
const request=globalThis.fetch;
server.listen(0,'127.0.0.1');
await once(server,'listening');
const port=String(server.address().port);
const base='http://127.0.0.1:'+port;
let mode='normal',reads=0,legacy=false;
let holdOnRead=0, dueQuotes=false, missingDiscovery=false;
globalThis.fetch=async(input,init)=>{
  const {origin,pathname,searchParams}=new URL(input.url??input);
  const headers=new Headers(init?.headers??input.headers);
  if(origin===base){
    const internal=pathname.startsWith('/api/');
    if(internal){
      assert.equal(headers.get('x-sitefinder-revision'),legacy ? old : revision);
      reads++;
    }
    const response=await request(input,{...init,redirect:'error'});
    if(internal && mode!=='normal'){
      const altered=new Headers(response.headers);
      if(mode==='missing')altered.delete('x-sitefinder-revision');
      else altered.set('x-sitefinder-revision',old);
      return new Response(response.body,{status:response.status,headers:altered});
    }
    return response;
  }
  assert.equal(origin,url);
  assert.equal(headers.get('authorization'),'Bearer fictional');
  assert.equal(init?.method??'GET','GET');
  if(pathname==='/auth/v1/user')
    return Response.json({id:'10000000-0000-4000-8000-000000000001',is_anonymous:false});
  const team=teams.find(id=>searchParams.get(pathname==='/rest/v1/tenants'?'id':'tenant_id')==='eq.'+id);
  assert.ok(team);
  const name=team===teams[0]?'Alder':'Birch';
  const rows=data=>Response.json(data.map(row=>({...row,tenant_id:team})),{
    headers:{'Content-Range':data.length?'0-'+(data.length-1)+'/'+data.length:'*/0'}});
  switch(pathname){
    case '/rest/v1/workspace_imports':return rows([{captured_at:now,imported_at:now,
      baseline:false,accepted:2,new_projects:2,changed_projects:0}]);
    case '/rest/v1/tenants':return rows([{id:team,name}]);
    case '/rest/v1/tenant_members':return rows([{role:'viewer'}]);
    case '/rest/v1/ccs_projects':return rows(['42','43'].filter(id=>!searchParams.get('project_id')?.startsWith('in.') ||
      searchParams.get('project_id').split(/[(),]/).includes('site'+id)).map(id=>({project_id:'site'+id,first_seen_at:missingDiscovery && id==='43' ? null : now,
      discovered_after_baseline:true,site_closed:false,detail_last_checked_at:now,detail_data:{SiteClosed:false},
      source_data:{Name:name+' Works'+(id==='42'?'':' Annex'),MainContractorId:7,
        Client:name+' Client '+id,ClientId:Number(id)},package:null})));
    case '/rest/v1/lead_tracking':return rows(dueQuotes ? ['42','43'].map((id,i)=>({
      project_id:'site'+id,stage:'quoting',next_action_at:'2025-01-0'+(i+1)+'T12:00:00Z',
    })) : []);
    case '/rest/v1/outreach_leads':
      if (searchParams.has('or')) return rows([]);
      return rows(holdOnRead && --holdOnRead===0 ? [{
        id:'30000000-0000-4000-8000-000000000042',project_id:'site42',status:'suppressed',
        recipient_email:'held@example.test',
      }] : []);
    case '/rest/v1/outreach_suppressions':
    case '/rest/v1/outreach_reply_outcomes':
    case '/rest/v1/outreach_communications':return rows([]);
    default:throw Error('Unexpected fixture request');
  }
};
try {
  const settings={
    PORT:port,SITEFINDER_URL:base,SITEFINDER_LOOPBACK:'enabled',
    SITEFINDER_ACCESS_MODE:'workspace',SITEFINDER_WORKSPACE_UI:'enabled',
    SITEFINDER_WORKSPACE_HISTORY:'enabled',SITEFINDER_WORKSPACE_IMPORTS:'enabled',
    SITEFINDER_STAGING_REVISION:revision,
    VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  };
  const current=releases ? await releases.routes(revision,settings) : await loadRoutes(settings);
  const prior=releases && await releases.routes(old,{...settings,SITEFINDER_STAGING_REVISION:old});
  server.on('request',(req,res)=>(legacy?prior:current)(req,res));
  for(const team of teams){
    const client=new Client({name:'synthetic-release',version:'1'});
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{
        requestInit:{headers:{Authorization:'Bearer fictional','X-SiteFinder-Workspace':team}},
      }));
      const call=(name,args)=>client.callTool({name,arguments:args});
      if(rollback)await releases.walk(client,team,value=>{legacy=value;});
      const selected={workspace_id:team,role:'viewer',offline_demo:false,staging_revision:revision};
      const ready=await checkWorkspaceAgent(client,selected);
      assert.deepEqual(ready,{state:'checked',offline_demo:false,tools:8,role:'viewer',
        versioned:true,contact_authorised:false});
      for (const patch of [{role:'admin'},{workspace_id:teams.find(id=>id!==team)},
        {offline_demo:true,staging_revision:undefined},{staging_revision:old}])
        await assert.rejects(checkWorkspaceAgent(client,{...selected,...patch}),/Cannot confirm/);
      console.log('PASS workspace agent selection, role, release and mode');
      const session=await openWorkspaceSession(client,team,revision);
      const morning=await session.read('get_bd_brief');
      const detail=await session.read('get_project',{site_id:'site42'});
      assert.equal(detail.task_context_digest,morning.task_context_digest);
      assert.equal(detail.project_name,session.identity.workspace_name+' Works');
      const manual={workspace_id:team,role:'viewer',text:'-,window,CCS 42\n1/7/2034,,CCS 600\n-,2/7/2034,CCS 42'};
      const sent=[];
      const agent={callTool(req){sent.push(req);return client.callTool(req)}};
      const firstDay=await preparePrivateDay(agent,{
        workspace_id:team,role:'viewer',staging_revision:revision,when_unconfigured:'overview',
      },{state:'unknown'});
      assert.equal(firstDay.day.order_source,'unconfigured');
      const selection=await firstDay.reviewTaskList(manual);
      assert.equal(selection.contact_authorised,false);
      assert.equal(selection.task_coverage,'not_checked');
      assert.deepEqual(selection.rows.map(r=>[r.link,r.repeated,r.project?.name]),[
        ['matched',true,detail.project_name],['unresolved',false,undefined],['matched',true,detail.project_name],
      ]);
      assert.deepEqual(sent.filter(req=>req.name==='get_task_project_context')
        .map(req=>req.arguments.site_ids),[['42','600']]);
      assert.doesNotMatch(JSON.stringify(sent),/window|2034|CCS 42/);
      holdOnRead=1;
      await assert.rejects(firstDay.reviewTaskList(manual),/Discard/);
      assert.equal(holdOnRead,0);
      console.log('PASS first morning, private task dates and changed contact hold:',session.identity.workspace_name);
      for (const step of [1,2]) {
        const changed=await openWorkspaceSession(client,team,revision);
        await changed.read('get_bd_brief');
        holdOnRead=step;
        await assert.rejects(changed.read('get_project',{site_id:'42'}),/Discard/);
        assert.equal(holdOnRead,0);
        await assert.rejects(changed.read('search_projects'),/Discard/);
      }
      console.log('PASS contact hold during detail or register confirmation stops briefing:',session.identity.workspace_name);
      const directory=await session.read('list_contractors',{portfolio_role:'client',limit:1});
      assert.equal(directory.total_matches,2);
      const companyPage=await session.read('list_contractors',{portfolio_role:'client',portfolio_cursor:directory.next_cursor});
      assert.equal(companyPage.companies[0].company,session.identity.workspace_name+' Client 43');
      const listed=await session.read('search_projects',companyPage.companies[0].search_projects);
      assert.deepEqual(listed.projects.map(p=>p.site_id),['43']);
      console.log('PASS selected client portfolio and register continuation:',session.identity.workspace_name);
      const discovery=morning.new_projects.search_projects;
      const page=await session.read('search_projects',{...discovery,offset:1,limit:1});
      assert.equal(page.discovery_digest,discovery.discovery_digest);
      assert.equal(page.returned,1);
      const combined=await openWorkspaceSession(client,team,revision);
      const refs=team===teams[0]?['site43',null,'43']:undefined;
      const start=await combined.morningReview(refs,{limit:1});
      assert.equal(start.review.new_without_contact.next_offset,1);
      assert.deepEqual(start.review.new_without_contact.research.map(p=>p.site_id),['42']);
      const next=await combined.nextResearchPage(refs);
      assert.equal(next.next_offset,null);
      assert.equal(next.task_coverage,refs?'unresolved_links':'not_checked');
      assert.deepEqual(next.already_assigned,refs?[{site_id:'43',task_indices:[0,2]}]:[]);
      assert.deepEqual(next.research.map(p=>p.project_name),refs?[]:['Birch Works Annex']);
      assert.doesNotMatch(JSON.stringify(next),refs?/Birch/:/Alder/);
      const partial=await openWorkspaceSession(client,team,revision);
      await partial.morningReview(refs,{limit:1});
      holdOnRead=1;
      await assert.rejects(partial.nextResearchPage(refs),/discard/i);
      assert.equal(holdOnRead,0);
      await assert.rejects(partial.read('sitefinder_status'),/discard/i);
      console.log('PASS task-aware discovery continuation and new contact block:',combined.identity.workspace_name);
      dueQuotes=true;
      const checks=await openWorkspaceSession(client,team,revision);
      const first=await checks.morningReview(refs,{limit:1});
      assert.equal(first.review.daily_review.next_offset,1);
      assert.deepEqual(first.review.daily_review.examples[0].task_indices,refs?[]:null);
      const last=await checks.nextDailyPage(refs);
      assert.equal(last.next_offset,null);
      assert.deepEqual(last.examples[0].task_indices,refs?[0,2]:null);
      assert.equal(last.examples[0].project,checks.identity.workspace_name+' Works Annex');
      assert.equal(last.examples[0].reasons[0].label,'Quote review');
      assert.ok(last.examples[0].needs_review);
      missingDiscovery=true;
      const limited=await openWorkspaceSession(client,team,revision);
      const {review}=await limited.morningReview(refs,{limit:1});
      assert.equal(review.discovery_unavailable,'incomplete_dates');
      assert.equal(review.new_projects,null);
      assert.equal(review.import_checks.search_projects.expected_revision,revision);
      const diagnostic=await limited.read('search_projects',review.import_checks.search_projects);
      assert.equal(diagnostic.total_matches,review.import_checks.total);
      assert.ok(diagnostic.projects.find(row=>row.site_id==='43').import_checks.includes('first_seen'));
      assert.deepEqual((await limited.nextDailyPage(refs)).examples,last.examples);
      missingDiscovery=false;
      await assert.rejects(limited.read('search_projects',review.import_checks.search_projects),/discard/i);
      console.log('PASS due quotes with incomplete discovery and stale diagnostics:',checks.identity.workspace_name);
      dueQuotes=false;
      console.log('PASS quote reviews alongside supplied tasks:',checks.identity.workspace_name);
      const heldList=await openWorkspaceSession(client,team,revision);
      const prior=await heldList.read('get_bd_brief');
      assert.equal(prior.do_not_contact.total,0);
      holdOnRead=1;
      await assert.rejects(heldList.read('search_projects',prior.do_not_contact.search_projects),/discard/i);
      assert.equal(holdOnRead,0);
      const interruptedList=await openWorkspaceSession(client,team,revision);
      holdOnRead=1;
      await assert.rejects(interruptedList.read('search_projects',{...discovery,offset:1,limit:1}),/discard/i);
      assert.equal(holdOnRead,0);
      const interruptedMorning=await openWorkspaceSession(client,team,revision);
      await interruptedMorning.taskCards(['42']);
      const isolated=await openWorkspaceSession(client,team,revision);
      holdOnRead=1;
      const held=await isolated.read('get_bd_brief');
      assert.equal(held.do_not_contact.total,1);
      assert.notEqual(held.task_context_digest,morning.task_context_digest);
      holdOnRead=1; // Existing job now suppressed; no new import or version.
      await assert.rejects(interruptedMorning.read('get_bd_brief'),/discard/i);
      await assert.rejects(interruptedMorning.read('sitefinder_status'),/discard/i);
      assert.equal(holdOnRead,0);
      const {cards}=await session.taskCards(['site42',null,'0042','43','42','123456']);
      assert.deepEqual(cards.map(card=>card.matched),[true,false,false,true,true,false]);
      assert.equal(cards[0].manual_reference,'CCS 42');
      assert.equal(cards[0].other_jobs.examples[0].site_id,'43');
      assert.deepEqual(cards[0],cards[4]);
      assert.notEqual(cards[0],cards[4]);
      assert.doesNotMatch(JSON.stringify(cards),team===teams[0]?/Birch/:/Alder/);
      const batch=['42',...Array.from({length:24},(_,i)=>String(100+i)),'43'];
      const prepared=await session.taskCards(batch);
      assert.equal(prepared.cards[0].matched,true);
      assert.equal(prepared.cards[25].matched,true);
      const interrupted=await openWorkspaceSession(client,team,revision);
      holdOnRead=2; // Suppress an earlier card during page two, same import.
      await assert.rejects(interrupted.taskCards(batch),/Discard the briefing/);
      assert.equal(holdOnRead,0);
      await assert.rejects(interrupted.read('get_bd_brief'),/Discard the briefing/);
      const read=async(name,args)=>{
        const result=await call(name,args);
        assert.ok(!result.isError,result.content[0].text);
        const data=JSON.parse(result.content[0].text);
        assert.equal(data.workspace_id,team);
        assert.equal(data.staging_revision,revision);
        return data;
      };
      const identity=await read('get_workspace_context',{});
      const scope={expected_workspace_id:team,expected_revision:identity.staging_revision};
      const brief=await read('get_bd_brief',scope);
      await read('search_projects',brief.daily_review.search_projects);
      const tasks=await read('get_task_project_context',{...scope,site_ids:['42']});
      assert.equal(tasks.results[0].project,identity.workspace_name+' Works');
      const before=reads;
      for(const name of ['get_bd_brief','get_task_project_context']){
        const result=await call(name,{expected_workspace_id:team,...(name==='get_task_project_context'?{site_ids:['42']}:{})});
        assert.equal(result.isError,true);
        assert.match(result.content[0].text,/expected_revision/);
        assert.equal(reads,before);
      }
      for(const state of ['stale','missing','changed']){
        mode=state==='stale'?'normal':state;
        const result=await call('get_bd_brief',{...scope,expected_revision:state==='stale'?old:revision});
        assert.equal(result.isError,true);
        assert.match(result.content[0].text,/release changed/);
        assert.doesNotMatch(result.content[0].text,/Alder|Birch/);
        if(state==='stale')assert.equal(reads,before);
      }
      mode='normal';
      assert.equal(reads,before+2);
      await read('sitefinder_status',scope);
      console.log('PASS release continuity and older API response rejection:',identity.workspace_name);
    } finally {await client.close();}
  }
} finally {
  globalThis.fetch=request;
  server.close();
  server.closeAllConnections();
}
