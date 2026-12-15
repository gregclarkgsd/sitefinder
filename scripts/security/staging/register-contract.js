// Consume only disposable, RLS-filtered views from transfer-test.sql.
// No network. Exercise the real workspace projections and MCP tool schemas.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createSiteFinderMcpServer} from '../../../mcp/sitefinder-mcp.js';
import {openWorkspaceSession} from '../../../mcp/workspace-session.js';
import {workspaceProjects,workspaceDetail} from '../../../workspace-access.js';
import {attachProjectHistory} from '../../../workspace-history.js';
import {changeReview,compareStamp,matchesContact} from '../../../src/projectInbox.js';
import {changedSample} from './changed-sample.mjs';

const replay = process.argv.includes('--feed');
const split = process.argv.includes('--split');
globalThis.fetch = () => { throw Error('Offline register only'); };
const views = [];
for await (const line of createInterface({input:process.stdin})) {
  if (line.startsWith('REGISTER_FIXTURE:')) views.push(JSON.parse(line.slice('REGISTER_FIXTURE:'.length)));
}
assert.equal(views.length,replay || split ? 2 : 6);
const baseline=views.slice(0,2);
const ids = baseline.map(v => v.ccs_projects.find(p=>!p.project_id.startsWith('site'))?.project_id);
assert.notEqual(...ids);
assert.deepEqual(baseline.map(v=>v.identity.workspace_name).sort(),['Alpha','Beta']);
assert.equal(new Set(views.map(v=>v.reader)).size,views.length===2 ? 2 : 4);
for (const [position,{identity,reader,...view}] of views.entries()) {
  const index=position%2;
  const assignment=position<2 ? 'verify' : position<4 ? 'mine' : 'other';
  assert.equal(identity.workspace_id,baseline[index].identity.workspace_id);
  assert.equal(reader===baseline[index].reader,assignment!=='other');
  const id = identity.workspace_id;
  const alpha=identity.workspace_name==='Alpha';
  assert.equal(id,'20000000-0000-4000-8000-00000000000'+(alpha?1:2));
  assert.equal(identity.role,assignment==='other'?'viewer':alpha?'admin':'member');
  const empty=split && !alpha;
  if (!empty) assert.match(ids[index],/^[1-9]\d*$/);
  const fresh = id.endsWith('1') ? '8001' : '8002';
  const allowed = empty ? [] : replay ? [ids[index],'site7000','site'+fresh] : [ids[index]];
  assert.deepEqual(view.ccs_projects.map(p=>p.project_id).sort(),allowed);
  for (const [table,rows] of Object.entries(view)) {
    const absent=table==='outreach_leads' || (empty && table!=='outreach_suppressions');
    assert.equal(rows.length,table==='ccs_projects' ? allowed.length : absent ? 0 : 1);
    for (const row of rows) {
      assert.equal(row.tenant_id,id);
      if (row.project_id && table!=='ccs_projects') assert.equal(row.project_id,ids[index]);
    }
  }
  // Stand in only for PostgREST transport, not tenant isolation.
  const scope={id,userId:reader,db:{from(table) {
    let data = view[table];
    return {
      select(fields){
        if (['lead_tracking','project_tasks'].includes(table)) {
          const columns=fields.split(',').sort();
          for (const row of data) assert.deepEqual(Object.keys(row).sort(),columns);
        }
        return this;
      },order(){return this},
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
  if (ids[1-index]) assert.equal(await getProject(ids[1-index]),null);
  if (replay) assert.equal(await getProject(fresh==='8001'?'8002':'8001'),null);
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:id,
    identity:async()=>identity,listProjects:async()=>({workspace:id,projects}),getProject}});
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
    const session=await openWorkspaceSession(agent,id);
    assert.deepEqual(session.identity,{...identity,supports_partial_discovery:true});
    const own=ids[index], foreign=ids[1-index];
    const {cards}=await session.taskCards([own,foreign,null,own]);
    assert.deepEqual(cards.map(card=>card.matched),[!empty,false,false,!empty]);
    assert.deepEqual(cards[0],cards[3]);
    assert.doesNotMatch(JSON.stringify(cards),/example[.]invalid|canary|@example[.]test/);
    for(const card of cards.filter(c=>!c.matched))
      assert.ok(Object.keys(card).every(key=>['site_id','reason','matched'].includes(key)));
    const contacted=await call('search_projects',{contact:'contacted'});
    if (empty) {
      assert.equal(contacted.total_matches,0);
      assert.equal((await session.read('search_projects',{})).total_matches,0);
      continue;
    }
    const [row]=contacted.projects;
    const [tracking]=view.lead_tracking;
    assert.equal(tracking.assigned_to,baseline[index].reader);
    assert.equal(tracking.assigned_email!==null,assignment==='verify');
    const expectedStamp=assignment==='verify'?null:tracking.updated_at;
    const listedAssignment=projects.find(p=>p.Id===own).Contact.assignment;
    assert.equal(listedAssignment.status,assignment);
    assert.equal(listedAssignment.trackingUpdatedAt ?? null,expectedStamp);
    const selected=await session.read('search_projects',{tracking_assignee:assignment});
    assert.deepEqual(selected.projects.map(p=>p.site_id),[own]);
    const brief=await session.read('get_bd_brief');
    const summary=brief.project_task_checks.examples.find(p=>p.site_id===own);
    assert.equal(projects.find(p=>p.Id===own).Contact.projectTasks,'open');
    assert.equal(row.project_task_check,'open');
    assert.equal(cards[0].project.project_task_check,'open');
    const day=view.project_tasks[0].due_date;
    assert.match(day,/^\d{4}-\d\d-\d\d$/);
    assert.equal(projects.find(p=>p.Id===own).Contact.projectTaskDay,day);
    assert.equal(row.project_task_day,day);
    assert.equal(cards[0].project.project_task_day,day);
    const openTasks=await call('search_projects',{contact:'project_tasks'});
    assert.deepEqual(openTasks.projects.map(p=>[p.site_id,p.project_task_day]),[[own,day]]);
    assert.ok(cards[0].checks.checks.some(check=>check.startsWith('Open project task.')));
    assert.doesNotMatch(JSON.stringify([projects,row,cards]),/Confirm package buyer|assigned_email|completed_at/);
    assert.equal(cards[0].project.contact,row.project_contact_history);
    assert.equal(cards[0].project.needs_review,true);
    assert.equal(cards[0].manual_reference,'CCS '+own);
    if(alpha)assert.match(cards[0].checks.checks[0],/contact block/);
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
    for(const project of [row,detail,summary,cards[0].project,selected.projects[0]]){
      assert.equal(project.tracking_assignee,assignment);
      assert.equal(project.tracking_updated_at,expectedStamp);
      assert.equal(Boolean(project.assignment_hold),assignment!=='mine');
    }
    const exposed=JSON.stringify([projects,cards,detail,selected,brief]);
    for(const {reader} of views) assert.ok(!exposed.includes(reader));
    assert.doesNotMatch(exposed,/assigned_email|assigned_to|@example\.invalid|Confirm package buyer/);
    assert.equal(detail.site_id,row.site_id);
    assert.equal(detail.project_task_check,'open');
    assert.equal(detail.project_task_day,day);
    assert.equal(detail.site_details_available,false);
    assert.equal(detail.project_contact_history,row.project_contact_history);
    assert.equal(detail.needs_review,true);
    assert.equal(detail.contact_logged,true);
    assert.deepEqual(detail.last_contact,row.last_contact);
    assert.equal(detail.next_action,null);
    assert.equal(detail.ccs_record.Contact,undefined);
    if(replay){
      const listed=projects.find(p=>p.Id==='site7000');
      const review=changeReview(listed);
      const type=alpha?'Education':'Health & care', date=alpha?'2024-02-29':'2024-03-05';
      assert.equal(listed.ProjectType,type);
      assert.equal(listed.PublicationDate,date);
      assert.deepEqual(review?.kinds,alpha?['project_type','publication']:['name','project_type','publication']);
      if(alpha) assert.ok(compareStamp(listed.LastContractorChangeAt,listed.LastChangedAt)<0);
      else assert.equal(listed.LastContractorChangeAt,undefined);
      assert.equal(review.contact_authorised,false);
      assert.deepEqual(changeReview(await getProject('7000')),review);
      const updated=await session.read('get_project',{site_id:'7000'});
      const typed=await session.read('search_projects',{project_type:type});
      assert.deepEqual(typed.projects.map(p=>p.site_id),['7000']);
      assert.equal((await session.read('search_projects',{project_type:alpha?'Health & care':'Education'})).total_matches,0);
      assert.deepEqual(updated.latest_source_change,review);
      const brief=await session.read('get_bd_brief');
      const checks=brief.catch_up.change_checks;
      for(const entry of [updated,typed.projects[0],checks.examples.find(p=>p.site_id==='7000')]){
        assert.equal(entry.publication_date,date);
        assert.equal(entry.project_type,type);
        assert.equal(entry.first_seen_at,listed.FirstSeenAt);
        assert.equal(entry.last_contractor_change_at,listed.LastContractorChangeAt);
      }
      assert.equal(checks.identified,1);
      assert.deepEqual(checks.examples.filter(p=>p.latest_source_change).map(p=>p.site_id),['7000']);
      assert.deepEqual(checks.examples.find(p=>p.site_id==='7000').latest_source_change,review);
      const changed=await session.read('search_projects',brief.catch_up.changes.search_projects);
      assert.deepEqual(changed.projects.find(p=>p.site_id==='7000').latest_source_change,review);
      assert.ok(!changed.projects.some(p=>p.site_id===fresh));
      const added=await call('get_project',{site_id:fresh});
      assert.equal(added.project_contact_history,'No contact logged');
      assert.equal(added.contact_logged,false);
      assert.equal(added.needs_review,false);
      assert.equal(added.last_contact,null);
    }
  } finally { await agent.close(); await server.close(); }
}
if(views.length===6) console.log('PASS: two masked assignments, both assignees and both viewers across register, search, detail, brief and task cards');
if(replay) console.log('PASS: both imported changes agree across isolated register, detail, agent brief and search');
if(replay && process.env.SF_REGISTER_SAMPLE==='1') {
  const sample=changedSample(views.map(view=>{
    const {tenant_id,project_id,source_data,first_seen_at,last_changed_at,discovered_after_baseline,
      last_change_evidence,last_contractor_change_at}=view.ccs_projects.find(row=>row.project_id==='site7000');
    return {tenant_id,project_id,source_data,first_seen_at,last_changed_at,discovered_after_baseline,
      last_change_evidence,last_contractor_change_at};
  }));
  console.log('CHANGED_SAMPLE:'+JSON.stringify(sample));
}
console.log(split ? 'PASS: split opt-out retained; empty contractor has no matching agent cards' :
  replay ? 'PASS: restored register and MCP retained prior calls; only one new job per contractor' :
  'Restored register and MCP: two isolated projects, prior calls retained, zero new prospects');
