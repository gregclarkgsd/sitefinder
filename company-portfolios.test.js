import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {openWorkspaceSession} from './mcp/workspace-session.js';
import {companyGroups} from './src/projectInbox.js';
import {createSiteFinderMcpServer} from './mcp/sitefinder-mcp.js';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const revision='1'.repeat(40);
const clientQuery={portfolio_role:'client',query:'Bridge',limit:1};
async function fixture(t,index=0) {
  const workspace=teams[index], name=index?'Birch':'Alder';
  const projects=Array.from({length:111},(_,i)=>({
    Id:'site'+(i+1),Name:name+' '+i,LaId:'Test',
    Client:'Client '+i,ClientId:i+100,MainContractor:'Bridge',MainContractorId:7,
    SiteClosed:false,SiteDetailsCheckedAt:'2025-11-01T12:00:00Z',
    FirstSeenAt:'2025-01-01T00:00:00Z',DiscoveredAfterBaseline:true,
    Contact:{group:'none',label:'No contact logged'},Package:null,
  }));
  for(const [i,ClientId] of [7,7,7,8,undefined,0,7].entries())
    Object.assign(projects[i],{Client:i===1?'Former title':i===6?'':i===5?' bridge ':'Bridge',ClientId});
  projects[1].Contact={group:'review',label:'Do not contact'};
  projects[2].Package={buyer:'Test buyer',buyer_source:'Team',quote_status:'Returned'};
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,revision,
    identity:async()=>({workspace_id:workspace,role:'viewer'}),
    listProjects:async()=>({workspace,projects})}});
  const client=new Client({name:'company-check',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await client.close();await server.close()});
  await server.connect(right);await client.connect(left);
  const scope={expected_workspace_id:workspace,expected_revision:revision};
  return {projects,client,scope,open:()=>openWorkspaceSession(client,workspace,revision),
    call:args=>client.callTool({name:'list_contractors',arguments:{...scope,...args}})};
}

test('directory conflicts stay within one company role and survive searches on just one name',async t=>{
  const {projects,open}=await fixture(t);
  const find=(role,id)=>companyGroups(projects).find(g=>g.role===role && g.sourceId===id);
  const group=find('Client','7');
  assert.deepEqual(group.listedNames,['Bridge','Former title']);
  assert.deepEqual(group.sharedNames,['Bridge']);
  assert.equal(group.unnamedProjects,1);
  assert.equal(group.checkIdentity,true);
  assert.equal(find('Client','8').checkIdentity,true);
  assert.deepEqual(find('Client',undefined).listedNames,['Bridge']);
  assert.equal(find('Main contractor','7').checkIdentity,false);
  const session=await open();
  const [filtered]=(await session.read('list_contractors',{portfolio_role:'client',query:'Former title'})).companies;
  assert.equal(filtered.check_identity,true);
  assert.deepEqual(filtered.shared_names,['Bridge']);
  assert.equal(filtered.unnamed_projects,1);
  assert.equal(filtered.active_projects,3);
  projects[1].Client=' BRIDGE ';
  projects[3].Client='Another firm';
  projects[4].Client=projects[5].Client='No ID firm';
  assert.equal(find('Client','7').checkIdentity,true);
  projects[6].Client='Bridge';
  assert.equal(find('Client','7').checkIdentity,false);
  assert.equal(find('Client',undefined).checkIdentity,false);
  assert.deepEqual(find('Client','7').listedNames,['Bridge']);
});

test('each contractor can reach every client, including older, held and name-only sites',async t=>{
  for (const index of [0,1]) {
    const {open}=await fixture(t,index);
    const session=await open();
    const list=args=>session.read('list_contractors',args);
    const all=await list({portfolio_role:'client',limit:100});
    assert.equal(all.total_matches,107);
    assert.equal(all.projects_without_name,1);
    assert.equal(all.next_cursor.offset,100);
    const tail=await list({portfolio_role:'client',portfolio_cursor:all.next_cursor});
    assert.equal(tail.next_cursor,null);
    assert.equal(tail.returned,7);
    assert.equal(new Set([...all.companies,...tail.companies].map(c=>c.search_projects.company_portfolio.group_digest)).size,107);
    const first=await list(clientQuery);
    assert.equal(first.total_matches,3);
    const company=first.companies[0];
    assert.deepEqual([company.company,company.source_id,company.active_projects,company.buyer_checks],['Bridge','7',3,1]);
    assert.equal(company.jobs_needing_review,1);
    assert.equal(company.jobs_with_returned_price,1);
    assert.equal(company.name_match_only,false);
    const former=await list({portfolio_role:'client',query:'Former title'});
    assert.deepEqual(former.companies,[company]);
    assert.deepEqual(company.listed_names,['Bridge','Former title']);
    const jobs=await session.read('search_projects',{...company.search_projects,limit:2});
    assert.equal(jobs.total_matches,3);
    const last=await session.read('search_projects',{...company.search_projects,offset:2,discovery_digest:jobs.discovery_digest});
    assert.deepEqual([...jobs.projects,...last.projects].map(p=>p.site_id),['1','2','3']);
    assert.doesNotMatch(JSON.stringify(jobs),index?/Alder/:/Birch/);
    const buyers=await session.read('search_projects',company.check_buyers);
    assert.deepEqual(buyers.projects.map(p=>p.site_id),['1']);
    const next=await list({...clientQuery,portfolio_cursor:first.next_cursor});
    const unconfirmed=next.companies[0];
    assert.equal(unconfirmed.name_match_only,true);
    assert.equal(unconfirmed.source_id,null);
    assert.deepEqual((await session.read('search_projects',unconfirmed.search_projects)).projects.map(p=>p.site_id),['5','6']);
    const contractor=await list({portfolio_role:'main_contractor'});
    assert.equal(contractor.companies[0].active_projects,111);
    assert.equal(contractor.contact_authorised,false);
    assert.equal(contractor.lookup_authorised,false);
  }
});

test('company browsing stops on changed roles, query, workspace, version, paging or project holds',async t=>{
  const {projects,open,call,client}=await fixture(t);
  const session=await open();
  const first=await session.read('list_contractors',clientQuery);
  const args={...clientQuery,portfolio_cursor:first.next_cursor,task_context_digest:first.task_context_digest};
  for (const patch of [{query:'Other'},{portfolio_role:'main_contractor'},{portfolio_role:undefined},
    {expected_workspace_id:teams[1]},{expected_workspace_id:undefined},{expected_revision:undefined},
    {expected_revision:'2'.repeat(40)},{company_check:{company:'Bridge'}},{task_context_digest:undefined},
    {portfolio_cursor:{...first.next_cursor,offset:2}}]) assert.ok((await call({...args,...patch})).isError);
  const link=first.companies[0].search_projects;
  for (const patch of [{company_portfolio:{...link.company_portfolio,role:'main_contractor'}},
    {expected_workspace_id:teams[1]},{task_context_digest:undefined},{expected_revision:undefined},
    {company_portfolio:{...link.company_portfolio,group_digest:'a'.repeat(64)}}])
    assert.ok((await client.callTool({name:'search_projects',arguments:{...link,...patch}})).isError);
  projects[0].Contact={group:'review',label:'Check other job'};
  assert.ok((await call(args)).isError);
  await assert.rejects(session.read('search_projects',link),/Discard/);
  const fresh=await open();
  assert.equal((await fresh.read('list_contractors',clientQuery)).companies[0].buyer_checks,0);
  delete projects[1].Package;
  const missing=(await (await open()).read('list_contractors',clientQuery)).companies[0];
  assert.equal(missing.buyer_checks,null);
  assert.equal(missing.check_buyers,null);
  assert.equal(missing.jobs_with_returned_price,null);
});

test('a caller rejects a substituted portfolio link, cursor, role or project',async t=>{
  const {client}=await fixture(t);
  for(const [tool,change] of [
    ['list_contractors',p=>{p.companies[0].search_projects.expected_workspace_id=teams[1]}],
    ['list_contractors',p=>{p.companies[0].check_buyers.contact='contacted'}],
    ['list_contractors',p=>{p.companies[0].source_id='8'}],
    ['list_contractors',p=>{p.companies[0].check_identity=false}],
    ['list_contractors',p=>{p.companies[0].shared_names=['Unknown alias']}],
    ['list_contractors',p=>{p.companies[0].unnamed_projects=-1}],
    ['list_contractors',p=>{p.next_cursor.offset++}],
    ['list_contractors',p=>{p.portfolio_role='main_contractor'}],
    ['list_contractors',p=>{p.contact_authorised=true}],
    ['search_projects',p=>{p.projects[0].client_id='8'}],
  ]) {
    const altered={async callTool(request) {
      const result=await client.callTool(request);
      if(request.name===tool && !result.isError) {
        const data=JSON.parse(result.content[0].text);
        change(data);
        result.content[0].text=JSON.stringify(data);
      }
      return result;
    }};
    const session=await openWorkspaceSession(altered,teams[0],revision);
    await assert.rejects(async()=>{
      const page=await session.read('list_contractors',clientQuery);
      await session.read('search_projects',page.companies[0].search_projects);
    },/Discard/);
  }
});
