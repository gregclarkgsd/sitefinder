import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { openWorkspaceSession } from './mcp/workspace-session.js';
import { awardResearch } from './src/projectInbox.js';
import { demoRegister } from './src/demoRegister.js';

const workspace='20000000-0000-4000-8000-000000000001';
const revision='b'.repeat(40);
const pinned={expected_workspace_id:workspace,expected_revision:revision};
const query={award_site_id:'52',company_check:{company:'Westmere Build'}};

test('award checks distinguish a listed company, a quote recipient and an award without borrowing a contractor ID',()=>{
  const project=demoRegister('alder','admin').projects[10];
  const live=project.Package;
  const target=awardResearch(project);
  assert.deepEqual(target.company_check,query.company_check);
  assert.equal(target.listed_contractor,'different_name');
  assert.equal(target.pricing_company,'different_name');
  assert.equal(target.contact_authorised,false);
  assert.equal(target.lookup_authorised,false);
  assert.doesNotMatch(JSON.stringify(target),/Phoenix|MainContractorId|quote_source|priced_for/);
  const check=patch=>awardResearch({...project,Package:{...live,...patch}});
  assert.equal(check({awarded_to:' PHOENIX   projects '}),null);
  assert.equal(check({priced_for:'Westmere Build'}).pricing_company,'same_name');
  assert.equal(check({awarded_to:'Phoenix Projects',priced_for:'Different Firm'}).listed_contractor,'same_name');
  assert.equal(check({quote_status:null,priced_for:null}).pricing_company,'unknown');
  assert.equal(awardResearch({...project,MainContractor:null}).listed_contractor,'unknown');
  for (const patch of [{awarded_to:null},{awarded_to:'x'.repeat(241)},{awarded_to:'Bad\nName'},
      {stage:'Tender'},{stage_source:' '},{stage:'Unknown'}]) assert.equal(check(patch),null);
  for (const patch of [{Package:null},{Contact:undefined},{Id:'bad'},{Contact:{...project.Contact,referenceConflict:true}}])
    assert.equal(awardResearch({...project,...patch}),null);
});

async function fixture(t) {
  const feed=demoRegister('alder','viewer');
  feed.workspace=feed.shortlistProfile.workspace_id=workspace;
  const focus=feed.shortlistProfile.focus;
  const state={reads:0,change:null};
  const server=createSiteFinderMcpServer({client:{
    workspace:true,workspaceId:workspace,revision,
    identity:async()=>({workspace_id:workspace,role:'viewer',workspace_focus:focus,
      workspace_morning:feed.shortlistProfile.morning}),
    listProjects:async()=>structuredClone(feed),
    researchCoverage:async()=>{
      state.reads++;
      const response={workspace_id:workspace,workspace_focus:structuredClone(focus),results:[]};
      state.change?.(feed.projects[10],response);
      return response;
    },
  }});
  const client=new Client({name:'award-check',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await client.close();await server.close()});
  await server.connect(right);
  await client.connect(left);
  const session=await openWorkspaceSession(client,workspace,revision);
  const context=await session.read('get_task_project_context',{site_ids:['52']});
  assert.deepEqual(context.results[0].award_research.company_check,query.company_check);
  const args={...pinned,...query,task_context_digest:context.task_context_digest};
  const call=patch=>client.callTool({name:'list_contractors',arguments:{...args,...patch}});
  return {state,session,call,args,client};
}

test('wrong workspace, revision, missing snapshot or former contractor never starts a company read',async t=>{
  const {state,call,session}=await fixture(t);
  for (const patch of [{expected_workspace_id:'20000000-0000-4000-8000-000000000002'},
      {expected_revision:'c'.repeat(40)},{task_context_digest:undefined},{task_context_digest:'d'.repeat(64)},
      {award_site_id:'46'},{company_check:{company:'Phoenix Projects'}},{query:'Westmere'},
      {award_site_id:undefined},{company_check:undefined}])
    assert.ok((await call(patch)).isError,JSON.stringify(patch));
  assert.equal(state.reads,0);
  const result=await session.read('list_contractors',query);
  assert.equal(result.company_check.state,'unmatched');
  assert.equal(result.company_check.records,0);
  assert.equal(state.reads,1);
});
for (const change of ['award','recipient','source','focus','workspace']) {
  test('discard award lookup when the '+change+' changes during research',async t=>{
    const {state,session}=await fixture(t);
    state.change=(project,result)=>{
      if (change==='award') project.Package.awarded_to='Replacement';
      if (change==='recipient') project.Package.priced_for='Another';
      if (change==='source') project.Package.stage_source='Later correction';
      if (change==='focus') result.workspace_focus.time_zone='UTC';
      if (change==='workspace') result.workspace_id='20000000-0000-4000-8000-000000000002';
    };
    await assert.rejects(session.read('list_contractors',query),/Discard the briefing/);
    await assert.rejects(session.read('sitefinder_status'),/Discard the briefing/);
    assert.equal(state.reads,1);
  });
}
