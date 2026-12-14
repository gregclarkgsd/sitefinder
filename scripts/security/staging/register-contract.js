// Consume only the two disposable, RLS-filtered views from transfer-test.sql.
// No network. Exercise the real workspace projections and MCP tool schemas.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createSiteFinderMcpServer} from '../../../mcp/sitefinder-mcp.js';
import {workspaceProjects,workspaceDetail} from '../../../workspace-access.js';
import {attachProjectHistory} from '../../../workspace-history.js';
import {matchesContact} from '../../../src/projectInbox.js';

const replay = process.argv.includes('--feed');
globalThis.fetch = () => { throw Error('Offline register only'); };
const views = [];
for await (const line of createInterface({input:process.stdin})) {
  if (line.startsWith('REGISTER_FIXTURE:')) views.push(JSON.parse(line.slice('REGISTER_FIXTURE:'.length)));
}
assert.equal(views.length,2);
const ids = views.map(v => v.ccs_projects.find(p=>!p.project_id.startsWith('site')).project_id);
assert.notEqual(...ids);
assert.notEqual(...views.map(v => v.ccs_projects[0].tenant_id));
for (const [index,view] of views.entries()) {
  const id = view.ccs_projects[0].tenant_id;
  const fresh = id.endsWith('1') ? '8001' : '8002';
  const allowed = replay ? [ids[index],'site7000','site'+fresh] : [ids[index]];
  assert.deepEqual(view.ccs_projects.map(p=>p.project_id).sort(),allowed);
  for (const [table,rows] of Object.entries(view)) {
    assert.equal(rows.length,table==='ccs_projects' ? allowed.length : table==='outreach_leads' ? 0 : 1);
    for (const row of rows) {
      assert.equal(row.tenant_id,id);
      if (row.project_id && table!=='ccs_projects') assert.equal(row.project_id,ids[index]);
    }
  }
  // Stand in only for PostgREST transport, not tenant isolation.
  const scope={id,db:{from(table) {
    let data = view[table];
    return {
      select(){return this},order(){return this},
      eq(key,value){data=data.filter(row=>row[key]===value);return this},
      in(key,values){data=data.filter(row=>values.includes(row[key]));return this},
      limit(n){return {data:data.slice(0,n),count:data.length}},
      range(from,to){return {data:data.slice(from,to+1),count:data.length}},
    };
  }}};
  const projects=await workspaceProjects(scope,true);
  await attachProjectHistory(scope,projects);
  assert.equal(projects.length,allowed.length);
  assert.deepEqual(projects.filter(p=>matchesContact(p,'new_uncontacted')).map(p=>p.Id),
    replay ? ['site'+fresh] : []);
  const getProject=async number=>{
    const detail=await workspaceDetail(scope,number,true);
    if (detail) await attachProjectHistory(scope,[detail]);
    return detail;
  };
  assert.equal(await getProject(ids[1-index]),null);
  if (replay) assert.equal(await getProject(fresh==='8001'?'8002':'8001'),null);
  const server=createSiteFinderMcpServer({client:{workspace:true,listProjects:async()=>({projects}),getProject}});
  const agent=new Client({name:'recovery',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await agent.connect(left);
    async function call(name,args) {
      const result=await agent.callTool({name,arguments:args});
      assert.ok(!result.isError);
      assert.doesNotMatch(result.content[0].text,/example[.]invalid|canary|@example[.]test/);
      return JSON.parse(result.content[0].text);
    }
    const {projects:[row]}=await call('search_projects',{contact:'contacted'});
    assert.equal(row.site_id,ids[index]);
    assert.equal(row.last_contact.label,'Call logged');
    assert.equal(row.needs_review,true);
    assert.equal(row.next_action,null);
    assert.equal(row.project_contact_history,id.endsWith('1')?'Do not contact':'Call logged · Review');
    assert.equal(Boolean(row.quote_review),id.endsWith('2'));
    const discoveries=await call('search_projects',{contact:'new_uncontacted'});
    assert.equal(discoveries.total_matches,replay ? 1 : 0);
    assert.deepEqual(discoveries.projects.map(p=>p.site_id),replay ? [fresh] : []);
    const quotes=await call('search_projects',{quote_review:'all'});
    assert.deepEqual(quotes.projects.map(p=>p.site_id),id.endsWith('2')?[row.site_id]:[]);
    assert.ok(quotes.projects.every(p=>p.needs_review && p.next_action===null));
    const detail=await call('get_project',{site_id:row.site_id});
    assert.equal(detail.site_id,row.site_id);
    assert.equal(detail.site_details_available,false);
    assert.equal(detail.project_contact_history,row.project_contact_history);
    assert.equal(detail.needs_review,true);
    assert.equal(detail.contact_logged,true);
    assert.deepEqual(detail.last_contact,row.last_contact);
    assert.equal(detail.next_action,null);
    assert.equal(detail.ccs_record.Contact,undefined);
    if(replay){
      const added=await call('get_project',{site_id:fresh});
      assert.equal(added.project_contact_history,'No contact logged');
      assert.equal(added.contact_logged,false);
      assert.equal(added.needs_review,false);
      assert.equal(added.last_contact,null);
    }
  } finally { await agent.close(); await server.close(); }
}
console.log(replay ? 'PASS: restored register and MCP retained prior calls; only one new job per contractor' :
  'Restored register and MCP: two isolated projects, prior calls retained, zero new prospects');
