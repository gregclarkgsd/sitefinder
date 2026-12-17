import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { prepareDay, preparePrivateDay } from './mcp/prepare-day.js';
import { openWorkspaceSession } from './mcp/workspace-session.js';

const alder = '20000000-0000-4000-8000-000000000001';
const birch = '20000000-0000-4000-8000-000000000002';
const binding = {workspace_id:alder,provider_workspace_id:'private-account',operator_id:'private-user'};
const scope = {...binding,role:'viewer',order:['tenders','tasks','discovery']};
const at='2026-11-11T08:00:00Z';
const now='2026-11-11T09:00:00Z';
const task = {...binding,task_id:'private-task',site_id:'42',person_id:'private-buyer',
  owner_id:binding.operator_id,due:'2026-11-11',callback:null,current_calls:'checked',holds:[]};
const checked = {...binding,state:'checked',checked_at:at,valid_until:'2026-11-11T10:00:00Z',tasks:[task]};

async function fixture(t,workspace=alder,assignment,morning){
  t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
  const requests=[];
  const projects=['42','43','44','45'].map(Id=>({
    LaId:'Fixture', Name:(workspace===alder?'Alder':'Birch')+' job '+Id, Id, SiteClosed:false,
    FirstSeenAt:at,DiscoveredAfterBaseline:true, SiteDetailsCheckedAt:at,
    Contact:Id==='45'?{group:'contacted',label:'Reply received'}:Id==='43'?{group:'review',label:'Do not contact',quoteReview:{at}}:{group:'none',label:'No contact logged'},
  }));
  if (assignment) projects[0].Contact.assignment=assignment;
  const plan={identity:morning,profile:morning};
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,
    identity:async()=>({workspace_id:workspace,role:'viewer',workspace_morning:plan.identity,workspace_focus:plan.focus}),
    listProjects:async()=>({workspace,projects,lastImport:{capturedAt:at},
      shortlistProfile:plan.profile && {workspace_id:workspace,views:[],morning:plan.profile,focus:plan.focus}})}});
  const client=new Client({name:'day',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await client.close();await server.close()});
  await server.connect(right);
  await client.connect(left);
  const agent={callTool:request=>{ requests.push(request);return client.callTool(request) }};
  return {agent,requests,plan,projects};
}

test('a project bounce pauses the task without asserting a buyer opt-out',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].Contact={group:'review',label:'Check bounce',bounceReview:true};
  const day=await prepareDay(agent,scope,checked);
  const card=day.sections[1].cards[0];
  assert.ok(card.holds.includes('review_project_bounce'));
  assert.ok(card.holds.includes('check_sitefinder_hold'));
  assert.ok(!card.holds.includes('opt_out') && !card.holds.includes('bounce'));
  assert.equal(day.sections[2].bounce_check.total,1);
  assert.equal(day.contact_authorised,false);
});

test('a project assigned elsewhere holds the whole buyer card even when both CRM tasks are mine',async t=>{
  const {agent}=await fixture(t,alder,{status:'other',trackingUpdatedAt:at});
  const {sections,contact_authorised}=await prepareDay(agent,scope,{...checked,
    tasks:[task,{...task,task_id:'second',site_id:'44'}]});
  assert.equal(contact_authorised,false);
  assert.equal(sections[1].cards.length,1);
  assert.deepEqual(sections[1].cards[0].holds,['check_project_assignment','check_conversation_owner']);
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
  assert.deepEqual(cards[0].holds,['resolve_award_evidence','wait_for_callback','check_conversation_owner','reply','colleague_handling','check_sitefinder_hold','coordinate_buyer_callback']);
  assert.equal(cards[0].tasks[0].due,'2026-11-11');
  assert.equal(cards[0].tasks[0].agreed_callback.day,'2027-01-26');
  assert.equal(cards[0].tasks[0].crm_award.outcome,'won');
  assert.equal(cards[0].tasks[0].call_award.outcome,'pending');
  assert.deepEqual(cards[1].holds,['verify_person','check_current_calls','check_site_link','confirm_callback_window','check_conversation_owner']);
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
    const {sections,morning,source_coverage}=await prepareDay(agent,other,{state});
    assert.deepEqual(source_coverage.tasks,{practice:'unknown',record_access:state});
    assert.equal(morning.review.source_coverage.tasks.record_access,'not_checked');
    assert.equal(sections[1].source,state);
    assert.equal(sections[1].cards,null);
    assert.equal(sections[1].date_review,null);
    assert.equal(morning.task_coverage,'not_checked');
    assert.match(sections[0].new_work.research[0].project,/Birch/);
    assert.doesNotMatch(JSON.stringify(sections),/Alder/);
  }
  const mapped={...scope,...other};
  const empty=await prepareDay(agent,mapped,{...checked,workspace_id:birch,tasks:[]});
  assert.deepEqual(empty.sections[1].cards,[]);
  assert.deepEqual(empty.sections[1].date_review,[]);
  assert.equal(empty.source_coverage.tasks.record_access,'checked');
  assert.equal(empty.source_coverage.crm.record_access,'not_checked');
  assert.equal(empty.morning.review.source_coverage.tasks.record_access,'not_checked');
  const expired=await prepareDay(agent,mapped,{...checked,workspace_id:birch,
    valid_until:now,tasks:[{...task,workspace_id:birch}]});
  assert.equal(expired.sections[1].source,'stale');
  assert.equal(expired.source_coverage.tasks.record_access,'stale');
  assert.equal(expired.sections[1].cards,null);
  assert.ok(!requests.some(r=>r.name==='get_task_project_context'));
});

test('a public briefing cannot claim a private source check or change a team system',async t=>{
  const {agent}=await fixture(t);
  for (const patch of [{tasks:{practice:'unknown',record_access:'checked'}},
    {crm:{practice:'external',record_access:'not_checked'}},{contact_authorised:true}, {token:'fictional'}]) {
    const session=await openWorkspaceSession({async callTool(request){
      const result=await agent.callTool(request);
      if (request.name==='get_bd_brief') {
        const body=JSON.parse(result.content[0].text);
        Object.assign(body.source_coverage,patch);
        result.content[0].text=JSON.stringify(body);
      }
      return result;
    }},alder);
    await assert.rejects(session.read('get_bd_brief'),/Discard the briefing/);
    await assert.rejects(session.read('sitefinder_status'),/Discard the briefing/);
  }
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
  assert.deepEqual(output.sections[1].cards[0].holds,['review_project_reply','check_conversation_owner']);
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
  assert.deepEqual(day.sections[1].cards[0].holds,['check_sitefinder_hold','check_conversation_owner']);
  assert.equal(day.morning.review.daily_review.examples[0].task_indices[0],0);
  const next=await day.nextResearchPage(1);
  assert.equal(next.next_offset,null);
  assert.notEqual(next.research[0].site_id,day.sections[2].new_work.research[0].site_id);
  assert.equal(await day.nextResearchPage(),null);
  assert.equal(await day.nextDailyPage(),null);
  await assert.rejects(day.nextRankedPage(cursor),/Discard/);
});

function changeShortlist(agent,change) {
  return {async callTool(request) {
    const reply=await agent.callTool(request);
    if (request.name==='get_bd_brief') {
      const data=JSON.parse(reply.content[0].text);
      change(data.new_business_shortlist);
      reply.content[0].text=JSON.stringify(data);
    }
    return reply;
  }};
}

const scored=[{location:'fixture',points:1},{project_type:'Education',points:9}];

test('date-only discoveries and blank locations can still match explicit project types',async t=>{
  const {agent,projects}=await fixture(t);
  Object.assign(projects[0],{FirstSeenAt:'2026-11-10',LaId:'',ProjectType:'Education'});
  const day=await prepareDay(agent,scope,{state:'not_configured'},{priorities:scored});
  const [first,second]=day.sections[2].ranked.research;
  assert.deepEqual(first.contributions,[{rule:2,points:9,matched_on:{project_type:'Education'}}]);
  assert.equal(first.score,9);
  assert.equal(second.score,1);
});

test('scored pages rank before task separation and keep a private copy of the priorities and cursor',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].ProjectType='Education';
  projects[2].FirstSeenAt='2026-11-11T08:01:00Z';
  const priorities=structuredClone(scored);
  const day=await prepareDay(agent,scope,checked,{limit:1,priorities});
  const first=day.sections[2].ranked;
  assert.equal(first.scoring,'points');
  assert.deepEqual(first.research,[]);
  assert.deepEqual(first.already_assigned,[{site_id:'42',task_indices:[0]}]);
  priorities[0].points=500;
  const next=await day.nextRankedPage(first.next_cursor);
  assert.equal(next.scoring,'points');
  assert.equal(next.next_cursor,null);
  assert.equal(next.research[0].site_id,'44');
  assert.equal(next.research[0].score,1);
  assert.deepEqual(next.research[0].ranking_facts,{location:'Fixture',project_type:null});
  assert.deepEqual(next.research[0].contributions,[{rule:1,points:1,matched_on:{location:'Fixture'}}]);
  await assert.rejects(day.nextRankedPage(first.next_cursor),/Discard/);
  await assert.rejects(day.nextResearchPage(),/Discard/);
});

test('validate every scored row even when the first page belongs entirely to existing tasks',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].ProjectType='Education';
  for (const change of [
    page=>{delete page.scoring},
    page=>{page.scoring=true},
    page=>{page.scoring='ordered'},
    (page,row)=>{delete row.score},
    (page,row)=>{delete row.contributions},
    (page,row)=>{delete row.ranking_facts},
    (page,row)=>{row.additional_action={label:'Team action',at}},
    (page,row)=>{row.sitefinder_review={label:'Review follow-up',at}},
    (page,row)=>{row.assignment_hold='Check another account'},
    (page,row)=>{row.contact='Check other job'},
    (page,row)=>{row.ranking_facts.extra='discard'},
    (page,row)=>{row.ranking_facts.location=123},
    (page,row)=>{row.location='East'},
    (page,row)=>{row.project_type='education'},
    (page,row)=>{row.rule=2},
    (page,row)=>{row.matched_on={project_type:'Education'}},
    (page,row)=>{row.contributions.reverse()},
    (page,row)=>{row.contributions[0].points++; row.score++},
    (page,row)=>{row.contributions.push(row.contributions[0]); row.score++},
    (page,row)=>{row.contributions.pop(); row.score=1},
    (page,row)=>{row.contributions[1].matched_on.project_type='education'},
    (page,row)=>{row.score++},
    (page,row)=>{row.first_seen_at='invalid'},
  ]) {
    const corrupt=changeShortlist(agent,page=>change(page,page.examples[0]));
    await assert.rejects(prepareDay(corrupt,scope,checked,{limit:1,priorities:scored}),/Discard/);
  }
});

test('the first research page requires explicit history and no competing action',async t=>{
  const {agent}=await fixture(t);
  for(const patch of [{contact:undefined},{contact:'Check history'},{needs_review:undefined},
    {queued:true},{last_contact:{at}},{sitefinder_review:{at}},{additional_action:{at}}]){
    const corrupt={async callTool(request){
      const response=await agent.callTool(request);
      if(request.name==='get_bd_brief'){
        const brief=JSON.parse(response.content[0].text);
        Object.assign(brief.new_without_contact.examples[0],patch);
        response.content[0].text=JSON.stringify(brief);
      }
      return response;
    }};
    await assert.rejects(prepareDay(corrupt,scope,checked,{limit:1}),/Discard/);
  }
});

test('reject mixed, duplicate and invalid weights before any read, and unrequested scoring from the server',async t=>{
  const {agent,requests}=await fixture(t);
  for (const priorities of [
    [scored[0],{trade:'Roofing'}], [{points:1}], [scored[0],{location:'Fixture',points:3}],
    ...[0,-1,0.5,1001,'2'].map(points=>[{location:'Fixture',points}]),
  ]) await assert.rejects(prepareDay(agent,scope,checked,{priorities}),/Discard/);
  assert.equal(requests.length,0);
  for (const change of [p=>{p.scoring='points'},p=>{p.examples[0].score=1}]) {
    await assert.rejects(prepareDay(changeShortlist(agent,change),scope,checked,
      {priorities:[{location:'Fixture'}]}),/Discard/);
  }
  const none=await prepareDay(agent,scope,checked,{priorities:[{location:'East',points:1000}]});
  assert.equal(none.sections[2].ranked.scoring,'points');
  assert.equal(none.sections[2].ranked.register_total,0);
  const missing=await prepareDay(agent,scope,checked,{priorities:[{trade:'Roofing',points:1}]});
  assert.equal(missing.sections[2].ranked,null);
});

test('a scored continuation cannot switch rules, even when only a nonmatching weight changed',async t=>{
  const {agent,requests}=await fixture(t);
  const session=await openWorkspaceSession(agent,alder);
  const priorities=structuredClone(scored);
  const {review}=await session.morningReview(['42'],{priorities,limit:1});
  priorities[1].points++;
  const count=requests.length;
  await assert.rejects(session.morningReview(['42'],{priorities,limit:1,
    shortlist_cursor:review.new_business_shortlist.next_cursor}),/Discard/);
  assert.equal(requests.length,count);
});

test('score and microsecond tie order hold within and across pages, including assigned sites',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].FirstSeenAt='2026-11-11T08:00:00.000011Z';
  projects[2].FirstSeenAt='2026-11-11T08:00:00.000010Z';
  const reversed=changeShortlist(agent,page=>page.examples.reverse());
  await assert.rejects(prepareDay(reversed,scope,checked,{limit:2,priorities:scored}),/Discard/);
  for (const change of [
    page=>{delete page.scoring},
    (page,row)=>{row.site_id='42'},
    (page,row)=>{row.first_seen_at='2026-11-11T08:00:00.000012Z'},
    (page,row)=>{
      row.project_type=row.ranking_facts.project_type='Education';
      row.contributions.push({rule:2,points:9,matched_on:{project_type:'Education'}});
      row.score=10;
    },
  ]) {
    const corrupt=changeShortlist(agent,page=>{if(page.offset)change(page,page.examples[0])});
    const day=await prepareDay(corrupt,scope,checked,{limit:1,priorities:scored});
    await assert.rejects(day.nextRankedPage(day.sections[2].ranked.next_cursor),/Discard/);
    await assert.rejects(day.nextDailyPage(),/Discard/);
  }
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
  assert.deepEqual(card.holds,['confirm_callback_window','check_conversation_owner']);
  assert.doesNotMatch(JSON.stringify([card,requests]),/private-/);
  assert.doesNotMatch(JSON.stringify(requests),/callback_agreed|no_answer|late January/);
});

test('imported history cannot clear denied calls or imply an award, holds reach the same person',async t=>{
  const {agent}=await fixture(t);
  const result=await prepareDay(agent,scope,{...checked,tasks:[{...task,current_calls:'denied'},
    {...task,task_id:'next',site_id:'44'}],call_records:[{...archive,outcome:'opt_out'},
      {...phone,task_id:'next',outcome:'price_acknowledged'}]});
  const [card]=result.sections[1].cards;
  assert.deepEqual(card.holds,['opt_out','check_current_calls','check_conversation_owner','check_quote_outcome']);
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
  assert.deepEqual(card.holds,['check_callback','check_conversation_owner']);
  assert.deepEqual(card.tasks[0].agreed_callback,callback);
  assert.equal(card.tasks[0].call_history.calls[0].at,at);
});

const external={order:['tasks','discovery','tenders'],task_source:'external'};
const local={order:['discovery','tenders','tasks'],task_source:'not_configured'};
const workspaceOrder={...binding,role:'viewer'};

test('workspace order is the fallback and a caller override leaves the verified plan unchanged',async t=>{
  const {agent,requests}=await fixture(t,alder,undefined,external);
  for(const [settings,order,source] of [
    [workspaceOrder,external.order,'workspace'], [scope,scope.order,'caller'],
    [workspaceOrder,external.order,'workspace'],
  ]) {
    const result=await prepareDay(agent,settings,checked);
    assert.equal(result.order_source,source);
    assert.deepEqual(result.sections.map(s=>s.name),order);
    assert.deepEqual(result.morning.review.workspace_morning,external);
    assert.equal(result.sections.find(s=>s.name==='tasks').cards.length,1);
    assert.equal(result.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify([requests,result]),/private-/);
  }
  const unverified=await prepareDay(agent,workspaceOrder,{state:'denied'});
  assert.equal(unverified.sections[0].source,'denied');
  assert.equal(unverified.sections[0].cards,null);
  assert.equal(unverified.morning.review.morning_counts.external_tasks,null);
});

test('no CRM preserves internal checks and rejects supplied task evidence before any site lookup',async t=>{
  const {agent,requests}=await fixture(t,birch,undefined,local);
  const settings={workspace_id:birch,role:'viewer'};
  const day=await prepareDay(agent,settings,{state:'not_configured'});
  assert.deepEqual(day.sections.map(s=>s.name),local.order);
  assert.equal(day.sections[2].cards,null);
  assert.equal(day.morning.task_coverage,'not_checked');
  assert.equal(day.sections[1].due.total,1);
  assert.equal(day.sections[1].due.examples[0].contact,'Do not contact');
  assert.doesNotMatch(JSON.stringify(day),/Alder|private-/);
  requests.length=0;
  await assert.rejects(prepareDay(agent,{...scope,...settings},
    {...checked,workspace_id:birch,tasks:[{...task,workspace_id:birch}]}),/Discard/);
  assert.deepEqual(requests,[{name:'get_workspace_context',arguments:{}}]);
});

test('first morning overview shows deadlines and holds before a contractor chooses an order',async t=>{
  const {agent,requests,projects,plan}=await fixture(t);
  const settings={...workspaceOrder,when_unconfigured:'overview'};
  projects[0].Contact={group:'contacted',label:'Call logged',next:{label:'Team action',at:'2026-11-09'},
    quoteReview:{at:'2026-11-10'}};
  projects[2].Contact={group:'contacted',label:'Call logged',quoteReview:{at:null}};
  const day=await prepareDay(agent,settings,checked,{limit:1});
  assert.equal(day.order_source,'unconfigured');
  assert.equal(day.sections.length,1);
  const [view]=day.sections;
  assert.equal(view.name,'overview');
  assert.equal(view.daily.total,2);
  assert.deepEqual(view.daily.examples.map(r=>[r.site_id,r.task_indices,r.reasons.map(v=>v.label)]),
    [['42',[0],['Team action','Quote review']]]);
  assert.deepEqual(view.undated.examples.map(r=>r.site_id),['44']);
  assert.equal(view.tasks.date_review[0].deadline,'today');
  assert.equal(view.tasks.sitefinder,undefined);
  assert.equal(view.discovery.new_work.register_total,0);
  const page=await day.nextDailyPage();
  assert.deepEqual(page.examples.map(r=>[r.site_id,r.contact,r.needs_review]),[['43','Do not contact',true]]);
  assert.equal(await day.nextDailyPage(),null);
  assert.equal(day.contact_authorised,false);
  assert.doesNotMatch(JSON.stringify(requests),/when_unconfigured|private-/);
  plan.identity=plan.profile=external;
  const preferred=await prepareDay(agent,settings,{state:'unknown'});
  assert.deepEqual(preferred.sections.map(row=>row.name),external.order);
  assert.equal(preferred.order_source,'workspace');
  const dates=await prepareDay(agent,{...workspaceOrder,order:'date'},{state:'unavailable'});
  assert.equal(dates.order_source,'caller');
  assert.equal(dates.sections[0].name,'overview');
  assert.equal(dates.sections[0].tasks.source,'unavailable');
  assert.deepEqual(dates.morning.review.workspace_morning,external);
});

test('unconfigured overview respects an explicit personal order and does not invent task access',async t=>{
  const {agent,plan}=await fixture(t,birch);
  const config={workspace_id:birch,role:'viewer',when_unconfigured:'overview'};
  const day=await prepareDay(agent,config,{state:'denied'});
  assert.equal(day.sections[0].tasks.cards,null);
  assert.equal(day.sections[0].tasks.source,'denied');
  assert.equal(day.sections[0].daily.examples[0].task_indices,null);
  assert.doesNotMatch(JSON.stringify(day),/Alder/);
  const personal=await prepareDay(agent,{...config,order:local.order},{state:'unknown'});
  assert.deepEqual(personal.sections.map(row=>row.name),local.order);
  assert.equal(personal.order_source,'caller');
  plan.identity={...local,order:['tasks','tasks','tenders']};
  await assert.rejects(prepareDay(agent,config,{state:'unknown'}),/Cannot verify/);
});

test('missing order, invalid settings, source mismatch and a plan change during paging stop the briefing',async t=>{
  const {agent,requests,plan}=await fixture(t);
  await assert.rejects(prepareDay(agent,workspaceOrder,checked),/Discard/);
  plan.identity={...external,operator_id:'private-operator'};
  await assert.rejects(prepareDay(agent,scope,checked),/Discard/);
  assert.deepEqual(requests.map(r=>r.name),['get_workspace_context','get_workspace_context']);
  plan.identity=external;
  for (const profile of [undefined,local,{...external,order:scope.order}]) {
    plan.profile=profile;
    await assert.rejects(prepareDay(agent,scope,{state:'unknown'}),/Discard/);
  }
  plan.profile=external;
  const day=await prepareDay(agent,workspaceOrder,{state:'unknown'},{limit:1});
  plan.identity={...external,task_source:'unknown'};
  await assert.rejects(day.nextResearchPage(),/Discard/);
  const count=requests.length;
  await assert.rejects(day.nextResearchPage(),/Discard/);
  assert.equal(requests.length,count);
});

test('native task dates survive morning pages, holds and quote overlap without a CRM',async t=>{
  const {agent,projects}=await fixture(t,birch,undefined,local);
  const first='2026-11-07', today='2026-11-11';
  Object.assign(projects[0].Contact,{projectTasks:'open',projectTaskDay:first,quoteReview:{}});
  Object.assign(projects[1].Contact,{projectTasks:'open',projectTaskDay:today});
  Object.assign(projects[2].Contact,{projectTasks:'open',projectTaskDay:'2026-11-12'});
  Object.assign(projects[3].Contact,{projectTasks:'verify'});
  const read=client=>prepareDay(client,{workspace_id:birch,role:'viewer'},{state:'not_configured'},{limit:1});
  const day=await read(agent);
  const [,tenders,tasks]=day.sections;
  assert.equal(tasks.sitefinder.total,1);
  assert.equal(tenders.undated.total,0);
  assert.equal(tenders.due.total,1);
  assert.equal(tasks.sitefinder.examples[0].site_id,'42');
  assert.deepEqual(tasks.sitefinder.examples[0].reasons,[{day:first,label:'Project task'}]);
  assert.equal(tasks.sitefinder.examples[0].sitefinder_review,null);
  assert.equal(tasks.sitefinder.examples[0].quote_timing,'No date');
  const next=await day.nextDailyPage();
  assert.equal(next.next_offset,null);
  const [row]=next.examples;
  assert.equal(row.site_id,'43');
  assert.equal(row.contact,'Do not contact');
  assert.equal(row.morning_section,'tenders');
  assert.equal(row.project_task_day,today);
  assert.deepEqual(row.reasons,[{day:today,label:'Quote review'},{day:today,label:'Project task'}]);
  assert.equal(day.contact_authorised,false);
  const link=day.morning.review.project_task_checks;
  assert.equal(link.total,4);
  const result=await agent.callTool({name:'search_projects',arguments:link.search_projects});
  assert.ok(!result.isError);
  const all=JSON.parse(result.content[0].text).projects;
  assert.equal(all.length,4);
  assert.equal(all.find(p=>p.site_id==='45').project_task_day,undefined);
  for(const mutate of [p=>delete p.project_task_day,p=>p.project_task_day='2026-11-10',p=>p.project_task_check='verify']){
    const stale=await read({async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='search_projects' && request.arguments.daily_review){
        const body=JSON.parse(reply.content[0].text);
        mutate(body.projects[0]);
        reply.content[0].text=JSON.stringify(body);
      }
      return reply;
    }});
    await assert.rejects(stale.nextDailyPage());
  }
  const changed=await read(agent);
  projects[1].Contact.projectTaskDay='2026-11-09';
  await assert.rejects(changed.nextDailyPage());
});

test('the morning SDK splits a shared page without repeating undated quotes with due actions',async t=>{
  const {agent,projects}=await fixture(t,birch,undefined,local);
  const action={at:'2026-11-10',label:'Team action'};
  const later={label:'Review follow-up',at:'2026-11-18'};
  projects[0].Contact={group:'contacted',label:'Call logged',next:action,additionalAction:later,quoteReview:{}};
  projects[2].Contact={group:'contacted',label:'Call logged',quoteReview:{}};
  projects[3].Contact={group:'contacted',label:'Call logged',next:action,quoteReview:{at:'2026-11-09'}};
  const settings={workspace_id:birch,role:'viewer'};
  const day=await prepareDay(agent,settings,{state:'not_configured'},{limit:2});
  const [,tenders,tasks]=day.sections;
  const {review}=day.morning;
  assert.equal(review.quotes_undated.total,2);
  assert.equal(review.morning_undated.total,1);
  assert.deepEqual(tenders.undated,review.morning_undated);
  assert.equal(tenders.undated.search_projects.quote_review,'undated_without_action');
  assert.deepEqual(tenders.undated.examples.map(p=>p.site_id),['44']);
  const match=await agent.callTool({name:'search_projects',arguments:tenders.undated.search_projects});
  assert.ok(!match.isError,match.content[0].text);
  assert.deepEqual(JSON.parse(match.content[0].text).projects.map(p=>p.site_id),['44']);
  assert.equal(tenders.due.total,2);
  assert.deepEqual(tenders.due.examples.map(p=>p.site_id),['45']);
  assert.equal(tasks.sitefinder.total,1);
  assert.deepEqual(tasks.sitefinder.examples.map(p=>p.site_id),['42']);
  assert.deepEqual(tasks.sitefinder.examples[0].additional_action,later);
  assert.deepEqual(tasks.sitefinder.examples[0].reasons,[{day:action.at,label:action.label}]);
  assert.deepEqual(review.daily_review.examples.map(p=>[p.site_id,p.morning_section]),
    [['45','tenders'],['42','tasks']]);
  const page=await day.nextDailyPage();
  assert.equal(page.next_offset,null);
  assert.deepEqual(page.examples.map(p=>[p.site_id,p.morning_section,p.needs_review]),
    [['43','tenders',true]]);
  assert.equal(day.contact_authorised,false);
});

test('a second SDK page keeps both due reasons and rejects omissions or altered dates',async t=>{
  const {agent,projects}=await fixture(t,birch,undefined,local);
  const first={label:'Review follow-up',at:'2026-11-11T08:00:00Z'};
  const second={label:'Team action',at:'2026-11-11T09:00:00Z'};
  projects[1].Contact.quoteReview.at='2026-11-09';
  projects[0].Contact={group:'contacted',label:'Email sent',next:first,additionalAction:second};
  const read=client=>prepareDay(client,{workspace_id:birch,role:'viewer'},{state:'not_configured'},{limit:1});
  const page=await (await read(agent)).nextDailyPage();
  const [job]=page.examples;
  assert.deepEqual(job.sitefinder_review,first);
  assert.deepEqual(job.additional_action,second);
  assert.deepEqual(job.reasons.map(r=>r.label),[first.label,second.label]);
  for (const tamper of [
    p=>p.daily_review.reasons.pop(),
    p=>{p.additional_action.at='2026-11-12'},
    p=>{p.additional_action.label=first.label},
    p=>{p.additional_action.email='private@example.test'},
  ]){
    const day=await read({async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='search_projects' && request.arguments.daily_review){
        const data=JSON.parse(reply.content[0].text);
        tamper(data.projects[0]);
        reply.content[0].text=JSON.stringify(data);
      }
      return reply;
    }});
    await assert.rejects(day.nextDailyPage(),/Discard/);
  }
});

test('register catch-up links stay in the current operator, period and briefing',async t=>{
  const {agent}=await fixture(t,birch,undefined,local);
  const read=client=>prepareDay(client,{workspace_id:birch,role:'viewer'},{state:'not_configured'},{new_since:'30'});
  const day=await read(agent);
  const section=day.sections.find(s=>s.name==='discovery');
  assert.deepEqual(section.catch_up,day.morning.review.catch_up);
  assert.equal(section.catch_up.arrivals.total,4);
  assert.equal(section.catch_up.changes,null);
  for (const change of [
    block=>{block.arrivals.search_projects.expected_workspace_id=alder},
    block=>{block.arrivals.search_projects.new_since='7'},
    block=>{block.arrivals.search_projects.contact='new_uncontacted'},
    block=>{block.arrivals.search_projects.task_context_digest='a'.repeat(64)},
    block=>{block.arrivals.search_projects.discovery_digest='b'.repeat(64)},
    block=>{block.reviewed_through=at},
    block=>{block.arrivals.total++},
  ]) {
    const altered={async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='get_bd_brief'){
        const data=JSON.parse(reply.content[0].text);
        change(data.catch_up);
        reply.content[0].text=JSON.stringify(data);
      }
      return reply;
    }};
    await assert.rejects(read(altered),/Discard/);
  }
});

test('an invalid discovery date pauses research while preserving private tasks, quotes and holds',async t=>{
  const {agent,projects,requests}=await fixture(t);
  for (const row of projects) row.LastChangedAt=at;
  projects[1].FirstSeenAt='2026-02-29';
  delete projects[2].DiscoveredAfterBaseline;
  projects[0].Contact.next={at:'2026-11-10',label:'Team action'};
  for(const index of [2,3]) projects[index].Contact.quoteReview={at:null};
  const day=await prepareDay(agent,scope,checked,{limit:1,priorities:scored});
  const {review}=day.morning;
  const [tenders,tasks,section]=day.sections;
  assert.equal(day.contact_authorised,false);
  assert.equal(tasks.cards[0].tasks[0].task_index,0);
  assert.equal(tasks.sitefinder.total,1);
  assert.equal(tenders.due.total,1);
  assert.equal(tenders.undated.total,2);
  assert.equal((await day.nextUndatedPage()).examples.length,1);
  const due=(await day.nextDailyPage()).examples[0];
  assert.equal(due.contact,'Do not contact');
  assert.equal(due.site_id,'43');
  assert.equal(section.discovery_unavailable,'incomplete_dates');
  for (const field of [section.new_work,section.ranked,section.companies,section.catch_up,section.changed,
    review.new_projects,review.morning_counts.research]) assert.equal(field,null);
  assert.equal(section.import_checks.total,2);
  const list=await agent.callTool({name:'search_projects',arguments:section.import_checks.search_projects});
  assert.deepEqual(JSON.parse(list.content[0].text).projects.map(p=>p.site_id).sort(),['43','44']);
  const before=requests.length;
  await assert.rejects(day.nextResearchPage(),/Discard/);
  assert.ok(!requests.slice(before).some(r=>r.name==='search_projects'));
});

test('a partial no-CRM brief rejects false totals, altered diagnostics and missing contact history',async t=>{
  const {agent,projects}=await fixture(t,birch,undefined,local);
  delete projects[0].DiscoveredAfterBaseline;
  const read=(client,options={})=>prepareDay(client,{workspace_id:birch,role:'viewer'},{state:'not_configured'},options);
  const day=await read(agent);
  assert.equal(day.sections[0].import_checks.total,4);
  assert.equal(day.morning.review.new_without_contact,null);
  assert.equal(day.morning.review.do_not_contact.total,1);
  for (const change of [
    b=>{b.morning_counts.research=0}, b=>{b.new_projects={total:0}}, b=>{b.morning_companies={total:0}},
    b=>{delete b.import_checks}, b=>{delete b.discovery_unavailable}, b=>{b.import_checks.total=0},
    b=>{b.import_checks.search_projects.import_check='changes'}, b=>{b.import_checks.search_projects.new_since='7'},
    b=>{b.import_checks.search_projects.expected_workspace_id=alder}, b=>{b.import_checks.search_projects.task_context_digest='0'.repeat(64)},
  ]) await assert.rejects(read({async callTool(request){
    const result=await agent.callTool(request);
    if(request.name==='get_bd_brief'){
      const data=JSON.parse(result.content[0].text);
      change(data);
      result.content[0].text=JSON.stringify(data);
    }
    return result;
  }}),/Discard/);
  await assert.rejects(read(agent,{new_since:'review'}),/Discard/);
  delete projects[2].Contact;
  await assert.rejects(read(agent),/Discard/);
});

test('a private brief can locate import issues only within its verified register',async t=>{
  const {agent,projects}=await fixture(t,birch,undefined,local);
  const read=client=>prepareDay(client,{workspace_id:birch,role:'viewer'},{state:'not_configured'},{new_since:'7'});
  const section=(await read(agent)).sections.find(row=>row.name==='discovery');
  const {total,search_projects}=section.import_checks;
  assert.equal(total,4);
  const session=await openWorkspaceSession(agent,birch);
  const list=await session.read('search_projects',search_projects);
  assert.equal(list.total_matches,total);
  assert.ok(list.projects.every(row=>row.import_checks.join()==='last_change'));
  for(const patch of [{import_check:'any'},{expected_workspace_id:alder},{contact:'contacted'},
    {task_context_digest:'a'.repeat(64)},{discovery_digest:null}]){
    await assert.rejects(read({async callTool(request){
      const response=await agent.callTool(request);
      if(request.name==='get_bd_brief'){
        const data=JSON.parse(response.content[0].text);
        Object.assign(data.import_checks.search_projects,patch);
        response.content[0].text=JSON.stringify(data);
      }
      return response;
    }}),/Discard/);
  }
  projects[0].LastChangedAt=at;
  await assert.rejects(session.read('search_projects',search_projects),/Discard/);
});

test('misrouted held quotes and inconsistent morning totals invalidate the cards',async t=>{
  const {agent}=await fixture(t,alder,undefined,external);
  for(const tamper of [
    brief=>{brief.daily_review.examples[0].morning_section='tasks'},
    brief=>{brief.daily_review.examples[0].sitefinder_review={at,label:'Review follow-up'}},
    brief=>{brief.daily_review.examples[0].quote_review_day='2026-11-12'},
    brief=>{brief.morning_counts.team_actions++},
    brief=>{brief.morning_counts.undated_quotes++},
  ]) {
    const altered={async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='get_bd_brief'){
        const brief=JSON.parse(reply.content[0].text);
        tamper(brief);
        reply.content[0].text=JSON.stringify(brief);
      }
      return reply;
    }};
    await assert.rejects(prepareDay(altered,workspaceOrder,checked),/Discard/);
  }
});

test('same-name bidders keep earlier contractor warnings on both lists after a programme change',async t=>{
  const {agent,projects}=await fixture(t,alder,undefined,external);
  const earlier='2026-11-10T08:17:00Z';
  for(const p of projects){
    Object.assign(p,{MainContractor:'Same firm',FirstSeenAt:'2026-10-01T08:00:00Z',
      LastContractorChangeAt:earlier,LastChangedAt:at,LastChangeEvidence:{at,kinds:['programme']},
      Package:{stage:'Tender',quote_status:'Returned',priced_for:'Same firm',awarded_to:null}});
    p.Contact.quoteReview={at:['42','43'].includes(p.Id)?at:null};
  }
  const read=client=>prepareDay(client,workspaceOrder,{state:'denied'},{limit:1});
  const day=await read(agent);
  const first=day.morning.review.daily_review.examples[0];
  assert.deepEqual(first.latest_source_change.kinds,['programme']);
  assert.equal(first.tender_bidder_check.reason,'listing_changed');
  assert.equal(first.tender_bidder_check.contractor_changed_at,earlier);
  for(const page of [await day.nextDailyPage(),await day.nextUndatedPage()]){
    assert.deepEqual(page.examples[0].tender_bidder_check,first.tender_bidder_check);
    assert.doesNotMatch(JSON.stringify(page),/Same firm/);
  }
  const stale=await read({async callTool(request){
    const reply=await agent.callTool(request);
    if(request.name==='search_projects' && request.arguments.daily_review){
      const body=JSON.parse(reply.content[0].text);
      delete body.projects[0].last_contractor_change_at;
      reply.content[0].text=JSON.stringify(body);
    }
    return reply;
  }});
  await assert.rejects(stale.nextDailyPage(),/Discard/);
});

test('a bidder warning survives daily and undated paging without carrying private package names',async t=>{
  const {agent,projects}=await fixture(t,alder,undefined,external);
  for(const p of projects) {
    p.Contact.quoteReview={at:['42','43'].includes(p.Id)?at:null};
    p.MainContractor='Listing firm';
    p.Package={stage:'Tender',quote_status:'Returned',priced_for:'Private bidder',awarded_to:null};
  }
  const read=client=>prepareDay(client,workspaceOrder,{state:'denied'},{limit:1});
  const day=await read(agent);
  const initial=day.morning.review.daily_review.examples[0].tender_bidder_check;
  assert.equal(initial.reason,'different_names');
  assert.equal(initial.contact_authorised,false);
  assert.deepEqual(day.morning.review.morning_undated.examples[0].tender_bidder_check,initial);
  for(const page of [await day.nextDailyPage(),await day.nextUndatedPage()]){
    assert.deepEqual(page.examples[0].tender_bidder_check,initial);
    assert.match(page.examples[0].package_hold,/Keep each bidder/);
    assert.doesNotMatch(JSON.stringify(page),/Private bidder|Listing firm/);
  }
  for(const alter of [
    p=>delete p.tender_bidder_check,
    p=>p.tender_bidder_check.contact_authorised=true,
    p=>p.package_hold=null,
    p=>p.package_evidence.priced_for=p.main_contractor,
  ]){
    const changed=await read({async callTool(request){
      const reply=await agent.callTool(request);
      if(request.name==='search_projects' && request.arguments.daily_review){
        const data=JSON.parse(reply.content[0].text);
        alter(data.projects[0]);
        reply.content[0].text=JSON.stringify(data);
      }
      return reply;
    }});
    await assert.rejects(changed.nextDailyPage(),/Discard/);
    await assert.rejects(changed.nextUndatedPage(),/Discard/);
  }
});

test('undated pages preserve holds and existing task links, and a new team action invalidates the cursor',async t=>{
  const {agent,projects,requests}=await fixture(t,alder,undefined,external);
  for(const p of projects) p.Contact.quoteReview={at:null};
  projects[1].Contact.assignment={status:'other',trackingUpdatedAt:at};
  const input={...checked,tasks:[task,{...task,task_id:'second-private-task',site_id:'43'}]};
  const day=await prepareDay(agent,workspaceOrder,input,{limit:1});
  const undated=day.sections.find(s=>s.name==='tenders').undated;
  assert.equal(undated.total,4);
  assert.equal(undated.next_offset,1);
  assert.deepEqual(undated.examples[0].task_indices,[0]);
  const second=await day.nextUndatedPage(1);
  assert.equal(second.examples[0].contact,'Do not contact');
  assert.equal(second.examples[0].needs_review,true);
  assert.deepEqual(second.examples[0].task_indices,[1]);
  assert.match(second.examples[0].assignment_hold,/Another account/);
  const last=await day.nextUndatedPage();
  assert.deepEqual(last.examples.map(r=>r.site_id),['44','45']);
  assert.equal(last.next_offset,null);
  assert.equal(await day.nextUndatedPage(),null);
  assert.doesNotMatch(JSON.stringify(requests),/private-/);
  const changed=await prepareDay(agent,workspaceOrder,{state:'denied'},{limit:1});
  assert.equal(changed.morning.review.morning_undated.examples[0].task_indices,null);
  projects[2].Contact.next={at,label:'Team action'};
  await assert.rejects(changed.nextUndatedPage(),/discard/i);
  await assert.rejects(changed.nextDailyPage(),/discard/i);
});

test('private tender lookup rechecks a held task and never exports handles, even across identical site IDs',async t=>{
  const {agent,requests,projects,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const crm_workspace_id=binding.provider_workspace_id;
  const invitation={bidder_id:'secret-bidder',package_id:'secret-trade',invitation_id:'secret-pack',
    mailbox:{provider:'outlook',account_id:'private-mail'},board_id:'private-board'};
  const day=await prepareDay(agent,{...scope,crm_workspace_id},{...checked,tasks:[
    {...task,site_id:'site43',invitation,holds:['opt_out']},
    {...task,site_id:'43',task_id:'other-task',invitation},
    {...task,task_id:'no-link'},
  ]});
  const read=channel=>{
    const target={...binding,...invitation,role:'viewer',task_id:task.task_id,site_id:'43',channel,
      ...(channel==='deal' && {crm_workspace_id})};
    return {...target,state:'checked',checked_at:at,valid_until:checked.valid_until,
      matches:[{...target,record_id:'private-record',revision_id:'private-version',authorised:true,unique_scope:true}]};
  };
  const result=await day.correspondenceFor(0,read);
  assert.deepEqual(result,{reference:'CCS 43',states:{email:'verified',deal:'verified',folder:'verified'},contact_authorised:false});
  assert.ok(day.sections[1].cards[0].holds.includes('opt_out'));
  assert.equal((await day.correspondenceFor(1,read)).states.email,'unavailable');
  assert.equal((await day.correspondenceFor(2,()=>assert.fail())).states,null);
  assert.doesNotMatch(JSON.stringify([requests,day,result]),/private-|secret-|other-task/);
  await assert.rejects(day.correspondenceFor(-1,read));
  projects.splice(1,1);
  await assert.rejects(day.correspondenceFor(0,read));
});

const invite={bidder_id:'bidder-a',package_id:'package-a',invitation_id:'invitation-a',
  mailbox:null,board_id:'private-board'};
const version={quote_id:'quote-a',revision_id:'revision-a'};
const grant={...binding,...invite,task_id:task.task_id,site_id:task.site_id,role:'viewer',
  person_id:task.person_id,checked_at:at,valid_until:checked.valid_until,authorised:true};
delete grant.mailbox;
const person={...grant,name:'Example Buyer',job_title:'Surveyor',company:'Example Bidder',
  verified_at:at,direct_number:'+442079460103'};
const quote={...grant,...version,amount:'17849.58',currency:'GBP',revision_state:'current',
  submitted_at:'2026-11-02T08:00:00Z',acknowledged_at:at};
const priced={...task,invitation:invite,submission:version};

test('reviewing the authorised call card preserves disputed award, callback, shared holds and separate receipt',async t=>{
  const {agent,requests}=await fixture(t);
  const day=await prepareDay(agent,scope,{...checked,tasks:[
    {...priced,callback:{window:'late January'},crm_award:{subject:'main_contract',outcome:'won',at},
      call_award:{subject:'main_contract',outcome:'disputed',at}},
    {...task,task_id:'another',site_id:'44',holds:['bounce']},
    {...task,task_id:'third',person_id:'other-buyers',site_id:'44'},
  ],call_records:[phone,phone,archive]});
  day.sections[1].cards[0].holds.length=0;
  let shown;
  const result=await day.reviewCall(0,k=>k==='person'?person:quote,card=>{shown=card;return true});
  assert.deepEqual(result,{state:'review',person:'verified',submission:'receipt_confirmed',contact_authorised:false});
  assert.equal(shown.buyer.direct_number,person.direct_number);
  assert.equal(shown.price.amount,quote.amount);
  assert.equal(shown.price.submitted_at,quote.submitted_at);
  assert.equal(shown.price.acknowledged_at,at);
  assert.equal(shown.listing.site_id,'42');
  assert.equal(shown.listing.bidder_match,'unverified');
  assert.equal('priced_for' in shown.listing,false);
  assert.equal('contractor_portfolio' in shown,false);
  assert.ok(shown.site_checks.team_questions.length);
  assert.deepEqual(shown.task.related_task_indices,[1]);
  assert.deepEqual(shown.task.holds,['resolve_award_evidence','confirm_callback_window','check_conversation_owner','bounce','coordinate_buyer_callback']);
  assert.equal(shown.task.call_history.calls.length,1);
  assert.equal(shown.task.agreed_callback.window,'late January');
  assert.equal(shown.task.crm_award.outcome,'won');
  assert.equal(shown.task.call_award.outcome,'disputed');
  assert.equal(shown.contact_authorised,false);
  assert.doesNotMatch(JSON.stringify([requests,day,result]),/17849|Example Buyer|2079460103|quote-a|bidder-a|private-/);
});

test('buyer stops restrict the reader before lookup across tasks while preserving the quote and callback',async t=>{
  const {agent,requests}=await fixture(t);
  const {direct_number,...identity}=person;
  const config={...scope,call_fields:{person:'with_number',submission:'with_price'}};
  const callback={day:'2027-01-27'};
  const other={...task,site_id:'44',task_id:'second'};
  for (const [reason,row,calls] of [
    ['opt_out',{...other,holds:['opt_out']}],
    ['leaver',other,[{...archive,outcome:'leaver'}]],
    ['objection',other,[{...phone,outcome:'objection'}]],
    ['do_not_contact',{...other,site_id:'43'}],
    [undefined,{...other,person_id:'elsewhere',site_id:'42',holds:['opt_out']}],
  ]) {
    const day=await prepareDay(agent,config,{...checked,tasks:[{...priced,callback},row],call_records:calls});
    day.sections[1].cards[0].holds.length=0;
    row.holds=[];
    let card;
    const reads=[];
    const receipt=await day.reviewCall(0,(k,fields)=>{
      reads.push(fields);
      return k==='submission'?quote:fields==='identity'?{...identity,direct_number_access:'withheld'}:person;
    },c=>{card=c;return true});
    assert.deepEqual(reads,reason==='leaver'?['with_price']:[reason?'identity':'with_number','with_price']);
    assert.equal(card.number_hold,reason);
    assert.equal(card.buyer?.direct_number ?? null,reason?null:direct_number);
    if (reason==='leaver') assert.equal(card.buyer,null);
    else assert.equal(card.buyer.name,person.name);
    assert.deepEqual(card.task.agreed_callback,callback);
    assert.equal(card.price.amount,quote.amount);
    assert.equal(receipt.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify([day,requests,receipt]),/17849|Example Buyer|2079460103/);
    if (reason) {
      await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
      assert.equal(card.buyer,null);
      assert.equal(card.price.amount,quote.amount);
    }
  }
});

test('buyer stops skip legacy or disabled person reads and reject older permission checks',async t=>{
  const {agent}=await fixture(t);
  for(const call_fields of [undefined,{person:'none',submission:'with_price'}]){
    const day=await prepareDay(agent,{...scope,call_fields},{...checked,tasks:[{...priced,holds:['opt_out']}]});
    const reads=[];
    await day.reviewCall(0,k=>{reads.push(k);return quote},()=>true);
    assert.deepEqual(reads,['submission']);
  }
  const day=await prepareDay(agent,scope,{...checked,tasks:[priced]});
  for (const time of ['2026-11-11T07:59:59.999999Z',at]){
    let card;
    await day.reviewCall(0,k=>k==='person'?{...person,checked_at:time,verified_at:time}:quote,c=>{card=c;return true});
    assert.equal(card.buyer?.direct_number ?? null,time===at?person.direct_number:null);
    assert.equal(card.price.amount,quote.amount);
  }
});

test('no fallback to a rival or a different revision, hidden contact and price permissions stay independent',async t=>{
  const {agent}=await fixture(t);
  const day=await prepareDay(agent,scope,{...checked,tasks:[priced]});
  for (const k of [...Object.keys(grant),...Object.keys(version)]) {
    let shown;
    const result=await day.reviewCall(0,kind=>kind==='person'?person:{...quote,[k]:'different'},
      card=>{shown=card;return true});
    assert.equal(shown.price,null,k);
    assert.equal(result.submission,'unavailable',k);
  }
  let shown;
  const result=await day.reviewCall(0,k=>k==='person'?{...person,authorised:false}:{...quote,acknowledged_at:null},
    card=>{shown=card;return true});
  assert.equal(result.submission,'submission_only');
  assert.equal(shown.buyer,null);
  assert.equal(shown.price.acknowledged_at,null);
});

test('stale, out-of-order, future, malformed and unbound evidence does not reach a private presenter',async t=>{
  const {agent}=await fixture(t);
  const day=await prepareDay(agent,scope,{...checked,tasks:[priced,{...priced,task_id:'missing',person_id:null}]});
  let presentations=0;
  const present=()=>{presentations++;return true};
  for (const change of [{valid_until:now},{authorised:false},{amount:'1e7'},{currency:'£'},
    {acknowledged_at:'2026-11-02T07:59:59.999999Z'},{acknowledged_at:'2026-11-11T08:00:00.000001Z'},
    {submitted_at:now},{message:'private text'}]){
    const result=await day.reviewCall(0,k=>k==='person'?null:{...quote,...change},present);
    assert.equal(result.state,'unavailable');
  }
  assert.equal((await day.reviewCall(0,()=>{throw Error('private')},present)).state,'unavailable');
  assert.equal((await day.reviewCall(1,()=>person,present)).state,'unavailable');
  const reads=[];
  await assert.rejects(day.reviewCall(0,k=>{
    reads.push(k);
    t.mock.timers.tick(3600000);
    return person;
  },present));
  assert.deepEqual(reads,['person']);
  assert.equal(presentations,0);
});

const fit={locations:['Fixture'],project_types:[],contractor_ids:[],time_zone:'Europe/Dublin',
  crm:'not_configured',mail:'not_configured',packages:[{trade:'Flooring',roles:['Senior buyer']}]};

test('manual dates stay private on a first morning with no saved order or connected source',async t=>{
  const {agent,requests}=await fixture(t,birch,{status:'other',trackingUpdatedAt:at});
  const selection={workspace_id:birch,role:'viewer'};
  const {day,reviewTaskList}=await preparePrivateDay(agent,{...selection,when_unconfigured:'overview'},{state:'unknown'});
  assert.equal(day.reviewTaskList,undefined);
  assert.equal(day.order_source,'unconfigured');
  const before=JSON.stringify(day);
  const input={...selection,text:'10/11/2026\t14/11/2026\tCCS 42\n-,window,CCS 43\n-,11/11/2026,CCS 42\n11/11/2026\n-,,CCS 600'};
  const summary=await reviewTaskList(input);
  assert.equal(summary.contact_authorised,false);
  assert.equal(summary.valid_until,'2026-11-12T00:00:00.000Z');
  assert.equal(summary.rows[0].project.name,'Birch job 42');
  assert.equal(summary.rows[0].project.assignment,'other');
  assert.equal(summary.rows[1].project.contact,'Do not contact');
  assert.equal(summary.rows[1].project.needs_review,true);
  assert.deepEqual(summary.rows.map(r=>[r.row,r.deadline,r.callback,r.repeated,r.link]),[
    [1,'overdue','future',true,'matched'],[2,'undated','window',false,'matched'],
    [3,'undated','today',true,'matched'],[4,'today',null,false,'not_supplied'],
    [5,'undated',null,false,'unresolved'],
  ]);
  assert.ok(summary.rows.every(r=>r.existing_task_indices===null));
  assert.deepEqual(summary.rows.map(r=>r.overlap),[
    {other_rows:1,callback_count:1,first_callback:{row:3,day:'2026-11-11'}},null,
    {other_rows:1,callback_count:1,first_callback:{row:1,day:'2026-11-14'}},null,null,
  ]);
  assert.equal(JSON.stringify(day),before);
  assert.deepEqual(requests.filter(r=>r.name==='get_task_project_context').map(r=>r.arguments.site_ids),[['42','43','600']]);
  assert.doesNotMatch(JSON.stringify(requests),/11\/2026|2026-11-|window|CCS /);
  const n=requests.length;
  for(const bad of [{workspace_id:alder},{role:'admin'},{note:'private'},{text:'-,window,CCS 43\nprivate@example.test'}])
    await assert.rejects(reviewTaskList({...input,...bad}),/Discard/);
  assert.equal(requests.length,n);
});

test('a manual reference checks overlap without assuming the same buyer or changing existing deadlines',async t=>{
  const {agent,requests,projects}=await fixture(t);
  const {reviewTaskList}=await preparePrivateDay(agent,scope,{...checked,
    tasks:[task,{...task,task_id:'second',person_id:'other',site_id:'site42'}]});
  const input={workspace_id:alder,role:'viewer',text:'-,window,CCS 42\n-,,CCS 43\n-\n-,,CCS 700'};
  const result=await reviewTaskList(input);
  assert.deepEqual(result.rows.map(r=>r.existing_task_indices),[[0,1],[],null,null]);
  assert.equal(result.valid_until,checked.valid_until);
  assert.doesNotMatch(JSON.stringify(result),/private-|2026-11-11T08/);
  projects[0].Contact={group:'review',label:'Do not contact'};
  await assert.rejects(reviewTaskList(input),/Discard/);
  assert.equal(requests.at(-1).name,'get_task_project_context');
});

test('manual list retains source order across batches, including unlinked rows and disputed projects',async t=>{
  const {agent,requests,projects}=await fixture(t,birch);
  const config={workspace_id:birch,role:'viewer',order:'date'};
  projects[2].Contact={group:'review',label:'Check project reference',referenceConflict:true};
  const {reviewTaskList}=await preparePrivateDay(agent,config,{state:'denied'});
  const keys=[...Array.from({length:25},(_,i)=>i+100),null,44,43,42,101,42];
  const text=keys.map(k=>k?'-,,CCS '+k:'-').join('\n');
  const summary=await reviewTaskList({workspace_id:birch,role:'viewer',text});
  assert.equal(summary.rows.length,31);
  assert.equal(summary.task_coverage,'not_checked');
  assert.deepEqual(summary.rows.slice(25).map(r=>[r.row,r.link,r.repeated]),[
    [26,'not_supplied',false],[27,'unresolved',false],[28,'matched',false],
    [29,'matched',true],[30,'unresolved',true],[31,'matched',true],
  ]);
  const batches=requests.filter(r=>r.name==='get_task_project_context');
  assert.deepEqual(batches.map(r=>r.arguments.site_ids.length),[25,3]);
  assert.ok(batches[0].arguments.task_context_digest);
  assert.equal(batches[0].arguments.task_context_digest,batches[1].arguments.task_context_digest);
});

test('manual list discards earlier batches if the workspace role changes at final readback',async t=>{
  const {agent,requests}=await fixture(t);
  let batches=0;
  const wrapped={async callTool(request){
    const result=await agent.callTool(request);
    if(request.name==='get_task_project_context')batches++;
    if(request.name==='get_workspace_context' && batches===2){
      const data=JSON.parse(result.content[0].text);
      result.content[0].text=JSON.stringify({...data,role:'admin'});
    }
    return result;
  }};
  const {reviewTaskList}=await preparePrivateDay(wrapped,scope,{state:'unknown'});
  const text=Array.from({length:26},(_,i)=>'-,,CCS '+(i+42)).join('\n');
  await assert.rejects(reviewTaskList({workspace_id:alder,role:'viewer',text}),/Discard/);
  assert.equal(batches,2);
  assert.equal(requests.at(-1).name,'get_workspace_context');
});

test('manual check refuses a team day change during the read even without a connected task list',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,{...external,task_source:'not_configured'});
  plan.focus={...fit,time_zone:'Pacific/Marquesas'};
  const {reviewTaskList}=await preparePrivateDay({callTool(req){
    if(req.name==='get_task_project_context')t.mock.timers.tick(1800000);
    return agent.callTool(req);
  }},scope,{state:'not_configured'});
  const input={workspace_id:alder,role:'viewer',text:'11/11/2026'};
  const check=await reviewTaskList(input);
  assert.equal(check.rows[0].deadline,'later');
  assert.equal(check.valid_until,'2026-11-11T09:30:00.000Z');
  await assert.rejects(reviewTaskList({...input,text:'-,,CCS 42'}),/Discard/);
  await assert.rejects(reviewTaskList(input),/Discard/);
});
test('task date review preserves original positions across buyer groups without a CRM',async t=>{
  const {agent,plan,requests}=await fixture(t,birch,undefined,external);
  plan.focus=fit;
  const rows=[
    {due:'2026-11-09',callback:{day:'2026-11-14'}},
    {due:null,person_id:null,site_id:null,callback:{window:'private-window'}},
    {due:task.due,site_id:'43'},
    {due:'2026-11-14',person_id:'second',site_id:'999',callback:{day:task.due}},
    {due:'2026-11-14',person_id:'third',site_id:null},
  ].map((change,i)=>({...task,workspace_id:birch,task_id:'private-'+i,...change}));
  const day=await prepareDay(agent,{...scope,workspace_id:birch},{...checked,workspace_id:birch,tasks:rows});
  const section=day.sections[1];
  assert.deepEqual(section.cards[0].tasks.map(t=>t.task_index),[0,2]);
  assert.ok(section.cards[0].holds.includes('check_sitefinder_hold'));
  assert.deepEqual(section.date_review,[
    {task_index:0,deadline:'overdue',callback:'future'},
    {task_index:1,deadline:'undated',callback:'window'},
    {task_index:2,deadline:'today',callback:null},
    {task_index:3,deadline:'later',callback:'today',follow_up:{
      conversation:'unknown',activity:'unavailable',contact_authorised:false,
      advice:'Check current calls in the original account. Confirm who owns the conversation and any handover.',
    }},
    {task_index:4,deadline:'later',callback:null},
  ]);
  assert.equal(day.source_coverage.crm.practice,'not_configured');
  assert.equal(day.contact_authorised,false);
  assert.doesNotMatch(JSON.stringify([section.date_review,requests]),/private-|2026-11-|second|third/);
});

test('task date review expires at team midnight even with no callback',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,time_zone:'Pacific/Marquesas'};
  const day=await prepareDay(agent,scope,checked);
  assert.equal(day.sections[1].valid_until,'2026-11-11T09:30:00.000Z');
  assert.equal(day.sections[1].date_review[0].deadline,'later');
  t.mock.timers.tick(1800000);
  const n=requests.length;
  await assert.rejects(day.nextDailyPage(),/Discard/);
  assert.equal(requests.length,n);
  const fresh=await prepareDay(agent,scope,checked);
  assert.equal(fresh.sections[1].date_review[0].deadline,'today');
});

test('a team without CRM or mail can page matching projects while keeping all due reviews and holds',async t=>{
  const {agent,projects,plan,requests}=await fixture(t,birch,undefined,local);
  plan.focus=fit;
  for(const project of projects) project.Package={trade:'Flooring'};
  projects.push({...projects[0],Id:'46',Package:null},{...projects[0],Id:'47',LaId:'East'});
  const day=await prepareDay(agent,{workspace_id:birch,role:'viewer'},{state:'not_configured'},
    {team_fit:'match',limit:1,priorities:[{location:'Fixture'},{location:'East'}]});
  const review=day.morning.review;
  assert.deepEqual(review.workspace_focus,fit);
  assert.deepEqual(review.research_fit.counts,{match:2,check:1,outside:1});
  assert.equal(review.morning_counts.research,2);
  assert.equal(review.daily_review.total,1);
  assert.equal(review.new_projects.total,6);
  assert.equal(review.new_without_contact.research[0].team_focus.fit,'match');
  assert.deepEqual(review.new_business_shortlist.research[0].team_focus.roles,['Senior buyer']);
  const page=await day.nextResearchPage();
  assert.equal(page.research.length,1);
  assert.equal(page.research[0].team_focus.fit,'match');
  assert.equal(requests.find(r=>r.name==='search_projects').arguments.team_fit,'match');
  const last=await day.nextRankedPage(review.new_business_shortlist.next_cursor);
  assert.equal(last.research[0].team_focus.fit,'match');
  assert.equal(last.next_cursor,null);
  assert.equal(day.contact_authorised,false);
});

test('a changed team focus invalidates a prepared briefing including a same-role user',async t=>{
  const {agent,plan}=await fixture(t,birch,undefined,local);
  const settings={workspace_id:birch,role:'viewer'};
  await assert.rejects(prepareDay(agent,settings,{state:'not_configured'},{team_fit:'match'}));
  plan.focus=fit;
  const day=await prepareDay(agent,settings,{state:'not_configured'},{limit:1,team_fit:'check'});
  plan.focus={...fit,mail:'unknown'};
  await assert.rejects(day.nextResearchPage());
});

test('undated team-fit search binds pages to the original criteria as well as the selected tenant',async t=>{
  const {agent,plan}=await fixture(t,birch,undefined,local);
  plan.focus=fit;
  const search=(args={})=>agent.callTool({name:'search_projects',
    arguments:{expected_workspace_id:birch,team_fit:'check',limit:1,...args}});
  const first=JSON.parse((await search()).content[0].text);
  assert.equal(first.total_matches,4);
  assert.equal(first.projects[0].team_focus.fit,'check');
  const next={offset:1,task_context_digest:first.task_context_digest,discovery_digest:first.discovery_digest};
  assert.match(next.discovery_digest,/^[a-f0-9]{64}$/);
  assert.equal(JSON.parse((await search(next)).content[0].text).offset,1);
  for(const edit of [{team_fit:'outside'},{contractor:'Other'},{expected_workspace_id:alder},
    {discovery_digest:undefined},{task_context_digest:undefined}])
    assert.ok((await search({...next,...edit})).isError);
  plan.focus={...fit,locations:['Other']};
  assert.ok((await search(next)).isError);
});

test('the private review honours existing dates, callbacks, windows, holds and separate contractor policies',async t=>{
  const {agent,requests}=await fixture(t);
  const policy={workspace_id:alder,calendar_days:7};
  const preferences={...scope,quote_review:policy};
  for (const bad of [{...policy,workspace_id:birch},{...policy,calendar_days:0},{...policy,send:true}])
    await assert.rejects(prepareDay(agent,{...scope,quote_review:bad},checked),/Cannot verify/);
  assert.deepEqual(requests,[]);
  const undated={...priced,due:null,conversation_owner:ownerEvidence(priced)};
  for (const [row,basis,expected,others=[]] of [
    [undated,'internal_review','2026-11-09'],
    [priced,'existing_task',task.due],
    [{...priced,callback:{day:'2027-01-27'}},'callback','2027-01-27'],
    [{...priced,callback:{window:'late January'}},'confirm_window',null],
    [{...undated,owner_id:null},'held',null],
    [{...undated,holds:['uncertain_send']},'held',null],
    [{...undated,crm_award:{subject:'our_package',outcome:'lost',at}},'held',null],
    [{...undated,crm_award:{subject:'main_contract',outcome:'won',at},
      call_award:{subject:'main_contract',outcome:'disputed',at}},'held',null],
    [undated,'held',null,[{...task,site_id:'44',task_id:'another'}]],
    [undated,'held',null,[{...task,site_id:'44',task_id:'another',holds:['opt_out']}]],
  ]) {
    const prepared=await prepareDay(agent,preferences,{...checked,tasks:[row,...others]});
    let card;
    const receipt=await prepared.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.deepEqual(card.timing,{basis,day:expected,contact_authorised:false});
    assert.equal(card.task.due,row.due);
    assert.deepEqual(card.task.agreed_callback,row.callback);
    assert.doesNotMatch(JSON.stringify([requests,prepared,receipt]),/calendar_days|"quote_review":\{|internal_review|private-board|17849/);
  }
  for(const [config,read,basis] of [[scope,k=>k==='person'?person:quote,'no_policy'],
    [preferences,k=>k==='person'?person:null,'check_submission'],
    [preferences,k=>k==='person'?null:quote,'held']]) {
    const prepared=await prepareDay(agent,config,{...checked,tasks:[undated]});
    let shown;
    await prepared.reviewCall(0,read,c=>{shown=c;return true});
    assert.equal(shown.timing.basis,basis);
    assert.equal(shown.timing.day,null);
  }
});

const tenderGrant={workspace_id:alder,operator_id:scope.operator_id,role:'viewer',
  board_id:'private-board',site_id:'42',authorised:true};
const tenderRow={...tenderGrant,bidder_id:'private-1',package_id:'private-scope',invitation_id:'private-invite',
  bidder:'Private North',trade:'Steel',reference:'Revision A',
  status:'received',outcome:'unknown',day:'2026-11-09'};
const tenderNotice={...tenderGrant,company:'Private North',source:'client_notice',day:'2026-11-10'};
const tenders={...tenderGrant,checked_at:at,valid_until:checked.valid_until,award:tenderNotice,
  rows:[tenderRow,{...tenderRow,bidder_id:'private-2',bidder:'Private South',status:'submitted'}]};

test('a private board works without a CRM and only its presenter sees competing bidders',async t=>{
  const {agent,requests,projects}=await fixture(t,alder,undefined,local);
  projects[0].Package={awarded_to:'Listed contractor'};
  const day=await prepareDay(agent,{workspace_id:alder,role:'viewer',operator_id:scope.operator_id},
    {state:'not_configured'});
  requests.length=0;
  let shown;
  const receipt=await day.reviewTenders('42',tenders.board_id,()=>tenders,review=>{shown=review;return true});
  assert.deepEqual(receipt,{state:'review',contact_authorised:false});
  assert.deepEqual(requests.map(r=>r.name),['get_task_project_context','get_workspace_context']);
  assert.deepEqual(requests[0].arguments.site_ids,['42']);
  assert.equal(shown.listedAward,'Listed contractor');
  assert.equal(shown.main,'conflict');
  assert.equal(shown.award_name,null);
  assert.deepEqual(shown.award_follow_up,[]);
  assert.deepEqual(shown.rows.map(r=>[r.bidder,r.comparison,r.outcome]),[
    ['Private North','unresolved','unknown'],['Private South','unresolved','unknown']]);
  assert.doesNotMatch(JSON.stringify(shown),/workspace_id|operator_id|board_id|bidder_id|package_id|invitation_id|private-/);
  assert.doesNotMatch(JSON.stringify([requests,day,receipt]),/private-|Private North|Private South|Revision A/);
  await day.reviewTenders('42',tenders.board_id,()=>({...tenders,award:null}),review=>{shown=review;return true});
  assert.equal(shown.main,'recorded');
  assert.equal(shown.award,null);
  assert.equal(shown.award_follow_up[0].state,'check_invitation');
});

test('the private tender board checks prior quotes for the winner without sending the competing records',async t=>{
  const {agent,requests}=await fixture(t,alder,undefined,local);
  const day=await prepareDay(agent,{workspace_id:alder,role:'viewer',operator_id:scope.operator_id},
    {state:'not_configured'});
  requests.length=0;
  let shown;
  const read=rows=>day.reviewTenders('42',tenders.board_id,()=>({...tenders,rows}),review=>{shown=review;return true});
  const receipt=await read(tenders.rows);
  assert.deepEqual(receipt,{state:'review',contact_authorised:false});
  assert.deepEqual(shown.award_follow_up.map(r=>[r.trade,r.state]),[['Steel','submitted']]);
  const namesake={...tenderRow,bidder_id:'private-third',package_id:'private-other',invitation_id:'private-round'};
  await read([...tenders.rows,namesake]);
  assert.equal(shown.award_follow_up[0].state,'reconcile');
  assert.deepEqual(shown.rows.map(r=>r.outcome),['unknown','unknown','unknown']);
  assert.doesNotMatch(JSON.stringify(shown.award_follow_up),/private-|Private North|Private South|Revision A/);
  assert.doesNotMatch(JSON.stringify([requests,day,receipt]),/private-|Private North|Private South|Revision A|award_follow_up/);
});

test('private buying windows stay on the authorised bidder and never travel through agent requests',async t=>{
  const {agent,requests}=await fixture(t,alder,undefined,local);
  const day=await prepareDay(agent,{workspace_id:alder,role:'viewer',operator_id:scope.operator_id},
    {state:'not_configured'});
  const timing={return_by:'2026-11-16',buying:{basis:'buyer_report',from:'2027-Q3'},
    trade_start:{basis:'programme',quarter:'2027-Q4'}};
  const shown=[];
  const read=patch=>day.reviewTenders('42',tenders.board_id,()=>({...tenders,
    rows:[{...tenderRow,...timing,...patch},tenders.rows[1]]}),review=>{shown.push(review);return true});
  for(const patch of [{authorised:false},{workspace_id:birch},{buying:{...timing.buying,price:123}},
    {trade_start:{...timing.trade_start,board_id:'other'}},{buying:{...timing.buying,through:'2027-09-01'}}])
    assert.equal((await read(patch)).state,'unavailable');
  assert.equal(shown.length,0);
  const receipt=await read({});
  assert.deepEqual(receipt,{state:'review',contact_authorised:false});
  assert.equal(shown[0].rows[0].timing.buying_state,'upcoming');
  assert.equal(shown[0].rows[0].timing.return_state,'check_submission');
  assert.deepEqual(shown[0].rows[0].buying,timing.buying);
  assert.equal(shown[0].rows[1].timing,undefined);
  assert.doesNotMatch(JSON.stringify([day,requests,receipt]),/2027-Q3|2027-Q4|2026-11-16|buyer_report|Private North/);
});

test('private replacements require an identical invitation, bidder and package and stay off the transport',async t=>{
  const {agent,requests}=await fixture(t,alder,undefined,local);
  const day=await prepareDay(agent,{workspace_id:alder,role:'viewer',operator_id:scope.operator_id},
    {state:'not_configured'});
  requests.length=0;
  const old={...tenderRow,submitted_day:'2026-10-21',receipt_day:'2026-11-02'};
  const next={...tenderRow,reference:'Final issue',submitted_day:'2026-10-31',
    status:'submitted',replaces:old.reference};
  const seen=[];
  const read=patch=>day.reviewTenders('42',tenders.board_id,
    ()=>({...tenders,rows:[{...next,...patch},old]}),review=>{seen.push(review);return true});
  for(const patch of [{invitation_id:'other'},{bidder_id:'other'},{package_id:'other'},
    {replaces:'unknown'},{round:'second'},{submitted_day:'2026-11-10'},{receipt_day:'2026-11-07'}])
    assert.equal((await read(patch)).state,'unavailable');
  assert.equal(seen.length,0);
  const receipt=await read({});
  assert.deepEqual(receipt,{state:'review',contact_authorised:false});
  assert.equal(seen.length,1);
  assert.equal(seen[0].rows[0].revision_state,'replacement');
  assert.equal(seen[0].rows[1].replaced_by,'Final issue');
  assert.equal(seen[0].rows[1].late_receipt,true);
  assert.doesNotMatch(JSON.stringify(seen),/private-|invitation_id|bidder_id/);
  assert.doesNotMatch(JSON.stringify([requests,day,receipt]),/Final issue|Revision A|2026-10-31|private-/);
});

test('every tender and award requires an exact grant before presentation, including the same site at another contractor',async t=>{
  const {agent}=await fixture(t);
  const day=await prepareDay(agent,scope,checked);
  let presentations=0;
  const attempt=async read=>assert.deepEqual(
    await day.reviewTenders('42',tenders.board_id,read,()=>{presentations++;return true}),
    {state:'unavailable',contact_authorised:false});
  for (const change of [{workspace_id:birch},{operator_id:'other'},{role:'admin'},
    {site_id:'43'},{board_id:'another'},{authorised:false},{amount:123},{contact:'private'}]){
    await attempt(()=>({...tenders,...change}));
    await attempt(()=>({...tenders,award:{...tenderNotice,...change}}));
    await attempt(()=>({...tenders,rows:[tenderRow,{...tenders.rows[1],...change}]}));
  }
  const earlier='2026-11-09T10:00:00Z';
  await attempt(()=>({...tenders,checked_at:earlier}));
  await attempt(()=>({...tenders,checked_at:earlier,award:null,rows:[{...tenderRow,day:'2026-11-10'}]}));
  await attempt(()=>({...tenders,checked_at:'2026-11-11T09:00:00.000001Z'}));
  await attempt(()=>({...tenders,valid_until:now}));
  await attempt(()=>({...tenders,rows:[tenderRow,tenderRow]}));
  await attempt(()=>({...tenders,rows:[tenderRow,{...tenderRow,bidder:'Wrong bidder',reference:'Revision B'}]}));
  await attempt(()=>({...tenders,rows:[{...tenderRow,package_id:undefined}]}));
  await attempt(()=>{throw Error('private')});
  assert.equal(presentations,0);
  assert.equal((await day.reviewTenders('42',tenders.board_id,()=>tenders,()=>{throw Error('private')})).state,'unavailable');
  await assert.rejects(day.reviewTenders('42',tenders.board_id,()=>{
    t.mock.timers.tick(3600000);
    return {...tenders,valid_until:'2026-11-11T11:00:00Z'};
  },()=>{presentations++;return true}),/Discard/);
  assert.equal(presentations,0);
});

test('missing operator, ambiguous site, missing board, unknown site and role drift never open a private board',async t=>{
  const {agent}=await fixture(t);
  let changed=false,reads=0;
  const guarded={async callTool(request){
    const reply=await agent.callTool(request);
    if(changed && request.name==='get_workspace_context')
      reply.content[0].text=JSON.stringify({workspace_id:alder,role:'admin'});
    return reply;
  }};
  const bare=await prepareDay(agent,{workspace_id:alder,role:'viewer',order:scope.order},{state:'not_configured'});
  const day=await prepareDay(guarded,scope,checked);
  const read=()=>{reads++;return tenders};
  for(const [session,site,board] of [[bare,'42',tenders.board_id],[day,'042',tenders.board_id],
    [day,'42',null],[day,'42',''],[day,'404',tenders.board_id]]){
    assert.equal((await session.reviewTenders(site,board,read,()=>true)).state,'unavailable');
  }
  changed=true;
  await assert.rejects(day.reviewTenders('42',tenders.board_id,read,()=>true),/Discard/);
  assert.equal(reads,0);
});

function ownerEvidence(row, changes={}) {
  const {mailbox,...invitation}=row.invitation ?? {};
  return {
    state:'checked', ...binding,authorised:true,task_id:row.task_id,site_id:row.site_id,person_id:row.person_id,
    invitation:row.invitation ? invitation : null,
    checked_at:checked.checked_at,valid_until:checked.valid_until,
    conversation_id:'private-thread',owner_id:binding.operator_id,version:'private-version',handover:null,
    ...changes,
  };
}

test('project assignment stays separate on a private task and call including a different conversation owner',async t=>{
  const {agent,projects,requests}=await fixture(t);
  const contact=projects[0].Contact;
  for (const status of ['other','mine','verify','unknown']) {
    const stamp=['other','mine'].includes(status) ? at : null;
    contact.assignment=status==='unknown' ? undefined : {status,...(stamp && {trackingUpdatedAt:stamp})};
    contact.projectTasks='open';
    contact.projectTaskDay='2026-11-08';
    const row={...priced,conversation_owner:ownerEvidence(priced,{owner_id:'private-colleague'})};
    const day=await prepareDay(agent,scope,{...checked,tasks:[row]});
    const entry=day.sections[1].cards[0].tasks[0];
    const expected={status,tracking_updated_at:stamp};
    assert.deepEqual(entry.project_assignment,expected);
    assert.equal(entry.ownership.task,'mine');
    assert.equal(entry.ownership.conversation,'colleague');
    assert.equal(entry.reasons.includes('check_project_assignment'),['other','verify'].includes(status));
    entry.project_assignment.status='edited';
    day.morning.tasks.cards[0].project.tracking_assignee='edited';
    let shown;
    const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.deepEqual(shown.task.project_assignment,expected);
    assert.equal(shown.task.ownership.conversation,'colleague');
    assert.equal(shown.task.project_task_day,'2026-11-08');
    assert.equal(shown.task.due,task.due);
    assert.ok(shown.task.holds.includes('conversation_with_colleague'));
    assert.equal(receipt.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify([requests,receipt,shown.task]),/private-colleague|private-user|edited/);
    contact.assignment={status:status==='mine'?'other':'mine',trackingUpdatedAt:at};
    await assert.rejects(day.reviewCall(0,()=>assert.fail(),()=>assert.fail()),/Discard/);
  }
});

test('undated or future project assignments cannot claim the follow-up for the current user',async t=>{
  const {agent,projects}=await fixture(t);
  for (const status of ['mine','other']) for (const trackingUpdatedAt of [undefined,null,'bad','2026-11-11T10:00:00Z']) {
    projects[0].Contact.assignment={status,trackingUpdatedAt};
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...priced,conversation_owner:ownerEvidence(priced)}]});
    const [entry]=day.sections[1].cards[0].tasks;
    assert.deepEqual(entry.project_assignment,{status:'verify',tracking_updated_at:null});
    assert.equal(entry.ownership.conversation,'mine');
    assert.ok(entry.reasons.includes('check_project_assignment'));
    assert.equal(day.morning.review.new_without_contact.register_total,1);
    assert.deepEqual(day.morning.review.new_without_contact.research.map(row=>row.site_id),['44']);
  }
});

test('project assignment must agree across project tasks, daily reviews and project search',async t=>{
  const {agent,projects}=await fixture(t,alder,{status:'mine',trackingUpdatedAt:at});
  Object.assign(projects[0].Contact,{projectTasks:'open',projectTaskDay:'2026-11-09'});
  for (const section of ['daily_review','project_task_checks','search_projects']) {
    const client={async callTool(request) {
      const result=await agent.callTool(request);
      if(request.name===(section==='search_projects'?section:'get_bd_brief')) {
        const data=JSON.parse(result.content[0].text);
        const rows=section==='search_projects'?data.projects:data[section].examples;
        const row=rows.find(p=>p.site_id==='42');
        assert.equal(row.tracking_assignee,'mine');
        row.tracking_assignee='unknown';
        row.tracking_updated_at=null;
        result.content[0].text=JSON.stringify(data);
      }
      return result;
    }};
    const session=await openWorkspaceSession(client,alder);
    await session.taskCards(['42']);
    if (section==='search_projects') await assert.rejects(session.read(section,{contact:'project_tasks'}),/Discard/);
    else await assert.rejects(session.morningReview(['42']),/Discard/);
    await assert.rejects(session.taskCards(['42']),/Discard/);
  }
});

test('a visible project with a disputed reference stays unlinked on repeated task reads',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].Contact={group:'review',referenceConflict:true,label:'Check project reference'};
  const session=await openWorkspaceSession(agent,alder);
  const first=await session.taskCards(['42']);
  assert.equal(first.cards[0].matched,false);
  const brief=await session.read('get_bd_brief');
  assert.ok(brief.review.examples.some(p=>p.site_id==='42'));
  assert.deepEqual(await session.taskCards(['42']),first);
  const changed=await openWorkspaceSession({async callTool(request){
    const result=await agent.callTool(request);
    if(request.name==='get_task_project_context' && request.arguments.task_context_digest){
      const data=JSON.parse(result.content[0].text);
      data.results[0]={matched:false,site_id:'44'};
      result.content[0].text=JSON.stringify(data);
    }
    return result;
  }},alder);
  await changed.taskCards(['44']);
  await assert.rejects(changed.read('get_task_project_context',{site_ids:['44']}),/Discard/);
});

test('an older workspace without assignment fields keeps an explicit check on the private task',async t=>{
  const {agent}=await fixture(t);
  const legacy={async callTool(request){
    const result=await agent.callTool(request);
    const omit=['tracking_assignee','tracking_updated_at','assignment_hold'];
    result.content[0].text=JSON.stringify(JSON.parse(result.content[0].text),(key,value)=>omit.includes(key)?undefined:value);
    return result;
  }};
  const day=await prepareDay(legacy,scope,{...checked,tasks:[{...priced,conversation_owner:ownerEvidence(priced)}]});
  const task=day.sections[1].cards[0].tasks[0];
  assert.deepEqual(task.project_assignment,{status:'verify',tracking_updated_at:null});
  assert.ok(task.reasons.includes('check_project_assignment'));
});

test('inconsistent project assignments stop a private read before opening contact records',async t=>{
  const {agent}=await fixture(t,alder,{status:'other',trackingUpdatedAt:at});
  for (const patch of [
    {tracking_assignee:'mine'},{tracking_assignee:'private-name'},
    {assignment_hold:null},{tracking_updated_at:'2030-01-01T00:00:00Z'},
    {tracking_assignee:'mine',assignment_hold:null},
    {tracking_updated_at:'2026-11-11T08:30:00Z'},
    {project_task_check:'verify',project_task_day:'2026-11-11'},
    {project_task_check:'open',project_task_day:'2026-11-05'},
  ]) {
    let reads=0;
    const client={async callTool(request){
      const result=await agent.callTool(request);
      if(request.name==='get_task_project_context' && ++reads===2){
        const body=JSON.parse(result.content[0].text);
        Object.assign(body.results[0],patch);
        result.content[0].text=JSON.stringify(body);
      }
      return result;
    }};
    const day=await prepareDay(client,scope,{...checked,tasks:[priced]});
    await assert.rejects(day.reviewCall(0,()=>assert.fail('unexpected private read'),()=>assert.fail()),/Discard/);
    assert.equal(reads,2);
  }
});

test('a task assignment cannot establish conversation ownership or clear a pending transfer',async t=>{
  const {agent,requests}=await fixture(t);
  const mine=scope.operator_id, other='private-colleague';
  const handover={from_id:other,to_id:mine,base_version:'private-original',
    requested_at:'2026-11-11T07:30:00.000002Z',
    accepted:{by_id:mine,at,version:'private-version'}};
  const transferred=ownerEvidence(priced,{handover});
  for (const [conversation_owner,conversation,status,reason] of [
    [undefined,'unknown','unknown','check_conversation_owner'],
    ...['denied','stale','unavailable','not_configured'].map(state=>[{state},state,'unknown','check_conversation_owner']),
    [ownerEvidence(priced,{owner_id:null}),'unknown','none','check_conversation_owner'],
    [ownerEvidence(priced,{owner_id:other}),'colleague','none','conversation_with_colleague'],
    [ownerEvidence(priced,{owner_id:other,version:handover.base_version,handover:{...handover,accepted:null}}),
      'colleague','pending','await_handover'],
    [ownerEvidence(priced,{handover:{...handover,from_id:mine,to_id:other,accepted:null},version:handover.base_version}),
      'mine','pending','await_handover'],
    ...[{...transferred,owner_id:other},{...transferred,version:'private-changed'},
      {...transferred,handover:{...handover,from_id:mine}},
      {...transferred,handover:{...handover,base_version:transferred.version}},
      {...transferred,handover:{...handover,accepted:null}},
      ...[{at:'2026-11-11T07:30:00.000001Z'},{by_id:other}].map(change=>(
        {...transferred,handover:{...handover,accepted:{...handover.accepted,...change}}}))
    ].map(v=>[v,'disputed','check','resolve_conversation_owner']),
    [transferred,'mine','accepted',null],
  ]) {
    const day=await prepareDay(agent,{...scope,quote_review:{workspace_id:alder,calendar_days:7}},
      {...checked,tasks:[{...priced,due:null,conversation_owner}]});
    const [group]=day.sections[1].cards;
    assert.deepEqual(group.tasks[0].ownership,{task:'mine',conversation,handover:status,check:reason});
    assert.deepEqual(group.holds,reason ? [reason] : []);
    group.holds.length=0;
    let shown;
    const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.equal(shown.timing.basis,reason?'held':'internal_review');
    assert.equal(receipt.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify([day,requests,receipt,shown.task]),/private-/);
  }
});

test('wrong or expired ownership evidence stops before task site IDs reach the agent',async t=>{
  const {agent,requests}=await fixture(t);
  const evidence=ownerEvidence(priced);
  for (const changed of [{workspace_id:birch},{operator_id:'other'},{provider_workspace_id:'other'},
    {task_id:'other'},{person_id:'other'},{site_id:'site42'},{authorised:false},
    {invitation:{...evidence.invitation,bidder_id:'other'}},{invitation:null},
    {valid_until:'2026-11-11T09:59:59.999999Z'},{checked_at:'2026-11-11T07:59:59.999999Z'},
    {handover:{from_id:'previous',to_id:scope.operator_id,requested_at:at,base_version:'old',
      accepted:{by_id:scope.operator_id,at:'2026-11-11T08:00:00.000001Z',version:evidence.version}}},
  ]) {
    await assert.rejects(prepareDay(agent,scope,{...checked,tasks:[{...priced,conversation_owner:{...evidence,...changed}}]}),
      /Cannot verify/);
  }
  assert.deepEqual(requests,[]);
});

test('conflicting owner claims hold every linked task but preserve unrelated buyers and promised dates',async t=>{
  const {agent}=await fixture(t);
  const next={...task,task_id:'private-next',site_id:'44'};
  const independent={...task,person_id:'private-third',task_id:'private-last',site_id:'44'};
  const day=await prepareDay(agent,scope,{...checked,tasks:[
    {...priced,conversation_owner:ownerEvidence(priced),callback:{day:'2027-01-27'},holds:['opt_out']},
    {...next,conversation_owner:ownerEvidence(next,{owner_id:'private-other'})},
    {...independent,conversation_owner:ownerEvidence(independent,{conversation_id:'private-second'})},
  ]});
  const [group,other]=day.sections[1].cards;
  assert.deepEqual(group.tasks.map(row=>row.ownership.conversation),['disputed','disputed']);
  assert.deepEqual(group.holds,['opt_out','wait_for_callback','resolve_conversation_owner','coordinate_buyer_callback']);
  assert.deepEqual(other.holds,[]);
  let shown;
  await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
  assert.deepEqual(shown.timing,{basis:'callback',day:'2027-01-27',contact_authorised:false});
  assert.deepEqual(shown.task.holds,group.holds);
});

test('private history counts only unanswered native attempts since the most recent verified conversation',async t=>{
  const {agent,requests}=await fixture(t);
  const event=(id,at,outcome)=>({...phone,event_id:'private-e'+id,record_id:'private-r'+id,at,outcome});
  const missed=event(1,'2026-11-10T06:01:01.000003Z','no_answer');
  const spoke=event(2,'2026-11-10T06:01:01.000002Z','spoke');
  const day=await prepareDay(agent,scope,{...checked,tasks:[priced],call_records:[
    missed,spoke,missed,event(3,at,'voicemail'),event(4,'2026-11-10T06:01:01.000001Z','no_answer'),
    {...archive,outcome:'spoke',at},
  ]});
  const [row]=day.sections[1].cards[0].tasks;
  assert.deepEqual(row.latest_conversation,{at:spoke.at,outcome:'spoke'});
  assert.equal(row.unanswered_since,2);
  assert.deepEqual(row.call_history.calls.map(c=>c.outcome),['voicemail','no_answer','spoke','no_answer']);
  assert.deepEqual(row.call_history.imported,[{at,outcome:'spoke'}]);
  row.call_history.calls.length=0;
  let detail;
  const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{detail=c;return true});
  assert.equal(detail.task.call_history.calls.length,4);
  assert.equal(detail.task.unanswered_since,2);
  assert.doesNotMatch(JSON.stringify([receipt,requests]),/voicemail|no_answer|private-|spoke/);
});

test('omitted, denied and checked empty call histories stay distinct from imported activity',async t=>{
  const {agent}=await fixture(t);
  for(const [state,evidence,expected,attempts] of [
    ['checked',{},undefined,null],['checked',{call_records:[]},[],0],
    ['denied',{call_records:[{...archive,outcome:'spoke'}]},null,null],
    ['checked',{call_records:[archive]},[],0],
  ]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...priced,current_calls:state}],...evidence});
    const [row]=day.sections[1].cards[0].tasks;
    assert.deepEqual(row.call_history?.calls,expected);
    assert.equal(row.unanswered_since,attempts);
    assert.equal(row.latest_conversation,null);
    if(state==='denied') assert.ok(row.reasons.includes('check_current_calls'));
  }
});

// A stopped buyer can still have authorised projects. Request identity
// explicitly so the reader can exclude direct numbers at source.
const projectScope={...scope,call_fields:{person:'with_number',submission:'with_price'}};
function projectReader(kind,fields) {
  if (kind==='submission') return quote;
  const {direct_number,...identity}=person;
  return fields==='identity'?{...identity,direct_number_access:'withheld'}:person;
}

test('private buyer projects require exact verified scope, group aliases and never expose competing task data',async t=>{
  const {agent,requests,projects}=await fixture(t);
  projects[1].SiteClosed=true;
  projects[2].Package={quote_status:'Returned',priced_for:'Private competing quote'};
  projects[3].SiteClosed=null;
  const other=(index,site_id,invitation=invite,person_id=task.person_id)=>({
    ...task,task_id:'private-other'+index,site_id,person_id,invitation,
  });
  const day=await prepareDay(agent,projectScope,{...checked,tasks:[
    {...priced,site_id:'site42'},other(1,'44'),other(2,'site44'),other(3,'43'),other(4,'45'),
    other(5,'42'),other(6,'44',{...invite,bidder_id:'rival'}),other(7,'44',{...invite,board_id:'rival'}),
    other(8,'44',invite,'other-person'),other(9,'99'),{...task,site_id:'44',task_id:'private-other10'},
  ]});
  day.morning.tasks.cards[1].project.project='Unexpected edit';
  let detail;
  const show=c=>{detail=c;return true};
  const receipt=await day.reviewCall(0,projectReader,show);
  assert.equal(detail.number_hold,'do_not_contact');
  assert.equal(detail.buyer.direct_number_access,'withheld');
  assert.deepEqual(detail.buyer_projects,[
    {site_id:'44',project:'Alder job 44',status:'open',task_indices:[1,2],review_required:true},
    {site_id:'43',project:'Alder job 43',status:'closed',task_indices:[3],review_required:true},
    {site_id:'45',project:'Alder job 45',status:'check',task_indices:[4],review_required:true},
  ]);
  assert.doesNotMatch(JSON.stringify(detail.buyer_projects),/Private|rival|Returned|receipt|price/);
  assert.doesNotMatch(JSON.stringify([requests,receipt]),/Alder job 44|other-person|private-/);
  await day.reviewCall(0,k=>k==='person'?null:quote,show);
  assert.equal(detail.buyer_projects,null);
  projects[2].SiteClosed=true;
  await assert.rejects(day.reviewCall(0,()=>assert.fail(),()=>assert.fail()),/Discard/);
});

test('closed project cannot clear the private review or trigger an interval by appearing current',async t=>{
  const {agent,projects}=await fixture(t);
  projects[0].SiteClosed=true;
  const day=await prepareDay(agent,{...scope,quote_review:{workspace_id:alder,calendar_days:2}},
    {...checked,tasks:[{...priced,due:null,conversation_owner:ownerEvidence(priced)}]});
  assert.deepEqual(day.sections[1].cards[0].holds,['check_sitefinder_hold']);
  let shown;
  await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
  assert.equal(shown.timing.basis,'held');
});

test('a held secondary task changes review needs without changing the open project or revealing its reason',async t=>{
  const {agent}=await fixture(t);
  const secondary={...task,task_id:'other',site_id:'44',invitation:invite};
  const verified={...secondary,conversation_owner:ownerEvidence(secondary)};
  const sibling={...secondary,task_id:'sibling',holds:['opt_out']};
  for (const extra of [[],[sibling]]) {
    const day=await prepareDay(agent,projectScope,{...checked,tasks:[priced,verified,...extra]});
    let detail;
    await day.reviewCall(0,projectReader,c=>{detail=c;return true});
    assert.equal(detail.buyer.direct_number,extra.length?null:person.direct_number);
    const jobs=detail.buyer_projects;
    assert.equal(jobs.length,1);
    assert.equal(jobs[0].status,'open');
    assert.equal(jobs[0].review_required,extra.length>0);
    assert.doesNotMatch(JSON.stringify(jobs),/opt_out|other|sibling/);
  }
});

test('a legacy task response without a site status leaves a hold, even without a site check flag',async t=>{
  const {agent}=await fixture(t);
  const legacy={async callTool(request){
    const result=await agent.callTool(request);
    if (request.name==='get_task_project_context') {
      const data=JSON.parse(result.content[0].text);
      assert.equal(data.results[0].site_check_needed,false);
      delete data.results[0].site_status;
      result.content[0].text=JSON.stringify(data);
    }
    return result;
  }};
  const day=await prepareDay(legacy,scope,{...checked,tasks:[{...priced,conversation_owner:ownerEvidence(priced)}]});
  assert.deepEqual(day.sections[1].cards[0].holds,['check_sitefinder_hold']);
});

const stageFact={subject:'main_contract',outcome:'won',at:'2026-11-09T10:00:00Z'};
const statusFact={subject:'main_contract',outcome:'expected',at:'2026-11-10T08:00:00Z'};
const latestStatement={record_id:phone.record_id,subject:'main_contract',outcome:'disputed'};
function dealFor(row,change={}) {
  const {mailbox,...invitation}=row.invitation ?? {};
  return {
    state:'checked', ...binding,authorised:true,task_id:row.task_id,site_id:row.site_id,person_id:row.person_id,
    invitation:row.invitation ? invitation : null,
    checked_at:at,valid_until:checked.valid_until,deal_id:'private-deal',version:'private-version',
    project_stage:stageFact,project_status:statusFact,latest_statement:latestStatement,...change,
  };
}
test('separate dated stage, status and phone statement remain visible beside a disputed appointment and callback',async t=>{
  const {agent,requests}=await fixture(t);
  const row={...priced,deal:dealFor(priced),callback:{window:'late January'},holds:['bounce','leaver']};
  const other={...task,task_id:'private-second',site_id:'44',holds:['bounce']};
  const day=await prepareDay(agent,scope,{...checked,tasks:[row,other],call_records:[phone,phone,archive]});
  const [group]=day.sections[1].cards;
  const comparison=group.tasks[0].deal_review;
  assert.deepEqual(comparison.evidence,[
    {source:'project_stage',...stageFact},{source:'project_status',...statusFact},
    {source:'phone_call',at,subject:'main_contract',outcome:'disputed'},
  ]);
  assert.deepEqual(comparison.conflicts,['main_contract']);
  assert.equal(comparison.call_comparison,'linked');
  assert.equal(comparison.package_decision_reported,false);
  assert.deepEqual(group.to_check.map(item=>item.reason),group.holds);
  assert.deepEqual(group.to_check.find(c=>c.reason==='bounce').task_indices,[0,1]);
  assert.match(group.to_check.find(c=>c.reason==='leaver').verification,/employment/);
  assert.match(group.to_check.find(c=>c.reason==='resolve_award_evidence').verification,/written/);
  assert.match(group.to_check.find(c=>c.reason==='check_conversation_owner').verification,/owns/);
  group.to_check.length=0;
  comparison.evidence.length=0;
  let card;
  const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
  assert.equal(card.task.deal_review.evidence.length,3);
  assert.equal(card.task.to_check.length,group.holds.length);
  assert.deepEqual(card.task.agreed_callback,row.callback);
  assert.equal(card.timing.basis,'confirm_window');
  assert.equal(card.task.due,row.due);
  assert.doesNotMatch(JSON.stringify([requests,receipt]),/project_stage|project_status|disputed|late January|private-/);
  assert.doesNotMatch(JSON.stringify([day,card.task]),/private-|record_id|quote-a|invitation-a/);
});

test('a main appointment never implies a package result and unknown evidence cannot count as agreement',async t=>{
  const {agent}=await fixture(t);
  const prepared={...priced,conversation_owner:ownerEvidence(priced),due:null};
  const prefs={...scope,quote_review:{workspace_id:alder,calendar_days:7}};
  for (const [deal,holds,missing,timing] of [
    [dealFor(priced,{latest_statement:null,project_status:{...statusFact,subject:'our_package',outcome:'lost'}}),
      ['check_package_decision'],[],'held'],
    [dealFor(priced,{latest_statement:null,project_stage:{state:'denied'}}),
      ['check_deal_fields'],['project_stage'],'held'],
    [dealFor(priced,{latest_statement:null,project_status:{...statusFact,outcome:'unknown'}}),
      ['check_deal_fields'],['project_status'],'held'],
    [{state:'stale'},['check_deal_fields'],['project_stage','project_status'],'held'],
    [dealFor(priced,{latest_statement:null,project_status:{...statusFact,subject:'our_package'}}),
      [],[],'internal_review'],
  ]) {
    const day=await prepareDay(agent,prefs,{...checked,tasks:[{...prepared,deal}],call_records:[]});
    const [group]=day.sections[1].cards;
    assert.deepEqual(group.holds,holds);
    const comparison=group.tasks[0].deal_review;
    assert.deepEqual(comparison.conflicts,[]);
    assert.deepEqual(comparison.missing,missing);
    assert.equal(comparison.call_comparison,deal.state==='checked'?'no_statement':'unavailable');
    let details;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{details=c;return true});
    assert.equal(details.timing.basis,timing);
    assert.equal(details.contact_authorised,false);
  }
});

test('incorrect deal binding, stale revisions, ambiguous and superseded call evidence fail before any agent read',async t=>{
  const {agent,requests}=await fixture(t);
  const deal=dealFor(priced);
  const row={...priced,deal};
  const second={...priced,task_id:'private-other'};
  const rival={...second,invitation:{...invite,bidder_id:'private-rival'}};
  const prior={...phone,at:'2026-11-11T07:59:59.999999Z'};
  const newer={...phone,event_id:'private-later',record_id:'private-other',outcome:'spoke'};
  for(const change of [
    {operator_id:'different'},{provider_workspace_id:'other'},{workspace_id:birch},{authorised:false},
    {task_id:'different'},{person_id:'different'},{site_id:'44'},{invitation:{...deal.invitation,package_id:'other'}},
    {invitation:{...deal.invitation,bidder_id:'other'}},{invitation:null},{checked_at:'2026-11-11T07:59:59.999999Z'},
    {valid_until:now},{project_stage:{...stageFact,at:'2026-11-11T08:00:00.000001Z'}},
    {project_status:{...statusFact,price:42}},{latest_statement:{...latestStatement,record_id:'wrong'}},
  ]) await assert.rejects(prepareDay(agent,scope,{...checked,tasks:[{...row,deal:{...deal,...change}}],call_records:[phone]}),/Discard/);
  for (const call_records of [[],[archive],[{...phone,outcome:'no_answer'}],[prior,newer],[phone,newer]])
    await assert.rejects(prepareDay(agent,scope,{...checked,tasks:[row],call_records}),/Discard/);
  for (const tasks of [[{...row,crm_award:stageFact}],[{...row,call_award:statusFact}],
    [row,{...rival,deal:dealFor(rival,{latest_statement:null})}],
    [row,{...second,deal:dealFor(second,{version:'other',latest_statement:null})}],
    [row,{...second,deal:dealFor(second,{project_stage:statusFact,latest_statement:null})}]])
    await assert.rejects(prepareDay(agent,scope,{...checked,tasks,call_records:[phone]}),/Discard/);
  assert.deepEqual(requests,[]);
});

test('a checked deal without current call coverage or verified package scope still needs internal review',async t=>{
  const {agent}=await fixture(t);
  const deal=dealFor(task,{latest_statement:null,project_status:{...statusFact,subject:'our_package'}});
  const day=await prepareDay(agent,scope,{...checked,tasks:[{...task,deal,conversation_owner:ownerEvidence(task)}]});
  const [group]=day.sections[1].cards;
  assert.deepEqual(group.holds,['check_current_calls','check_deal_scope']);
  assert.equal(group.tasks[0].deal_review.call_comparison,'unavailable');
  assert.match(group.to_check[1].verification,/bidder and package/);
});

const missed={workspace_id:alder,retry_days:2,review_after:2,review_days:21,consider_email:true};
const followUp={...binding,state:'checked',authorised:true,task_id:priced.task_id,
  site_id:priced.site_id,person_id:priced.person_id,invitation:ownerEvidence(priced).invitation,
  checked_at:at,valid_until:checked.valid_until,complete:true,replies:'clear',team:'clear'};
const openTask={...priced,due:null,conversation_owner:ownerEvidence(priced),follow_up_checks:followUp};
const attempt={...phone,at:'2026-11-10T07:01:00Z',outcome:'no_answer',direction:'outgoing'};
const message={...attempt,at,outcome:'voicemail',event_id:'second',record_id:'second'};

test('simultaneous native calls do not choose an outcome by input order or erase a promise',async t=>{
  const {agent,requests}=await fixture(t);
  const promise={day:'2026-11-16'};
  const spoke={...message,at:'2026-11-11T09:00:00+01:00',outcome:'spoke'};
  for(const records of [[phone,spoke],[spoke,phone]]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...openTask,callback:promise}],
      call_records:[...records,phone,archive]});
    const [group]=day.sections[1].cards;
    const [row]=group.tasks;
    assert.equal(row.latest_conversation,null);
    assert.equal(row.unanswered_since,null);
    assert.equal(row.call_history.calls.length,2);
    assert.equal(row.call_history.imported.length,1);
    assert.equal(group.to_check.filter(c=>c.reason==='check_call_order').length,1);
    assert.ok(group.holds.includes('wait_for_callback'));
    let card;
    await day.reviewCall(0,key=>key==='person'?person:quote,value=>{card=value;return true});
    assert.deepEqual(card.timing,{basis:'callback',day:promise.day,contact_authorised:false});
    assert.ok(card.task.holds.includes('check_call_order'));
  }
  assert.doesNotMatch(JSON.stringify(requests),/spoke|callback_agreed|check_call_order|private-/);
});

test('unresolved call order stops default reminders even without a missed call policy',async t=>{
  const {agent}=await fixture(t);
  const early={...attempt,at:'2026-11-10T07:00:00Z',outcome:'spoke',record_id:'early',event_id:'early'};
  const later={...early,at};
  const tied={...message,at:attempt.at};
  for(const [records,latest,count,hold] of [
    [[attempt,tied],null,null,true],
    [[early,attempt,tied],early.at,null,true],
    [[attempt,tied,later],at,0,false],
    [[attempt,{...tied,outcome:'spoke'}],null,null,true],
    [[early,attempt,attempt],early.at,1,false],
  ]){
    const day=await prepareDay(agent,{...scope,quote_review:{workspace_id:alder,calendar_days:7}},
      {...checked,tasks:[openTask],call_records:records});
    const [row]=day.sections[1].cards[0].tasks;
    assert.equal(row.latest_conversation?.at ?? null,latest);
    assert.equal(row.unanswered_since,count);
    assert.equal(row.reasons.includes('check_call_order'),hold);
    if(hold){
      let card;
      await day.reviewCall(0,key=>key==='person'?person:quote,value=>{card=value;return true});
      assert.deepEqual(card.timing,{basis:'check_activity',day:null,contact_authorised:false});
    }
  }
});

test('private missed-call review uses a single verified attempt run for this revision and person',async t=>{
  // Keep timing checks independent of whether a call-order hold already exists.
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const config={...scope,missed_call_review:missed,quote_review:{workspace_id:alder,calendar_days:7}};
  async function inspect(records,row=openTask,policy=missed,others=[]) {
    const day=await prepareDay(agent,{...config,missed_call_review:policy},
      {...checked,tasks:[row,...others],call_records:records});
    let privateCard;
    const receipt=await day.reviewCall(0,key=>key==='person'?person:quote,c=>{privateCard=c;return true});
    if(plan.focus.channels){
      assert.deepEqual(day.channel_review,{...plan.focus.channels,contact_authorised:false});
      assert.deepEqual(privateCard.channel_review,day.channel_review);
    }
    assert.equal(receipt.contact_authorised,false);
    assert.equal(privateCard.timing.contact_authorised,false);
    assert.doesNotMatch(JSON.stringify([requests,day,receipt]),
      /review_days|retry_days|consider_email|retry_review|team_review|private-|outgoing|follow_up_checks/);
    return privateCard.timing;
  }
  const one={basis:'retry_review',day:'2026-11-12',attempts:1,consider_email_for_approval:false,contact_authorised:false};
  assert.deepEqual(await inspect([archive,attempt,attempt]),one);
  const later={...one,basis:'team_review',day:'2026-12-02',attempts:2,consider_email_for_approval:true};
  assert.deepEqual(await inspect([message,attempt]),later);
  const channels={phone:'manager_review',personal_email:'disabled',campaign:'unknown'};
  plan.focus={...plan.focus,channels};
  assert.deepEqual(await inspect([message,attempt]),{...later,consider_email_for_approval:false});
  for (const phone of ['unknown','disabled']) {
    plan.focus={...plan.focus,channels:{...channels,phone}};
    assert.deepEqual(await inspect([attempt]),{basis:phone==='disabled'?'calls_disabled':'check_channels',
      day:null,contact_authorised:false});
    assert.equal((await inspect([attempt],{...openTask,due:'2026-11-15'})).basis,'existing_task');
  }
  plan.focus={...fit,crm:'external',mail:'external'};
  assert.deepEqual(await inspect([message,attempt],openTask,{...missed,review_days:10,consider_email:false}),
    {...later,day:'2026-11-21',consider_email_for_approval:false});
  assert.deepEqual(await inspect([{...message,at:'2026-11-02T07:59:59Z'},attempt]),one);
  assert.deepEqual(await inspect([{...message,at:'2026-11-09T09:00:00Z',outcome:'spoke'},attempt]),one);
  for (const records of [[],[archive],[{...message,outcome:'spoke'},attempt]])
    assert.equal((await inspect(records)).basis,'internal_review');
  for (const records of [undefined,[{...attempt,direction:undefined}],[{...message,direction:'incoming'}],
    [attempt,{...message,at:attempt.at}],[{...attempt,outcome:'unknown'}],[{...attempt,at:quote.submitted_at}]])
    assert.equal((await inspect(records)).basis,'check_activity');
  for (const [changes,basis] of [
    [{callback:{day:'2027-01-21'}},'callback'],[{callback:{window:'after Christmas'}},'confirm_window'],
    [{due:'2026-11-30'},'existing_task'],[{owner_id:null},'held'],[{holds:['bounce']},'held'],
    [{follow_up_checks:undefined},'check_activity'],[{follow_up_checks:{state:'denied'}},'held'],
    ...[{replies:'received'},{team:'active'},{complete:false},{replies:'unknown'}]
      .map(patch=>[{follow_up_checks:{...followUp,...patch}},'held']),
  ]) assert.equal((await inspect([attempt,message],{...openTask,...changes})).basis,basis);
  assert.equal((await inspect([attempt],openTask,missed,[{...task,task_id:'related',site_id:'44'}])).basis,'held');
  for(const mail of ['unknown','not_configured']){
    plan.focus={...plan.focus,mail};
    assert.deepEqual(await inspect([message,attempt]),{...later,consider_email_for_approval:false});
  }
});

test('missed-call rules and coverage must match the task before any workspace read',async t=>{
  const {agent,requests}=await fixture(t);
  for (const patch of [{workspace_id:birch},{retry_days:0},{review_after:1.5},{review_days:-1},{draft:true}])
    await assert.rejects(prepareDay(agent,{...scope,missed_call_review:{...missed,...patch}},checked),/Discard/);
  for (const patch of [{workspace_id:birch},{operator_id:'other'},{provider_workspace_id:'other'},
    {task_id:'other'},{site_id:'43'},{person_id:'other'},{invitation:null},{authorised:false},
    {checked_at:now},{valid_until:now},{invitation:{...followUp.invitation,bidder_id:'other'}}])
    await assert.rejects(prepareDay(agent,scope,{...checked,tasks:[
      {...openTask,follow_up_checks:{...followUp,...patch}}]}),/Discard/);
  await assert.rejects(prepareDay(agent,scope,{...checked,call_records:[attempt,{...attempt,direction:'incoming'}]}),/Discard/);
  assert.deepEqual(requests,[]);
});

test('reconcile exact follow-ups without selecting a competing promise or combining other invitations',async t=>{
  const {agent,requests}=await fixture(t);
  const another=(id,changes={})=>({...priced,task_id:'private-'+id,site_id:'site42',...changes});
  const first={...priced,callback:{day:'2027-01-27'}};
  const other={...invite,bidder_id:'private-rival'};
  const tasks=[
    first,another('different-bidder',{invitation:other}),
    another('next',{owner_id:'private-colleague',callback:{window:'late January'}}),
    another('another-round',{invitation:{...invite,invitation_id:'private-round'}}),
    another('different-board',{invitation:{...invite,board_id:'private-board-2'}}),
    another('another-package',{invitation:{...invite,package_id:'private-trade'}}),
    another('second-task',{invitation:other}),
    another('other-site',{site_id:'44'}),another('other-person',{person_id:'private-another'}),
    another('unlinked',{invitation:{...invite,board_id:null}}),
    another('unmatched',{site_id:'999'}),another('same-unmatched',{site_id:'999'}),
  ];
  const day=await prepareDay(agent,scope,{...checked,tasks});
  const [group,independent]=day.sections[1].cards;
  const checks=g=>g.to_check.filter(item=>/follow_up|reconcile_callbacks/.test(item.reason));
  assert.deepEqual([0,2].map(i=>day.sections[1].date_review[i].callback),['check','check']);
  assert.deepEqual(checks(group).map(item=>[item.reason,item.task_indices]),[
    ['reconcile_callbacks',[0,2]],['compare_follow_ups',[1,6]],['verify_follow_up_scope',[9]],
  ]);
  assert.deepEqual(checks(independent),[]);
  const coordination=g=>g.to_check.filter(c=>c.reason==='coordinate_buyers').map(c=>c.task_indices);
  assert.deepEqual(coordination(group),[[0,2]]);
  assert.deepEqual(coordination(independent),[[8]]);
  assert.ok(!independent.holds.includes('reconcile_callbacks'));
  assert.ok(group.holds.includes('colleague_handling'));
  assert.deepEqual(group.tasks[0].agreed_callback,first.callback);
  assert.deepEqual(group.tasks[2].agreed_callback,{window:'late January'});
  for (const i of [0,2]) {
    assert.equal(group.tasks[i].callback_check.state,'conflict');
    assert.equal(group.tasks[i].callback_check.task_vs_callback,null);
    assert.equal(group.tasks[i].callback_check.contact_authorised,false);
  }
  assert.deepEqual(group.tasks.map(r=>r.task_index),[0,1,2,3,4,5,6,7,9,10,11]);
  assert.doesNotMatch(JSON.stringify([group,requests]),/private-|bidder-a|invitation-a|package-a|quote-a/);
  group.to_check.length=0;
  group.tasks[0].agreed_callback.day='2026-01-01';
  let card;
  const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
  assert.deepEqual(card.timing,{basis:'check_callback',day:null,contact_authorised:false});
  assert.deepEqual(card.task.agreed_callback,{day:'2027-01-27'});
  assert.deepEqual(checks(card.task)[0].task_indices,[0,2]);
  assert.doesNotMatch(JSON.stringify([receipt,requests]),/private-|2027-01|late January/);
});

test('another contact on one invitation suspends retry advice without sharing their history or promises',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const config={...scope,missed_call_review:missed,quote_review:{workspace_id:alder,calendar_days:7}};
  const other={...priced,task_id:'other-task',person_id:'other-buyer',owner_id:'colleague',
    site_id:'site42',callback:{day:'2027-01-24'},holds:['opt_out']};
  for (const records of [[],[attempt],[attempt,message]]) {
    for (const tasks of [[openTask,other],[other,openTask]]) {
      const day=await prepareDay(agent,config,{...checked,tasks,call_records:records});
      const index=tasks.indexOf(openTask);
      const groups=day.sections[1].cards;
      assert.equal(groups.length,2);
      const mine=groups[index], theirs=groups[1-index];
      assert.deepEqual(mine.holds,['coordinate_buyers']);
      mine.holds.length=0;
      let card;
      const receipt=await day.reviewCall(index,k=>k==='person'?person:quote,c=>{card=c;return true});
      assert.deepEqual(card.timing,{basis:'held',day:null,contact_authorised:false});
      assert.deepEqual(card.task.holds,['coordinate_buyers']);
      assert.deepEqual(card.task.related_task_indices,[]);
      assert.deepEqual(card.task.to_check.map(c=>c.task_indices),[[index]]);
      assert.ok(theirs.holds.includes('coordinate_buyers'));
      assert.ok(theirs.holds.includes('opt_out'));
      assert.deepEqual(theirs.tasks[0].agreed_callback,other.callback);
      assert.equal(theirs.tasks[0].callback_check.state,'future');
      assert.doesNotMatch(JSON.stringify([card,mine]),/2027-01-24|opt_out|other-buyer|colleague/);
      assert.doesNotMatch(JSON.stringify([requests,receipt]),/coordinate_buyers|other-task|other-buyer|private-|opt_out|2027-01/);
    }
  }
});

test('invitation coordination requires a verified site and full tender key within one account',async t=>{
  const {agent,requests}=await fixture(t);
  const other={...priced,task_id:'other-task',person_id:'other-buyer'};
  const prepare=tasks=>prepareDay(agent,scope,{...checked,tasks});
  for (const changes of [{site_id:'44'},{site_id:null},{site_id:'999'},{invitation:undefined},
    {invitation:{...invite,board_id:null}},...['board_id','bidder_id','package_id','invitation_id']
      .map(field=>({invitation:{...invite,[field]:'other'}}))]) {
    const day=await prepare([openTask,{...other,...changes}]);
    assert.deepEqual(day.sections[1].cards[0].holds,[]);
  }
  const unknown=await prepare([openTask,{...other,person_id:null}]);
  const [mine,theirs]=unknown.sections[1].cards;
  assert.deepEqual(mine.holds,['verify_invitation_contacts']);
  assert.ok(theirs.holds.includes('verify_person'));
  assert.ok(theirs.holds.includes('verify_invitation_contacts'));
  const count=requests.length;
  for(const mismatch of [{workspace_id:birch},{provider_workspace_id:'other'},{operator_id:'other'}])
    await assert.rejects(prepare([openTask,{...other,...mismatch}]));
  assert.equal(requests.length,count);
});

test('a callback on another job pauses the same buyer’s unpromised task without moving either date',async t=>{
  const {agent,requests}=await fixture(t);
  for (const [site_id,invitation,callback] of [
    ['44',invite,{day:task.due}],['44',{...invite,bidder_id:'other-bidder'},{day:'2027-01-27'}],
    ['site42',{...invite,package_id:'other-package'},{window:'late January'}],
    [null,undefined,{day:'2026-11-09'}],['999',undefined,{day:'2027-01-27'}],
  ]) {
    const other={...task,task_id:'other',site_id,invitation,callback,owner_id:'private-colleague'};
    const day=await prepareDay(agent,scope,{...checked,tasks:[other,priced]});
    const group=day.sections[1].cards[0];
    const hold=group.to_check.find(x=>x.reason==='coordinate_buyer_callback');
    assert.deepEqual(hold?.task_indices,[1]);
    assert.equal(group.tasks[0].reasons.includes('coordinate_buyer_callback'),false);
    assert.deepEqual(group.tasks[0].agreed_callback,callback);
    assert.equal(group.tasks[1].agreed_callback,null);
    group.tasks[0].agreed_callback=null;
    group.holds.length=0;
    let shown;
    const receipt=await day.reviewCall(1,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.deepEqual(shown.timing,{basis:'check_callback',day:null,contact_authorised:false});
    assert.equal(shown.task.due,task.due);
    assert.equal(shown.task.agreed_callback,null);
    assert.ok(shown.task.holds.includes('coordinate_buyer_callback'));
    assert.doesNotMatch(JSON.stringify([shown,receipt,requests]),/2027-01-27|late January|other-bidder|other-package|private-colleague/);
  }
});

test('unresolved recorded callbacks with missing or earlier dates never become a timing recommendation',async t=>{
  const {agent,requests}=await fixture(t);
  for(const callback of [null,{day:'2026-11-10'}]) for(const event of [phone,{...archive,at,outcome:'callback_agreed'}]){
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...priced,callback}],call_records:[event]});
    let shown;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.ok(shown.task.holds.includes('check_callback'));
    assert.deepEqual(shown.timing,{basis:'check_callback',day:null,contact_authorised:false});
    assert.deepEqual(shown.task.agreed_callback,callback);
    if (callback) assert.equal(shown.task.callback_check.state,'conflict');
    assert.equal(shown.task.due,task.due);
  }
  assert.doesNotMatch(JSON.stringify(requests),/callback_agreed|2026-11-10|private-/);
});

test('a missing promise in a call record holds only the verified buyer across jobs',async t=>{
  const {agent}=await fixture(t);
  for (const person_id of [task.person_id,'other-person',null]) {
    const other={...task,person_id,task_id:'other',site_id:'44'};
    const day=await prepareDay(agent,scope,{...checked,tasks:[priced,other],
      call_records:person_id?[{...phone,task_id:'other',person_id}]:[]});
    let shown;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    const same=person_id===task.person_id;
    assert.equal(shown.task.holds.includes('coordinate_buyer_callback'),same);
    assert.equal(shown.timing.basis,same?'check_callback':'existing_task');
    assert.equal(shown.task.due,task.due);
  }
});

test('a later agreement disputes the same bid’s dates but preserves another job’s own promise',async t=>{
  const {agent}=await fixture(t);
  const callback={day:'2026-11-10'};
  for (const site_id of ['site42','44']) for (const other of [null,callback]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[
      {...priced,callback},{...priced,task_id:'second',site_id,callback:other},
    ],call_records:[{...phone,task_id:'second'}]});
    const same=site_id==='site42';
    let shown;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.deepEqual(shown.task.agreed_callback,callback);
    assert.equal(shown.task.callback_check.state,same?'conflict':'past');
    assert.equal(shown.timing.basis,same?'check_callback':'callback');
    assert.equal(shown.timing.day,same?null:callback.day);
    assert.ok(shown.task.holds.includes('check_callback'));
  }
});

test('a linked promise blocks an earlier task date without copying a callback to another task',async t=>{
  const {agent}=await fixture(t);
  const date={day:'2027-01-27'};
  for (const [a,b,basis] of [[null,date,'check_callback'],[date,date,'callback'],[date,null,'callback'],
    [date,{day:'2027-01-28'},'check_callback'],[null,null,'existing_task']]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[
      {...priced,conversation_owner:ownerEvidence(priced),callback:a},
      {...priced,task_id:'second',callback:b,due:null},
    ]});
    const group=day.sections[1].cards[0];
    assert.ok(group.holds.includes(a && b && a.day!==b.day?'reconcile_callbacks':'compare_follow_ups'));
    let card;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.deepEqual(card.task.agreed_callback,a);
    assert.equal(card.task.due,task.due);
    assert.deepEqual(card.timing,{basis,day:basis==='check_callback'?null:basis==='callback'?a.day:task.due,contact_authorised:false});
  }
});

test('authorised dates support a private review even when the amount and phone are withheld',async t=>{
  const {agent,requests}=await fixture(t);
  const {amount,currency,...dates}=quote;
  const {direct_number,...identity}=person;
  const preferences={...scope,quote_review:{workspace_id:alder,calendar_days:7}};
  const day=await prepareDay(agent,preferences,{...checked,
    tasks:[{...priced,due:null,conversation_owner:ownerEvidence(priced)}]});
  const buyer={...identity,direct_number_access:'withheld',valid_until:'2026-11-11T09:40:00Z'};
  const bid={...dates,price_access:'withheld',valid_until:'2026-11-11T09:30:00Z'};
  for (const acknowledged_at of [null,at]){
    let card;
    const result=await day.reviewCall(0,k=>k==='person'?buyer:{...bid,acknowledged_at},c=>{card=c;return true});
    assert.deepEqual(result,{state:'review',person:'verified',
      submission:acknowledged_at?'receipt_confirmed':'submission_only',contact_authorised:false});
    assert.equal(card.valid_until,bid.valid_until);
    assert.equal(card.price,null);
    assert.equal(card.price_access,'withheld');
    assert.equal(card.buyer.direct_number_access,'withheld');
    assert.equal(card.buyer.direct_number,null);
    assert.equal(card.buyer.company,person.company);
    assert.deepEqual(card.submission_dates,{submitted_at:quote.submitted_at,acknowledged_at});
    assert.deepEqual(card.timing,{basis:'internal_review',day:'2026-11-09',contact_authorised:false});
    assert.doesNotMatch(JSON.stringify(card),/442079460103|17849|GBP|"amount"|"currency"/);
    assert.doesNotMatch(JSON.stringify([day,requests,result]),/withheld|Example Buyer|09:30:00|2026-11-02T08|private-board/);
  }
  for (const [contact,submission,until] of [[buyer,quote,buyer.valid_until],
    [person,{...quote,valid_until:'2026-11-11T11:00:00Z'},checked.valid_until],
    [{...buyer,valid_until:'2026-11-11T09:30:00.000003Z'},
      {...bid,valid_until:'2026-11-11T09:30:00.000002Z'},'2026-11-11T09:30:00.000002Z']]) {
    let card;
    await day.reviewCall(0,k=>k==='person'?contact:submission,c=>{card=c;return true});
    assert.equal(card.valid_until,until);
  }
});

test('a withheld marker never licenses a value, a missing grant or another revision',async t=>{
  const {agent}=await fixture(t);
  const day=await prepareDay(agent,scope,{...checked,tasks:[priced]});
  const {amount,currency,...dates}=quote;
  const {direct_number,...identity}=person;
  const buyer={...identity,direct_number_access:'withheld'};
  const bid={...dates,price_access:'withheld'};
  for (const patch of [{amount},{currency},{amount,currency},{authorised:false},{revision_id:'other'},
      {workspace_id:birch},{operator_id:'other'},{bidder_id:'other'},{board_id:'other'},
      {price_access:'allowed'},{valid_until:now},{acknowledged_at:'2026-10-01T01:00:00Z'}]) {
    let card;
    const receipt=await day.reviewCall(0,k=>k==='person'?buyer:{...bid,...patch},c=>{card=c;return true});
    assert.equal(receipt.submission,'unavailable');
    assert.equal(card.price,null);
    assert.equal(card.submission_dates,null);
    assert.equal(card.price_access,undefined);
    assert.equal(card.buyer.name,identity.name);
  }
  for (const patch of [{direct_number},{direct_number:null},{direct_number_access:'allowed'},
      {person_id:'wrong'},{authorised:false},{role:'admin'},{valid_until:now}]){
    let card;
    const receipt=await day.reviewCall(0,k=>k==='person'?{...buyer,...patch}:bid,c=>{card=c;return true});
    assert.equal(receipt.person,'unavailable');
    assert.equal(receipt.submission,'receipt_confirmed');
    assert.equal(card.buyer,null);
    assert.equal(card.buyer_projects,null);
    assert.equal(card.price,null);
  }
});

test('private caller limits narrow or skip each source before retrieval and reject broader results',async t=>{
  const {agent,requests}=await fixture(t);
  const {amount,currency,...dates}=quote;
  const {direct_number,...identity}=person;
  const snapshot={...checked,tasks:[priced]};
  for (const call_fields of [null,{}, {person:'identity'}, {person:'all',submission:'dates'},
      {person:'none',submission:'none',allow:true}]) {
    await assert.rejects(prepareDay(agent,{...scope,call_fields},snapshot),/Cannot verify/);
  }
  assert.equal(requests.length,0);
  for (const buyer of ['none','identity','with_number']){
    for (const bid of ['none','dates','with_price']){
      const config={...scope,call_fields:{person:buyer,submission:bid}};
      const day=await prepareDay(agent,config,snapshot);
      config.call_fields={person:'with_number',submission:'with_price'};
      const reads=[];
      let card;
      const receipt=await day.reviewCall(0,(kind,fields)=>{
        reads.push([kind,fields]);
        return kind==='person' ? fields==='identity' ? {...identity,direct_number_access:'withheld'} : person :
          fields==='dates' ? {...dates,price_access:'withheld'} : quote;
      },c=>{card=c;return true});
      assert.deepEqual(reads,[['person',buyer],['submission',bid]].filter(pair=>pair[1]!=='none'));
      assert.equal(receipt.contact_authorised,false);
      assert.equal(!!card,reads.length>0);
      assert.equal(!!card?.buyer,buyer!=='none');
      assert.equal(!!card?.buyer?.direct_number,buyer==='with_number');
      assert.equal(!!card?.submission_dates,bid!=='none');
      assert.equal(!!card?.price,bid==='with_price');
      assert.doesNotMatch(JSON.stringify([requests,day,receipt]),/with_price|with_number|call_fields|Example Buyer|17849|442079460103/);
    }
  }
  const day=await prepareDay(agent,{...scope,call_fields:{person:'identity',submission:'dates'}},snapshot);
  let presented=false;
  const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,()=>{presented=true;return true});
  assert.equal(presented,false);
  assert.deepEqual(receipt,{state:'unavailable',contact_authorised:false});
});

test('private CRM links are pinned to the current account, task, person and bidder before any caller read',async t=>{
  const {agent,plan,requests,projects}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external'};
  const crm_workspace_id='private-crm';
  const config={...scope,crm_workspace_id};
  const links={
    project:{record_id:'private-project',revision_id:'one'},
    company:{record_id:'private-company',revision_id:'two'},
    person:{record_id:'private-person',revision_id:'three'},
  };
  const crm_links={...followUp,links,crm_workspace_id};
  for (const key of ['complete','replies','team']) delete crm_links[key];
  const exercise=record=>prepareDay(agent,config,{...checked,tasks:[{...priced,holds:['opt_out'],crm_links:record}]});
  for (const patch of [{workspace_id:birch},{operator_id:'other'},{provider_workspace_id:'other'},
      {task_id:'other'},{person_id:'other'},{site_id:'43'},{authorised:false},{crm_workspace_id:'other'},
      {invitation:{...crm_links.invitation,bidder_id:'other'}},{valid_until:now},
      {links:{...links,project:{...links.project,url:'private-link'}}}])
    await assert.rejects(exercise({...crm_links,...patch}),/Cannot verify/);
  assert.equal(requests.length,0);
  const calls=[];
  const read=channel=>{
    calls.push(channel);
    const target={...binding,...crm_links.invitation,role:'viewer',crm_workspace_id,channel,
      task_id:task.task_id,site_id:'42',person_id:task.person_id};
    if (channel==='person') return {...target,state:'denied'};
    return {...target,state:'checked',checked_at:at,valid_until:checked.valid_until,
      matches:[{...target,...links[channel],authorised:true,unique_scope:true}]};
  };
  const absent=await exercise(undefined);
  assert.equal((await absent.crmRecordsFor(0,read)).states.project,'unknown');
  assert.equal(calls.length,0);
  const day=await exercise(crm_links);
  const result=await day.crmRecordsFor(0,read);
  assert.deepEqual(result,{reference:'CCS 42',states:{project:'verified',company:'verified',person:'denied'},
    contact_authorised:false});
  assert.deepEqual(calls,['project','company','person']);
  assert.equal(result.open,undefined);
  assert.ok(day.sections[1].cards[0].holds.includes('opt_out'));
  assert.doesNotMatch(JSON.stringify([requests,day,result]),/private-|bidder-a|invitation-a|package-a|revision_id/);
  plan.focus={...fit};
  await assert.rejects(day.crmRecordsFor(0,read),/Discard/);
  const manual=await exercise(crm_links);
  assert.deepEqual((await manual.crmRecordsFor(0,read)).states,
    {project:'not_configured',company:'not_configured',person:'not_configured'});
  projects[0].SiteClosed=true;
  await assert.rejects(manual.crmRecordsFor(0,read),/Discard/);
  assert.equal(calls.length,3);
});

test('deal access requires its own CRM binding and honours disabled or unknown systems before any lookup',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  const crm_workspace_id='private-separate-crm';
  const invitation={...invite,mailbox:{provider:'outlook',account_id:'private-mail'}};
  const config={...scope,crm_workspace_id};
  const calls=[];
  for(const [crm,mail] of [['external','external'],['not_configured','not_configured'],['unknown','unknown'],
      ['not_configured','external'],['external','unknown']]){
    plan.focus={...fit,crm,mail};
    const day=await prepareDay(agent,config,{...checked,tasks:[{...task,invitation}]});
    for(const account of [undefined,binding.provider_workspace_id,crm_workspace_id]){
      calls.length=0;
      const response=await day.correspondenceFor(0,channel=>{
        calls.push(channel);
        const target={...binding,...invitation,role:'viewer',task_id:task.task_id,site_id:'42',channel,
          ...(channel==='deal' && account && {crm_workspace_id:account})};
        return {...target,state:'checked',checked_at:at,valid_until:checked.valid_until,
          matches:[{...target,record_id:'private-record',revision_id:'v1',authorised:true,unique_scope:true}]};
      });
      assert.deepEqual(calls,[...(crm==='external'?['deal']:[]),...(mail==='external'?['email']:[]),'folder']);
      assert.deepEqual(response.states,{deal:crm!=='external'?crm:account===crm_workspace_id?'verified':'unavailable',
        email:mail==='external'?'verified':mail,folder:'verified'});
      assert.doesNotMatch(JSON.stringify(response),/private-|outlook|v1/);
    }
  }
});

test('callback day and agreement evidence follow the selected team even when the register has moved on',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  for(const [zone,day,state,reason] of [
    ['Pacific/Marquesas','2026-11-10','today',null],
    ['Asia/Tokyo','2026-11-11','conflict','check_callback'],
    ['Europe/London','2026-11-11','past','check_callback_outcome'],
  ]) {
    plan.focus={...fit,crm:'external',time_zone:zone};
    const callback={day:'2026-11-10'};
    const result=await prepareDay(agent,scope,{...checked,tasks:[{...priced,callback}],
      call_records:[{...phone,at:'2026-11-10T23:35:00Z'}]});
    const tasks=result.sections[1], entry=tasks.cards[0].tasks[0];
    assert.equal(result.morning.review.london_day,'2026-11-11');
    assert.equal(entry.callback_check.state,state);
    assert.equal(tasks.callback_calendar.day,day);
    const review=tasks.date_review[0].follow_up;
    if (state==='conflict') assert.equal(review,undefined);
    else assert.equal(review.activity,'agreement');
    assert.equal(tasks.callback_calendar.time_zone,zone);
    assert.equal(tasks.valid_until,zone==='Pacific/Marquesas'?'2026-11-11T09:30:00.000Z':checked.valid_until);
    assert.deepEqual(entry.reasons.filter(r=>r.includes('callback')),reason?[reason]:[]);
    assert.deepEqual(entry.agreed_callback,callback);
    assert.equal(entry.due,task.due);
    let shown;
    await result.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
    assert.deepEqual(shown.task.callback_calendar,tasks.callback_calendar);
    assert.equal(shown.timing.basis,state==='conflict'?'check_callback':'callback');
  }
  assert.doesNotMatch(JSON.stringify(requests),/Marquesas|Tokyo|2026-11-10|callback_agreed/);
});

test('team midnight expires the old callback card before the provider grant or the London day changes',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',time_zone:'Pacific/Marquesas'};
  const source={...checked,tasks:[{...priced,callback:{day:task.due}}]};
  const first=await prepareDay(agent,scope,source);
  const tasks=first.sections[1];
  assert.equal(tasks.cards[0].tasks[0].callback_check.state,'future');
  tasks.callback_calendar.day=task.due;
  tasks.callback_calendar.refresh_at='2099-01-01T00:00:00Z';
  let shown;
  await first.reviewCall(0,k=>k==='person'?person:quote,c=>{shown=c;return true});
  assert.equal(shown.valid_until,'2026-11-11T09:30:00.000Z');
  assert.equal(shown.task.callback_calendar.day,'2026-11-10');
  t.mock.timers.tick(1800000);
  const count=requests.length;
  await assert.rejects(first.reviewCall(0,()=>assert.fail(),()=>assert.fail()),/Discard/);
  assert.equal(requests.length,count);
  const next=await prepareDay(agent,scope,source);
  assert.equal(next.sections[1].cards[0].tasks[0].callback_check.state,'today');
  assert.equal(next.morning.review.london_day,first.morning.review.london_day);
});

test('team midnight during an agent read discards the unfinished callback review',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',time_zone:'Pacific/Marquesas'};
  const delayed={async callTool(request){
    const reply=await agent.callTool(request);
    if (request.name==='get_task_project_context') t.mock.timers.tick(1800000);
    return reply;
  }};
  await assert.rejects(prepareDay(delayed,scope,{...checked,tasks:[{...priced,callback:{day:task.due}}]}),/Discard/);
  assert.deepEqual(requests.map(r=>r.name),['get_workspace_context','get_task_project_context']);
});

test('callback review keeps a current call separate from an imported event, another job and the conversation owner',async t=>{
  const {agent,requests}=await fixture(t);
  const callback={day:task.due};
  const row={...task,callback,conversation_owner:ownerEvidence(task,{owner_id:'private-colleague'})};
  const other={...task,task_id:'other',site_id:'44',callback};
  const earlier={...phone,at:'2026-11-10T23:59:00Z',outcome:'spoke'};
  const missed={...phone,direction:'outgoing',outcome:'voicemail'};
  const linked={...phone,task_id:'other',event_id:'second',record_id:'second-record',outcome:'spoke'};
  for(const [records,activity] of [
    [undefined,'unavailable'],[[],'none_recorded'],[[earlier],'none_recorded'],
    [[{...archive,at,outcome:'spoke'}],'none_recorded'],
    [[missed,missed],'attempt'],[[{...missed,direction:'incoming'}],'verify'],
    [[phone],'agreement'],[[{...phone,outcome:'spoke'}],'conversation'],
    [[{...phone,outcome:'objection'}],'restricted'],
    [[missed,{...phone,event_id:'tie',record_id:'tie',outcome:'spoke'}],'verify'],
  ]) {
    const input={...checked,tasks:[row,other],...(records && {call_records:[...records,linked]})};
    const result=await prepareDay(agent,scope,input);
    const section=result.sections[1],entry=section.cards[0].tasks[0];
    const check=section.date_review[0].follow_up;
    assert.equal(check.activity,activity);
    assert.equal(check.conversation,'colleague');
    assert.equal(check.contact_authorised,false);
    assert.match(check.advice,/colleague/i);
    assert.deepEqual(check,entry.callback_check.follow_up);
    assert.equal(section.date_review[1].follow_up.activity,records?'conversation':'unavailable');
    assert.equal(entry.reasons.includes('review_existing_call'),!['unavailable','none_recorded'].includes(activity));
    assert.deepEqual(entry.agreed_callback,callback);
    assert.doesNotMatch(JSON.stringify(section.date_review),/private-|2026-11-|second-record|other-job/);
  }
  assert.doesNotMatch(JSON.stringify(requests),/private-|review_existing_call|voicemail|conversation_owner/);
});

test('callback activity uses team midnight and respects missing access and pending ownership',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  const handover={from_id:binding.operator_id,to_id:'private-new',requested_at:at,
    base_version:'private-version',accepted:null};
  const row={...task,callback:{day:task.due},conversation_owner:ownerEvidence(task,{handover})};
  const call={...phone,at:'2026-11-10T19:00:00Z',outcome:'spoke'};
  for (const [zone,activity] of [['Asia/Tokyo','conversation'],['Europe/London','none_recorded']]) {
    plan.focus={...fit,crm:'external',time_zone:zone};
    const day=await prepareDay(agent,scope,{...checked,tasks:[row],call_records:[call]});
    const section=day.sections[1];
    const check=section.date_review[0].follow_up;
    assert.equal(check.activity,activity);
    assert.equal(check.conversation,'pending');
    assert.match(check.advice,/handover to be accepted/);
    assert.ok(section.cards[0].holds.includes('await_handover'));
    assert.equal(section.cards[0].holds.includes('review_existing_call'),activity==='conversation');
    check.activity='modified';
    assert.equal(section.cards[0].tasks[0].callback_check.follow_up.activity,activity);
  }
  for(const change of [{current_calls:'denied'},{person_id:null,conversation_owner:undefined}]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...row,...change}],call_records:[]});
    assert.equal(day.sections[1].date_review[0].follow_up.activity,'unavailable');
  }
});

test('callback comparison preserves task dates and never attributes an unrelated site quote to a bidder',async t=>{
  const {agent,requests}=await fixture(t);
  for (const [callback,due,state,position] of [
    [{day:'2026-11-12'},'2026-11-11','future','earlier'],
    [{day:'2026-11-11'},'2026-11-11','today','same_day'],
    [{day:'2026-11-09'},'2026-11-11','past','later'],
    [{day:'2026-11-12'},null,'future',null],
    [{window:'next financial year'},'2026-11-12','window',null],
  ]) {
    const day=await prepareDay(agent,scope,{...checked,tasks:[{...task,callback,due,site_id:'43'}]});
    assert.equal(day.sections[1].callback_calendar.source,'register');
    assert.equal(day.sections[1].callback_calendar.time_zone,'Europe/London');
    const group=day.sections[1].cards[0];
    const [entry]=group.tasks;
    assert.ok(group.holds.includes('check_sitefinder_hold'));
    assert.equal(group.holds.includes('check_callback_outcome'),state==='past');
    assert.equal(entry.callback_check.state,state);
    assert.equal(entry.callback_check.task_vs_callback,position);
    assert.equal(entry.callback_check.review_vs_callback,null);
    assert.equal(entry.callback_check.contact_authorised,false);
    assert.deepEqual(entry.agreed_callback,callback);
    assert.equal(entry.due,due);
  }
  assert.doesNotMatch(JSON.stringify(requests),/next financial year|2026-11-12|check_callback_outcome|callback_check/);
});

test('only a confirmed current issue can start a new internal quote or missed-call review',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const config={...scope,missed_call_review:missed,quote_review:{workspace_id:alder,calendar_days:7}};
  const {revision_state,amount,currency,...dates}=quote;
  const older={...dates,price_access:'withheld',revision_state:'superseded'};
  const earlier={...dates,price_access:'withheld',checked_at:'2026-11-11T07:59:59.999999Z',
    acknowledged_at:null,revision_state:'current'};
  for (const [calls,basis] of [[[],'internal_review'],[[attempt],'retry_review'],[[message,attempt],'team_review']]) {
    const day=await prepareDay(agent,config,{...checked,tasks:[openTask],call_records:calls});
    const initial=JSON.stringify(day);
    async function show(bid){
      let shown;
      const receipt=await day.reviewCall(0,k=>k==='person'?person:bid,c=>{shown=c;return true});
      assert.equal(receipt.contact_authorised,false);
      assert.doesNotMatch(JSON.stringify([requests,day,receipt]),/revision_state|superseded_quote|check_quote_revision|Historical quote|revision_check|17849/);
      assert.equal(JSON.stringify(day),initial);
      return shown;
    }
    for (const bid of [older,earlier,{...dates,price_access:'withheld'},{...quote,revision_state:'unknown'}]) {
      const card=await show(bid);
      const reason=bid===older?'superseded_quote':'check_quote_revision';
      assert.equal(card.revision_check.hold,reason);
      assert.equal(card.submission_dates.submitted_at,quote.submitted_at);
      assert.deepEqual(card.timing,{basis:'held',day:null,contact_authorised:false});
      assert.deepEqual(card.task.holds,[reason]);
      assert.deepEqual(card.task.to_check,[{reason,task_indices:[0],verification:card.revision_check.advice}]);
      if (bid.price_access) assert.equal(card.price,null);
    }
    const valid=await show(quote);
    assert.equal(valid.revision_check.hold,null);
    assert.deepEqual(valid.task.holds,[]);
    assert.equal(valid.timing.basis,basis);
    const invalid=await show({...quote,revision_state:'assumed'});
    assert.equal(invalid.revision_check,undefined);
    assert.equal(invalid.price,null);
    assert.equal(invalid.timing.basis,'check_submission');
  }
});

test('a superseded quote keeps existing tasks, holds and promised callbacks visible',async t=>{
  const {agent}=await fixture(t);
  for (const [callback,basis,day] of [[{day:'2027-01-27'},'callback','2027-01-27'],
    [{window:'late January'},'confirm_window',null],[null,'existing_task',task.due]]){
    const prepared=await prepareDay(agent,scope,{...checked,tasks:[{...priced,callback,holds:['opt_out']}]});
    let card;
    await prepared.reviewCall(0,k=>k==='person'?person:{...quote,revision_state:'superseded'},c=>{card=c;return true});
    assert.deepEqual(card.timing,{basis,day,contact_authorised:false});
    assert.equal(card.task.due,task.due);
    assert.deepEqual(card.task.agreed_callback,callback);
    assert.equal(card.submission,'receipt_confirmed');
    assert.ok(card.task.holds.includes('opt_out') && card.task.holds.includes('superseded_quote'));
    assert.equal(card.contact_authorised,false);
  }
});

function recordFixture(provider='gmail') {
  const crm_workspace_id='private-crm';
  const invitation={...invite,mailbox:{provider,account_id:'private-inbox'}};
  const {complete,replies,team,...taskGrant}=followUp;
  const links=Object.fromEntries(['project','company','person'].map(kind=>
    [kind,{record_id:'private-'+kind,revision_id:'private-revision'}]));
  const crm_links={...taskGrant,crm_workspace_id,links};
  const input={...checked,tasks:[{...priced,invitation,holds:['opt_out'],crm_links}]};
  const config={...scope,crm_workspace_id};
  const calls=[],shown=[];
  const adapter={active:()=>true,read(channel){
    calls.push(channel);
    const crm=Object.hasOwn(links,channel);
    const target={...binding,role:scope.role,task_id:task.task_id,site_id:'42',channel,
      ...(crm?{...crm_links.invitation,person_id:task.person_id,crm_workspace_id}:
        {...invitation,...(channel==='deal' && {crm_workspace_id})})};
    return {...target,state:'checked',checked_at:at,valid_until:'2026-11-11T11:00:00Z',
      matches:[{...target,record_id:'private-'+channel,revision_id:'private-revision',authorised:true,unique_scope:true}]};
  },present:(record,until)=>{shown.push([record.channel,record.record_id,until]);return true}};
  return {calls,shown,config,input,adapter};
}

test('private human handoff rechecks the exact selected record only and leaves the shared day untouched',async t=>{
  const {agent,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  for (const provider of ['gmail','outlook']){
    const {calls,shown,config,input,adapter}=recordFixture(provider);
    const {day,selectRecord}=await preparePrivateDay(agent,config,input);
    assert.equal(day.selectRecord,undefined);
    const snapshot=JSON.stringify(day);
    for (const channel of ['deal','email','folder','project','company','person']){
      calls.length=shown.length=requests.length=0;
      const choice=await selectRecord(0,channel,adapter);
      assert.deepEqual(calls,[channel]);
      assert.deepEqual(shown,[]);
      assert.equal(choice.state,'verified');
      assert.equal(choice.reference,'CCS 42');
      assert.equal(choice.contact_authorised,false);
      assert.deepEqual(await Promise.all([choice.open(),choice.open()]),[true,false]);
      assert.deepEqual(calls,[channel,channel]);
      assert.deepEqual(shown,[[channel,'private-'+channel,checked.valid_until]]);
      assert.equal(await choice.open(),false);
      assert.equal(choice.state,'unavailable');
      assert.deepEqual(requests.map(r=>r.name),['get_task_project_context','get_workspace_context',
        'get_task_project_context','get_workspace_context']);
      assert.equal(JSON.stringify(day),snapshot);
      assert.ok(day.sections[1].cards[0].holds.includes('opt_out'));
      assert.doesNotMatch(JSON.stringify([requests,choice,day]),/private-|gmail|outlook|bidder-a|revision_id/);
    }
  }
});

test('private selection stops on account, grant, handle, role or snapshot drift before opening',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const {calls,shown,config,input,adapter}=recordFixture('outlook');
  const {selectRecord}=await preparePrivateDay(agent,config,input);
  for (const patch of [{revision_id:'new'},{record_id:'other'},{authorised:false},
    {mailbox:{account_id:'private-inbox',provider:'gmail'}},{mailbox:{account_id:'other',provider:'outlook'}},
    {workspace_id:birch},{role:'admin'},{invitation_id:'different'},{operator_id:'other'}, {url:'private-link'}]){
    let changed=false;
    const selected=await selectRecord(0,'email',{...adapter,read:kind=>{
      const view=adapter.read(kind);
      if (changed) Object.assign(view.matches[0],patch);
      return view;
    }});
    assert.equal(selected.state,'verified');
    changed=true;
    assert.equal(await selected.open(),false);
  }
  let active=true;
  const original=await selectRecord(0,'person',{...adapter,active:()=>active});
  active=false;
  assert.equal(original.state,'unavailable');
  active=true;
  assert.equal(await original.open(),false);
  const abandoned=await selectRecord(0,'folder',adapter);
  const switched=await selectRecord(0,'project',adapter);
  assert.equal(await abandoned.open(),false);
  switched.discard();
  assert.equal(await switched.open(),false);
  let fail=true;
  const invalid=await selectRecord(0,'deal',{...adapter,active:()=>{if(fail)throw Error('private');return true}});
  assert.equal(invalid.state,'unavailable');
  fail=false;
  const last=await selectRecord(0,'company',adapter);
  const before=calls.length;
  plan.identity={...external,task_source:'unknown'};
  await assert.rejects(last.open(),/Discard/);
  assert.equal(await last.open(),false);
  assert.equal(calls.length,before);
  assert.deepEqual(shown,[]);
});

test('private record opened during a selection change cannot reach the account after the workspace check',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,mail:'external'};
  const {calls,shown,config,input,adapter}=recordFixture();
  const {selectRecord}=await preparePrivateDay(agent,config,input);
  const mail=await selectRecord(0,'email',adapter);
  const opening=mail.open();
  mail.discard();
  assert.equal(await opening,false);
  assert.deepEqual(calls,['email']);
  assert.deepEqual(shown,[]);
  const folder=await selectRecord(0,'folder',adapter);
  t.mock.timers.tick(3600000);
  assert.equal(await folder.open(),false);
  assert.deepEqual(calls,['email','folder']);
});

test('missing team settings never ask the task provider for a CRM deal or a personal message',async t=>{
  const {agent}=await fixture(t);
  const {config,input,calls,shown,adapter}=recordFixture();
  const {day,selectRecord}=await preparePrivateDay(agent,config,input);
  assert.equal(day.source_coverage.mail.practice,'unknown');
  // Public summary edits cannot grant a lookup in the private picker.
  day.source_coverage.mail.practice='external';
  day.source_coverage.crm.practice='external';
  const status=await day.correspondenceFor(0,adapter.read);
  assert.deepEqual(calls,['folder']);
  assert.deepEqual(status.states,{deal:'unknown',email:'unknown',folder:'verified'});
  assert.equal(status.reference,'CCS 42');
  for(const kind of ['deal','email','person','project','company']){
    const selection=await selectRecord(0,kind,adapter);
    assert.equal(selection.state,'unknown');
    assert.equal(selection.open,undefined);
  }
  assert.deepEqual(calls,['folder']);
  assert.deepEqual(shown,[]);
});

test('external CRM without an explicit workspace cannot borrow the task account',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const {input,calls,adapter}=recordFixture('outlook');
  delete input.tasks[0].crm_links;
  const {day,selectRecord}=await preparePrivateDay(agent,scope,input);
  const status=await day.correspondenceFor(0,adapter.read);
  assert.deepEqual(calls,['email','folder']);
  assert.deepEqual(status.states,{deal:'unknown',email:'verified',folder:'verified'});
  assert.equal((await selectRecord(0,'deal',adapter)).state,'unknown');
  assert.deepEqual(calls,['email','folder']);
  assert.equal(await (await selectRecord(0,'email',adapter)).open(),true);
});

test('unconfigured sources and pre-task lookup snapshots cannot issue a private selection',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  const {calls,shown,config,input,adapter}=recordFixture();
  plan.focus=fit;
  const first=await preparePrivateDay(agent,config,input);
  for(const channel of ['person','company','project','deal','email']){
    const choice=await first.selectRecord(0,channel,adapter);
    assert.equal(choice.state,'not_configured');
    assert.equal(choice.open,undefined);
  }
  assert.deepEqual(calls,[]);
  const folder=await first.selectRecord(0,'folder',adapter);
  assert.equal(folder.state,'verified');
  folder.discard();
  const earlier=channel=>({...adapter.read(channel),checked_at:'2026-11-11T07:59:59.999999Z'});
  assert.equal((await first.day.correspondenceFor(0,earlier)).states.folder,'stale');
  assert.equal((await first.selectRecord(0,'folder',{...adapter,read:earlier})).state,'stale');
  assert.deepEqual(shown,[]);
});

test('opening a selected record stops before private display on revocation, failed presenter or a shorter grant',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const {shown,config,input,adapter}=recordFixture();
  const {selectRecord}=await preparePrivateDay(agent,config,input);
  const until='2026-11-11T09:00:00.000001Z';
  let active=true;
  for (const change of ['denied','account','error','shorter']){
    let verified=false;
    const choice=await selectRecord(0,'email',{active:()=>active,read:channel=>{
      const row=adapter.read(channel);
      if (!verified) return row;
      if (change==='account') active=false;
      if (change==='denied'){
        const {matches,valid_until,checked_at,...scope}=row;
        return {...scope,state:'denied'};
      }
      return {...row,valid_until:until};
    },present:(...args)=>{
      if (change==='error') throw Error('sensitive');
      return adapter.present(...args);
    }});
    verified=true;
    assert.equal(await choice.open(),change==='shorter');
    active=true;
    assert.equal(await choice.open(),false);
  }
  assert.deepEqual(shown,[['email','private-email',until]]);
});

test('role and register changes invalidate the picker before a second provider read',async t=>{
  const {agent,projects,plan}=await fixture(t,alder,undefined,external);
  for(const drift of ['role','mail','site']){
    plan.focus={...fit,crm:'external',mail:'external'};
    let changed=false;
    const guarded={async callTool(request){
      const reply=await agent.callTool(request);
      if(changed && drift==='role' && request.name==='get_workspace_context')
        reply.content[0].text=JSON.stringify({...JSON.parse(reply.content[0].text),role:'admin'});
      return reply;
    }};
    const {config,input,adapter,calls,shown}=recordFixture();
    const {selectRecord}=await preparePrivateDay(guarded,config,input);
    const link=await selectRecord(0,'email',adapter);
    assert.equal(link.state,'verified');
    changed=true;
    if(drift==='mail')plan.focus={...fit,crm:'external',mail:'not_configured'};
    if(drift==='site')projects[0].Contact.group='review';
    await assert.rejects(link.open(),/Discard/);
    assert.deepEqual(calls,['email']);
    assert.deepEqual(shown,[]);
    assert.equal(link.state,'unavailable');
  }
});

function campaignTask(person_id=task.person_id,recipient_id='fixture-recipient') {
  const account_id='fixture-sequence';
  const routes=[{system:'campaign',account_id},{system:'mail',account_id:'fixture-mail'}];
  const campaign={campaign_id:'fixture-campaign',audience_revision:'r1',
    proposal_id:'fixture-plan',proposal_revision:'v1'};
  const selection={...binding,role:scope.role,account_id,routes,
    people:[{person_id,recipient_id,campaigns:[campaign]}]};
  const time={checked_at:at,valid_until:checked.valid_until};
  const target={...campaign,...binding,provider_workspace_id:account_id};
  const member={...target,recipient_id};
  const stop_history={...target,...time,events:[],readbacks:routes.map(route=>({
    ...member,...route,...time,state:'clear',pending_steps:0,history_complete:true,last_sent_at:null,
  }))};
  const snapshot={...target,...time,stop_history,state:'checked',provider_state:'paused',
    manual_only:true,owner_verified:true,sender_verified:true,history_complete:true,stops_verified:true,
    holds:[],decisions:[]};
  const evidence={...binding,...time,role:scope.role,account_id,person_id,recipient_id,
    state:'checked',authorised:true,complete:true,suppression:'clear',records:[snapshot]};
  const event={...member,event_id:'fixture-event',occurred_at:'2026-11-10T16:15:00Z',reason:'opt_out'};
  return {selection,evidence,snapshot,stop_history,event};
}

test('campaign stops follow the mapped buyer across jobs even after every route is blocked',async t=>{
  const {agent,requests,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const {selection,evidence,stop_history,event}=campaignTask();
  const config={...scope,campaign_accounts:[selection],missed_call_review:missed};
  const input={...checked,tasks:[openTask],campaign_checks:[evidence],call_records:[attempt,message]};
  const inspect=async()=>{
    const day=await prepareDay(agent,config,input);
    let card;
    const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.doesNotMatch(JSON.stringify([day,receipt,card,requests]),/fixture-|private-|2026-11-10T16:15/);
    return {day,card};
  };
  const clear=await inspect();
  assert.equal(clear.card.timing.basis,'team_review');
  assert.equal(clear.card.timing.consider_email_for_approval,true);
  stop_history.events.push(event,{...event});
  for(const row of stop_history.readbacks) row.state='blocked';
  const held=await inspect();
  assert.deepEqual(held.card.timing,{basis:'held',day:null,contact_authorised:false});
  assert.deepEqual(held.card.task.holds,['opt_out','suppression']);
  assert.equal(held.card.buyer,null);
  assert.equal(held.card.number_hold,'opt_out');
  const second=campaignTask('second-buyer','fixture-other');
  selection.people.push(second.selection.people[0]);
  input.campaign_checks.unshift(second.evidence);
  input.tasks.push({...task,task_id:'job2',site_id:'44',callback:{day:'2027-01-09'}},
    {...task,task_id:'job3',site_id:'45',person_id:'second-buyer'});
  const {day,card}=await inspect();
  const [first,other]=day.sections[1].cards;
  assert.deepEqual(first.to_check.find(item=>item.reason==='opt_out').task_indices,[0,1]);
  assert.deepEqual(first.tasks[1].agreed_callback,{day:'2027-01-09'});
  assert.ok(!other.holds.includes('opt_out') && !other.holds.includes('suppression'));
  assert.ok(card.task.holds.includes('opt_out'));
});

test('configured campaign coverage cannot silently lose an account, identity, route or read window',async t=>{
  const {agent,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  for (const patch of [
    ({source})=>delete source.campaign_checks,
    ({selection,source})=>{selection.people=[];source.campaign_checks=[]},
    ({selection})=>selection.people[0].campaigns.push({...selection.people[0].campaigns[0],campaign_id:'another'}),
    ({config,selection})=>config.campaign_accounts.push({...selection,account_id:'other',
      routes:[{system:'campaign',account_id:'other'}]}),
    ({evidence})=>evidence.complete=false,
    ({evidence})=>evidence.suppression='unknown',
    ({evidence})=>evidence.suppression='held',
    ({snapshot})=>snapshot.provider_state='running',
    ({snapshot})=>snapshot.manual_only=false,
    ({snapshot})=>snapshot.holds=['parallel_sequence'],
    ({stop_history})=>stop_history.readbacks.pop(),
    ({stop_history})=>stop_history.readbacks[1].pending_steps=1,
    ({stop_history})=>stop_history.readbacks[0].valid_until='2026-11-11T09:59:59.999999Z',
    ({snapshot})=>snapshot.checked_at='2026-11-11T07:59:59.999999Z',
  ]) {
    const data=campaignTask();
    const config={...scope,campaign_accounts:[data.selection],missed_call_review:missed};
    const source={...checked,tasks:[openTask],campaign_checks:[data.evidence],call_records:[attempt]};
    patch({...data,config,source});
    const day=await prepareDay(agent,config,source);
    let card;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.equal(card.timing.basis,'held',String(patch));
    assert.ok(card.task.to_check.length>0);
  }
});

test('reject foreign or ambiguous campaign bindings before requesting project details',async t=>{
  const {agent,requests}=await fixture(t);
  for (const patch of [
    ({config})=>delete config.campaign_accounts,
    ({selection})=>selection.workspace_id=birch,
    ({selection})=>selection.provider_workspace_id='foreign',
    ({selection})=>selection.role='admin',
    ({selection})=>selection.people.push({...selection.people[0],person_id:'other'}),
    ({evidence})=>evidence.operator_id='foreign',
    ({evidence})=>evidence.recipient_id='foreign',
    ({evidence})=>evidence.role='admin',
    ({snapshot})=>snapshot.provider_workspace_id='foreign',
    ({snapshot})=>snapshot.audience_revision='old',
    ({stop_history})=>stop_history.readbacks[1].recipient_id='foreign',
    ({source})=>source.campaign_checks.push(source.campaign_checks[0]),
    ({evidence,snapshot})=>evidence.records.push(snapshot),
  ]) {
    const data=campaignTask(),config={...scope,campaign_accounts:[data.selection]};
    const source={...checked,tasks:[openTask],campaign_checks:[data.evidence]};
    patch({...data,config,source});
    await assert.rejects(prepareDay(agent,config,source),e=>/Discard/.test(e.message) && !/fixture-|private-/.test(e.message));
  }
  assert.equal(requests.length,0);
});

test('campaign access gaps are distinct and cannot remove task promises or owner checks',async t=>{
  const {agent,requests}=await fixture(t);
  const {selection}=campaignTask(),config={...scope,campaign_accounts:[selection]};
  const callback={day:'2026-11-19'};
  for(const state of ['denied','revoked','unavailable','stale','unknown','not_configured']) {
    const campaign_checks=[{...binding,state,role:scope.role,account_id:selection.account_id,
      person_id:task.person_id,recipient_id:selection.people[0].recipient_id}];
    const day=await prepareDay(agent,config,{...checked,campaign_checks,tasks:[{...priced,callback}]});
    let card;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.deepEqual(card.timing,{basis:'callback',day:callback.day,contact_authorised:false});
    assert.ok(card.task.holds.includes('check_conversation_owner'));
    assert.ok(card.task.holds.includes('campaign_'+state));
    assert.equal(card.task.due,task.due);
    assert.doesNotMatch(JSON.stringify([day,card,requests]),/private-|fixture-/);
  }
});

test('campaign send after a stop remains held alongside a separate active campaign and task reply',async t=>{
  const {agent,requests}=await fixture(t);
  const {selection,evidence,stop_history,event,snapshot}=campaignTask();
  const second=structuredClone(snapshot);
  second.campaign_id='second-campaign';
  second.stop_history.campaign_id=second.campaign_id;
  second.provider_state='running';
  for(const read of second.stop_history.readbacks) read.campaign_id=second.campaign_id;
  selection.people[0].campaigns.push({...selection.people[0].campaigns[0],campaign_id:second.campaign_id});
  evidence.records.unshift(second);
  stop_history.events.push({...event,reason:'objection'});
  for(const read of stop_history.readbacks) read.state='blocked';
  stop_history.readbacks[1].last_sent_at=event.occurred_at;
  const day=await prepareDay(agent,{...scope,campaign_accounts:[selection]},
    {...checked,tasks:[{...openTask,holds:['reply']}],campaign_checks:[evidence]});
  const group=day.sections[1].cards[0];
  for(const reason of ['reply','objection','suppression','send_after_stop','parallel_sequence','check_campaign_stops'])
    assert.ok(group.holds.includes(reason),reason);
  assert.equal(group.to_check.filter(c=>c.reason==='send_after_stop').length,1);
  assert.doesNotMatch(JSON.stringify([day,requests]),/private-|fixture-|second-campaign/);
});

test('a complete empty campaign history still respects account blocks and earlier CRM evidence',async t=>{
  const {agent}=await fixture(t);
  const {selection,evidence}=campaignTask();
  selection.people[0].campaigns=[];
  evidence.records=[];
  for (const suppression of ['clear','held','unknown']){
    const day=await prepareDay(agent,{...scope,campaign_accounts:[selection]},
      {...checked,tasks:[{...openTask,holds:['uncertain_send']}],campaign_checks:[{...evidence,suppression}]});
    assert.deepEqual(day.sections[1].cards[0].holds,['uncertain_send',...(
      suppression==='clear'?[]:[suppression==='held'?'suppression':'check_campaign_stops'])]);
  }
});

test('a confirmed send between unanswered calls stops a second approach without implying delivery or a reply',async t=>{
  const {agent,requests,plan}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'external',mail:'external'};
  const {selection,evidence,stop_history}=campaignTask();
  const config={...scope,campaign_accounts:[selection],missed_call_review:missed};
  const earlier='2026-11-10T07:01:00.000002Z';
  const miss={...attempt,at:'2026-11-10T07:01:00.000003Z'};
  const later='2026-11-10T07:01:00.000004Z';
  const spoke={...message,event_id:'spoke',record_id:'spoke',at:'2026-11-10T09:01:00Z',outcome:'spoke'};
  async function inspect(sent,records,task=openTask) {
    stop_history.readbacks[0].last_sent_at=sent;
    stop_history.readbacks[1].last_sent_at=earlier;
    const day=await prepareDay(agent,config,{...checked,tasks:[task],call_records:records,campaign_checks:[evidence]});
    const [group]=day.sections[1].cards;
    let card;
    await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.doesNotMatch(JSON.stringify([day,requests,card]),/fixture-|private-|000002Z|000004Z/);
    assert.equal(card.timing.contact_authorised,false);
    assert.ok(!group.holds.includes('reply') && !group.holds.includes('uncertain_send'));
    return {group,card};
  }
  const first=await inspect(later,[message,miss,miss]);
  assert.deepEqual(first.card.timing,{basis:'held',day:null,contact_authorised:false});
  assert.deepEqual(first.group.holds,['check_intervening_send']);
  assert.deepEqual(first.group.to_check[0].task_indices,[0]);
  assert.equal(first.card.task.unanswered_since,2);
  assert.equal(first.card.task.latest_conversation,null);
  const tied=await inspect(miss.at,[miss]);
  assert.equal(tied.card.timing.basis,'held');
  const before=await inspect(earlier,[miss,message]);
  assert.equal(before.card.timing.basis,'team_review');
  const resolved=await inspect(later,[message,spoke,miss]);
  assert.equal(resolved.card.timing.basis,'retry_review');
  const imported=await inspect(later,[message,{...archive,at:miss.at,outcome:'no_answer'}]);
  assert.equal(imported.card.timing.basis,'retry_review');
  const callback={day:'2026-11-18'};
  const promised=await inspect(later,[miss],{...openTask,callback});
  assert.deepEqual(promised.card.task.agreed_callback,callback);
  assert.equal(promised.card.timing.basis,'callback');
  assert.ok(promised.card.task.holds.includes('check_intervening_send'));
});

test('existing site actions prevent duplicate retry advice without assigning the action to the buyer',async t=>{
  const {agent,projects,plan,requests}=await fixture(t,alder,undefined,external);
  plan.focus={...fit,crm:'not_configured',mail:'not_configured'};
  const config={...scope,missed_call_review:missed};
  const first={label:'Review follow-up',at:'2026-11-12'};
  const second={label:'Team action',at:'2026-11-13'};
  async function inspect(contact,patch={}) {
    projects[0].Contact=contact;
    const day=await prepareDay(agent,config,{...checked,tasks:[{...openTask,...patch}],call_records:[attempt]});
    const group=day.sections[1].cards[0];
    let card;
    const receipt=await day.reviewCall(0,k=>k==='person'?person:quote,c=>{card=c;return true});
    assert.equal(receipt.contact_authorised,false);
    return {group,card};
  }
  const record={group:'contacted',label:'Call logged',next:first,additionalAction:second};
  const {group,card}=await inspect(record);
  assert.equal(card.timing.basis,'held');
  assert.equal(card.timing.day,null);
  assert.deepEqual(group.to_check.find(item=>item.reason==='check_project_actions').task_indices,[0]);
  assert.ok(card.task.holds.includes('check_project_actions'));
  assert.equal(card.task.agreed_callback,null);
  assert.deepEqual(card.task.project_action_checks,[
    {label:'Review follow-up',day:first.at,position:null},
    {label:'Team action',day:second.at,position:null},
  ]);
  const callback={day:'2026-11-13'};
  const promised=await inspect(record,{callback,due:'2026-11-14'});
  assert.equal(promised.card.timing.basis,'callback');
  assert.equal(promised.card.timing.day,callback.day);
  assert.equal(promised.card.task.callback_check.task_vs_callback,'later');
  assert.deepEqual(promised.card.task.project_action_checks.map(x=>x.position),['earlier','same_day']);
  const window=await inspect(record,{callback:{window:'later this month'}});
  assert.equal(window.card.timing.basis,'confirm_window');
  assert.ok(window.card.task.project_action_checks.every(x=>x.position===null));
  const disputed=await prepareDay(agent,config,{...checked,tasks:[
    {...openTask,callback},{...priced,task_id:'private-duplicate',callback:{day:'2026-11-14'}},
  ]});
  for(const entry of disputed.sections[1].cards[0].tasks){
    assert.equal(entry.callback_check.state,'conflict');
    assert.ok(entry.project_action_checks.every(x=>x.position===null));
  }
  const existing=await inspect(record,{due:'2026-11-14'});
  assert.equal(existing.card.timing.basis,'existing_task');
  assert.equal(existing.card.task.due,'2026-11-14');
  const independent=await inspect({group:'contacted',label:'Call logged'});
  for(const projectTasks of ['open','verify']){
    const contact={group:'contacted',label:'Call logged',projectTasks};
    const held=await inspect(contact);
    assert.equal(held.card.timing.basis,'held');
    assert.ok(held.card.task.holds.includes('check_project_tasks'));
    assert.equal(held.card.task.project_action_checks,undefined);
    const promised=await inspect(contact,{callback});
    assert.equal(promised.card.timing.basis,'callback');
    assert.equal(promised.card.timing.day,callback.day);
  }
  assert.equal(independent.card.timing.basis,'retry_review');
  assert.equal(independent.card.task.project_action_checks,undefined);
  assert.doesNotMatch(JSON.stringify(requests),/2026-11-13|2026-11-14|private-|check_project_actions/);
});
