import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { prepareDay } from './mcp/prepare-day.js';

const alder = '20000000-0000-4000-8000-000000000001';
const birch = '20000000-0000-4000-8000-000000000002';
const binding = {workspace_id:alder,provider_workspace_id:'private-account',operator_id:'private-user'};
const scope = {...binding,role:'viewer',order:['tenders','tasks','discovery']};
const at='2026-11-11T08:00:00Z';
const now='2026-11-11T09:00:00Z';
const task = {...binding,task_id:'private-task',site_id:'42',person_id:'private-buyer',
  owner_id:binding.operator_id,due:'2026-11-11',callback:null,current_calls:'checked',holds:[]};
const checked = {...binding,state:'checked',checked_at:at,valid_until:'2026-11-11T10:00:00Z',tasks:[task]};

async function fixture(t,workspace=alder,assignment){
  t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
  const requests=[];
  const projects=['42','43','44','45'].map(Id=>({
    LaId:'Fixture', Name:(workspace===alder?'Alder':'Birch')+' job '+Id, Id, SiteClosed:false,
    FirstSeenAt:at,DiscoveredAfterBaseline:true, SiteDetailsCheckedAt:at,
    Contact:Id==='45'?{group:'contacted',label:'Reply received'}:Id==='43'?{group:'review',label:'Do not contact',quoteReview:{at}}:{group:'none',label:'No contact logged'},
  }));
  if (assignment) projects[0].Contact.assignment=assignment;
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,
    identity:async()=>({workspace_id:workspace,role:'viewer'}),
    listProjects:async()=>({workspace,projects,lastImport:{capturedAt:at}})}});
  const client=new Client({name:'day',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await client.close();await server.close()});
  await server.connect(right);
  await client.connect(left);
  const agent={callTool:request=>{ requests.push(request);return client.callTool(request) }};
  return {agent,requests};
}

test('a project assigned elsewhere holds the whole buyer card even when both CRM tasks are mine',async t=>{
  const {agent}=await fixture(t,alder,{status:'other',trackingUpdatedAt:at});
  const {sections,contact_authorised}=await prepareDay(agent,scope,{...checked,
    tasks:[task,{...task,task_id:'second',site_id:'44'}]});
  assert.equal(contact_authorised,false);
  assert.equal(sections[1].cards.length,1);
  assert.deepEqual(sections[1].cards[0].holds,['check_project_assignment']);
  assert.equal(sections[2].new_work.research.length,0);
});

test('one person with separate tasks, competing evidence and a later promise stays on internal review',async t=>{
  const {agent,requests}=await fixture(t);
  const input={...checked,tasks:[
    {...task,callback:{day:'2027-01-26'},crm_award:{subject:'main_contract',outcome:'won',at},
      call_award:{subject:'main_contract',outcome:'pending',at}},
    {...task,task_id:'private-alt',site_id:'site43',owner_id:'private-colleague',holds:['reply']},
    {...task,task_id:'third',site_id:null,person_id:null,current_calls:'denied',callback:{window:'late January'}},
    {...task,task_id:'fourth',site_id:'42',person_id:null,holds:['bounce'],owner_id:null},
  ]};
  const {sections,morning,contact_authorised}=await prepareDay(agent,scope,input);
  assert.deepEqual(sections.map(s=>s.name),scope.order);
  const [tenders,{cards},discovery]=sections;
  assert.equal(contact_authorised,false);
  assert.equal(tenders.due.total,1);
  assert.deepEqual(cards.map(c=>c.tasks.map(t=>t.task_index)),[[0,1],[2],[3]]);
  assert.deepEqual(cards[0].holds,['resolve_award_evidence','wait_for_callback','reply','colleague_handling','check_sitefinder_hold']);
  assert.equal(cards[0].tasks[0].due,'2026-11-11');
  assert.equal(cards[0].tasks[0].agreed_callback.day,'2027-01-26');
  assert.equal(cards[0].tasks[0].crm_award.outcome,'won');
  assert.equal(cards[0].tasks[0].call_award.outcome,'pending');
  assert.deepEqual(cards[1].holds,['verify_person','check_current_calls','check_site_link','confirm_callback_window']);
  assert.ok(cards[2].holds.includes('bounce') && cards[2].holds.includes('check_owner'));
  assert.equal(morning.tasks.cards[2].matched,false);
  assert.deepEqual(discovery.new_work.already_assigned,[{site_id:'42',task_indices:[0,3]}]);
  assert.deepEqual(discovery.new_work.research.map(r=>r.site_id),['44']);
  assert.doesNotMatch(JSON.stringify(requests),/private-|late January|2027|pending|reply|bounce|third|fourth/);
  assert.equal(requests.filter(r=>r.name==='get_task_project_context').length,1);
});

test('no CRM, denied history and stale data are distinct from a checked empty task source',async t=>{
  const {agent,requests}=await fixture(t,birch);
  const other={workspace_id:birch,role:'viewer',order:['discovery','tasks','tenders']};
  for(const state of ['not_configured','unavailable','stale','denied','unknown']){
    const {sections,morning}=await prepareDay(agent,other,{state});
    assert.equal(sections[1].source,state);
    assert.equal(sections[1].cards,null);
    assert.equal(morning.task_coverage,'not_checked');
    assert.match(sections[0].new_work.research[0].project,/Birch/);
    assert.doesNotMatch(JSON.stringify(sections),/Alder/);
  }
  const mapped={...scope,...other};
  const empty=await prepareDay(agent,mapped,{...checked,workspace_id:birch,tasks:[]});
  assert.deepEqual(empty.sections[1].cards,[]);
  const expired=await prepareDay(agent,mapped,{...checked,workspace_id:birch,
    valid_until:now,tasks:[{...task,workspace_id:birch}]});
  assert.equal(expired.sections[1].source,'stale');
  assert.equal(expired.sections[1].cards,null);
  assert.ok(!requests.some(r=>r.name==='get_task_project_context'));
});

test('reject foreign, ambiguous, duplicate or unapproved task evidence before sending site references',async t=>{
  const {agent,requests}=await fixture(t);
  for(const partial of [
    {workspace_id:birch},{provider_workspace_id:'other'},{operator_id:'other'},
    {tasks:[task,task]}, {tasks:[{...task,workspace_id:birch}]},
    {tasks:[{...task,operator_id:'other'}]}, {tasks:[{...task,provider_workspace_id:'other'}]},
    {tasks:[{...task,phone:'private'}]},{tasks:[{...task,callback:{day:'2026-02-30'}}]},
    {tasks:[{...task,site_id:'company name'}]},{tasks:[{...task,holds:['bad']}]}]){
    await assert.rejects(prepareDay(agent,scope,{...checked,...partial}),/Discard/);
  }
  await assert.rejects(prepareDay(agent,{...scope,order:['tasks','tasks','tenders']},checked),/Discard/);
  assert.equal(requests.length,0);
  await assert.rejects(prepareDay(agent,{...scope,role:'admin'},checked),/Discard/);
  assert.deepEqual(requests.map(r=>r.name),['get_workspace_context']);
});

test('discard a changed role or expired provider snapshot while reading the briefing',async t=>{
  const {agent}=await fixture(t);
  for(const change of ['role','expiry']){
    let identities=0;
    const altered={async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='get_workspace_context' && ++identities===2) {
        if(change==='role')reply.content[0].text=JSON.stringify({workspace_id:alder,role:'admin'});
        else t.mock.timers.tick(3600000);
      }
      return reply;
    }};
    await assert.rejects(prepareDay(altered,scope,checked),/Discard/);
  }
});

test('unapproved fields never reach the transport, and a site reply needs review without inferring a recipient',async t=>{
  const {agent,requests}=await fixture(t);
  for(const options of [{priorities:[{location:'London',phone:'private'}]},
    {expected_workspace_id:birch},{shortlist_cursor:{}},{taskSource:checked}]){
    await assert.rejects(prepareDay(agent,scope,checked,options),/Discard/);
  }
  assert.equal(requests.length,0);
  const output=await prepareDay(agent,scope,{...checked,tasks:[{...task,site_id:'45'}]},{limit:1});
  assert.deepEqual(output.sections[1].cards[0].holds,['review_project_reply']);
  assert.equal((await output.nextResearchPage()).research.length,1);
  t.mock.timers.tick(3600000);
  const count=requests.length;
  await assert.rejects(output.nextDailyPage(),/Discard/);
  assert.equal(requests.length,count);
});

test('task evidence expiring mid-batch stops further site references and discards the day',async t=>{
  const {agent,requests}=await fixture(t);
  const slow={async callTool(request){
    const reply=await agent.callTool(request);
    if(request.name==='get_task_project_context')t.mock.timers.tick(3600000);
    return reply;
  }};
  const tasks=Array.from({length:26},(_,i)=>({...task,task_id:'task'+i,site_id:String(100+i)}));
  await assert.rejects(prepareDay(slow,scope,{...checked,tasks}),/Discard/);
  assert.deepEqual(requests.map(r=>r.name),['get_workspace_context','get_task_project_context']);
  assert.equal(requests[1].arguments.site_ids.length,25);
});

test('grouped cards keep distinct awards and ordinary and ranked discovery have separate continuations',async t=>{
  const {agent}=await fixture(t);
  const data={...checked,tasks:[{...task,site_id:'43',crm_award:{subject:'main_contract',outcome:'won',at},
    call_award:{subject:'our_package',outcome:'pending',at}}]};
  const prefs={limit:1,priorities:[{location:'Fixture'}]};
  const day=await prepareDay(agent,scope,data,prefs);
  prefs.priorities[0].location='changed';
  const cursor=day.sections[2].ranked.next_cursor;
  const second=await day.nextRankedPage(cursor);
  assert.equal(second.next_cursor,null);
  assert.notEqual(second.research[0].site_id,day.sections[2].ranked.research[0].site_id);
  assert.deepEqual(day.sections[1].cards[0].holds,['check_sitefinder_hold']);
  assert.equal(day.morning.review.daily_review.examples[0].task_indices[0],0);
  const next=await day.nextResearchPage(1);
  assert.equal(next.next_offset,null);
  assert.notEqual(next.research[0].site_id,day.sections[2].new_work.research[0].site_id);
  assert.equal(await day.nextResearchPage(),null);
  assert.equal(await day.nextDailyPage(),null);
  await assert.rejects(day.nextRankedPage(cursor),/Discard/);
});

test('award evidence after task capture is rejected even within a millisecond', async t=>{
  const {agent,requests}=await fixture(t);
  const input={...checked,checked_at:'2026-11-11T08:00:00.123100Z',
    tasks:[{...task,call_award:{subject:'our_package',outcome:'won',at:'2026-11-11T09:00:00.123900+01:00'}}]};
  await assert.rejects(prepareDay(agent,scope,input),/Discard/);
  assert.equal(requests.length,0);
});

const phone={...binding,kind:'phone_call',task_id:task.task_id,person_id:task.person_id,
  record_id:'private-record',event_id:'private-event',outcome:'callback_agreed',at};
const archive={...binding,kind:'imported_activity',task_id:task.task_id,person_id:task.person_id,
  record_id:'private-record',outcome:'no_answer',at:'2025-08-01T12:15:00Z'};

test('transcript retry preserves one native call and one existing promise alongside the archive',async t=>{
  const {agent,requests}=await fixture(t);
  const callback={window:'late January'};
  const result=await prepareDay(agent,scope,{...checked,tasks:[{...task,callback}],
    call_records:[archive,phone,{...phone,at:'2026-11-11T09:00:00+01:00'}]});
  const [card]=result.sections[1].cards;
  assert.equal(card.tasks.length,1);
  assert.deepEqual(card.tasks[0].call_history,{
    calls:[{at,outcome:'callback_agreed'}],
    imported:[{at:archive.at,outcome:'no_answer'}],
  });
  assert.deepEqual(card.tasks[0].agreed_callback,callback);
  assert.deepEqual(card.holds,['confirm_callback_window']);
  assert.doesNotMatch(JSON.stringify([card,requests]),/private-/);
  assert.doesNotMatch(JSON.stringify(requests),/callback_agreed|no_answer|late January/);
});

test('imported history cannot clear denied calls or imply an award, holds reach the same person',async t=>{
  const {agent}=await fixture(t);
  const result=await prepareDay(agent,scope,{...checked,tasks:[{...task,current_calls:'denied'},
    {...task,task_id:'next',site_id:'44'}],call_records:[{...archive,outcome:'opt_out'},
      {...phone,task_id:'next',outcome:'price_acknowledged'}]});
  const [card]=result.sections[1].cards;
  assert.deepEqual(card.holds,['opt_out','check_current_calls','check_quote_outcome']);
  assert.equal(card.tasks[0].current_calls,'denied');
  assert.equal(card.tasks[0].call_history.calls,null);
  assert.equal(card.tasks[1].call_award,undefined);
  assert.equal(result.contact_authorised,false);
});

test('ambiguous call links and conflicting retries fail before task references leave the caller',async t=>{
  const {agent,requests}=await fixture(t);
  for(const patch of [{workspace_id:birch},{operator_id:'other'},{provider_workspace_id:'other'},
    {person_id:'other'},{task_id:'other'},{at:now},{outcome:'spoke'},{record_id:'different'},
    {event_id:'different'},{transcript:'private'}]){
    await assert.rejects(prepareDay(agent,scope,{...checked,call_records:[phone,{...phone,...patch}]}),/Discard/);
  }
  await assert.rejects(prepareDay(agent,scope,{...checked,tasks:[{...task,current_calls:'denied'}],
    call_records:[phone]}),/Discard/);
  assert.equal(requests.length,0);
});

test('an earlier task deadline cannot account for a later callback promise',async t=>{
  const {agent}=await fixture(t);
  const callback={day:'2026-11-10'};
  const day=await prepareDay(agent,scope,{...checked,tasks:[{...task,callback}],call_records:[phone]});
  const [card]=day.sections[1].cards;
  assert.deepEqual(card.holds,['check_callback']);
  assert.deepEqual(card.tasks[0].agreed_callback,callback);
  assert.equal(card.tasks[0].call_history.calls[0].at,at);
});
