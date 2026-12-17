import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { openWorkspaceSession } from './mcp/workspace-session.js';
import { inboxRange, callPreparation, checkedConversationReference, conversationReference, dailyReview, rankOpportunities, shortlistArguments } from './src/projectInbox.js';
import { settingsVersion } from './workspace-views.js';
import { morningChecks, registerCatchUp } from './src/morning.js';
import { discoveryFilter, sourceMarkerFacts } from './workspace-discovery.js';
import { bdBrief, taskProjectContext } from './mcp/bd-brief.js';
import * as inbox from './src/projectInbox.js';
import { actionDueBy, companyContactCount, companyGroupKey, companySourceId, contractorHistory, contractorProjects, earliestAction, portfolioActivity, projectChanges } from './src/projectInbox.js';

test('project contact filters separate uncertain history, positive evidence and a clean older log',()=>{
  const none={group:'none',label:'No contact logged'};
  const held={group:'review',label:'Check other job'};
  for(const [Contact,expected] of [
    [undefined,['unknown']],
    [{group:'none'},['unknown']],
    [{group:'review',label:'History unavailable'},['unknown']],
    [held,['unknown']],
    [{...held,contacted:true},['contacted']],
    [{group:'queued',label:'In queue'},['queued']],
    [{...held,label:'Do not contact',queued:true},['unknown','queued']],
    [none,['no_contact_logged']],
    [{...none,referenceConflict:true},['unknown']],
    [{...none,queued:true},['queued']],
    [{...none,contacted:true},['contacted']],
  ]) {
    const project={Contact,DiscoveredAfterBaseline:false,FirstSeenAt:'2025-12-09T00:00:00Z'};
    const choices=['unknown','no_contact_logged','contacted','queued','new_uncontacted'];
    assert.deepEqual(choices.filter(contact=>discoveryFilter({contact},null,'2026-12-15')(project)),expected);
  }
});

test('import checks reject rolled dates and preserve separate first sight, initial import and update evidence',()=>{
  const now=Date.parse('2026-05-01T10:00:00Z');
  const row={FirstSeenAt:'2026-04-29',LastChangedAt:'2026-04-30T07:10:00Z',DiscoveredAfterBaseline:false};
  for(const bad of ['2026-02-29','2026-04-31T00:00:00Z','2026','04/30/2026','2026-04-29T12:00:00',123, null, '2026-05-02']){
    const project={...row,FirstSeenAt:bad,DiscoveredAfterBaseline:true};
    assert.equal(inbox.discoveryTime(project,now),undefined,String(bad));
    assert.equal(inbox.newDiscovery(project,now),false);
    assert.deepEqual(inbox.importChecks(project,now),['first_seen']);
  }
  assert.deepEqual(inbox.importChecks(row,now),[]);
  assert.deepEqual(inbox.importChecks({...row,DiscoveredAfterBaseline:null,LastChangedAt:null},now),['baseline','last_change']);
  assert.deepEqual(inbox.importChecks({...row,FirstSeenAt:'2026-04-30T08:10:00.000001+01:00'},now),['change_order']);
  assert.deepEqual(inbox.importChecks({...row,FirstSeenAt:'2026-04-30T08:10:00+01:00'},now),[]);
});

test('a short discovery period keeps the full personal backlog after a month away',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T10:00:00Z')});
  const cutoff='2026-11-12T10:00:00.000012Z';
  const projects=[
    ['2026-11-12T10:00:00.000013Z','2026-12-14T00:00:00Z'],
    ['2026-11-13T10:00:00Z','2026-11-13T10:00:00Z'],
    [cutoff,'2026-11-12T10:00:00.000013Z'],
    ['2026-11-01T10:00:00Z',cutoff],
    ['2026-12-14T10:00:00Z','2026-12-14T10:00:00Z'],
  ].map(([FirstSeenAt,LastChangedAt],i)=>({Id:String(42+i),FirstSeenAt,LastChangedAt,
    DiscoveredAfterBaseline:true,Contact:i===0?{group:'review',label:'Do not contact'}:{group:'none',label:'No contact logged'}}));
  const read=reviewedThrough=>bdBrief({projects,lastImport:{reviewedThrough}},{new_since:'7',limit:1});
  const brief=read(cutoff);
  assert.equal(brief.new_projects.total,1);
  assert.equal(brief.updated_in_period.total,1);
  const {catch_up:backlog}=brief;
  assert.equal(backlog.reviewed_through,cutoff);
  assert.equal(backlog.arrivals.total,3);
  assert.equal(backlog.arrivals.search_projects.new_since,'review');
  assert.equal(backlog.changes.total,1);
  assert.equal(backlog.changes.search_projects.updated_since,'review');
  const recent=read(null).catch_up;
  assert.equal(recent.reviewed_through,null);
  assert.equal(recent.arrivals.total,1);
  assert.equal(recent.arrivals.search_projects.new_since,'30');
  assert.equal(recent.changes.total,1);
  assert.equal(recent.changes.search_projects.updated_since,'30');
  for (const wrong of ['2026-11-31','2026-12-15T12:30:00Z','2026-12-16','invalid','']){
    assert.equal(registerCatchUp(projects,'2026-12-15',wrong),null);
  }
  assert.equal(registerCatchUp([...projects,{Id:'bad'}],'2026-12-15',cutoff),null);
  assert.deepEqual(registerCatchUp([],'2026-12-15',cutoff),{period:'review',arrivals:0,changes:0});
  delete projects[2].LastChangedAt;
  assert.equal(read(cutoff).catch_up.changes,null);
  assert.equal(read(cutoff).catch_up.arrivals.total,3);
});

test('a broken review cannot manufacture an empty shortlist or a trusted buyer',t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-03-03T09:00:00Z'));
  const project={Id:'42',SiteClosed:false,FirstSeenAt:'2026-03-02T08:00:00Z',SiteDetailsCheckedAt:'2026-03-02T09:00:00Z',
    DiscoveredAfterBaseline:true,Contact:{group:'none',label:'No contact logged'},SiteContact:{name:'Test',role:'Buyer'}};
  const today='2026-03-03';
  for(const value of ['2026-02-29T00:00:00Z','2026-02-31','2026-03-03T09:00:01Z','2026-03-02T09:00:00','2026']){
    const damaged={...project,SiteDetailsCheckedAt:value};
    assert.equal(inbox.buyerResearch(damaged),null);
    assert.equal(inbox.matchesContact(damaged,'new_uncontacted'),false);
    assert.equal(rankOpportunities([project],[],'review',value,today),null);
    assert.throws(()=>bdBrief({projects:[project],lastImport:{reviewedThrough:value}},{limit:1}),/review/i);
  }
  assert.equal(rankOpportunities([project],[],'review','2026-02-28',today).length,1);
});

test('changed sites use UK calendar boundaries across the spring clock change without a review',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-03-29T23:05:00Z')});
  const projects=['2026-03-22T23:59:59Z','2026-03-23T00:00:00Z','2026-03-29T22:59:59Z',
    '2026-03-29T23:00:00Z','2026-03-29T16:00:00Z'].map((LastChangedAt,i)=>({
      Id:String(40+i),LastChangedAt,FirstSeenAt:i===4?'2026-03-23T00:00:00Z':'2026-03-01T00:00:00Z',
      DiscoveredAfterBaseline:i===4,Contact:{group:'none',label:'No contact logged'},
    }));
  const read=new_since=>bdBrief({projects},{new_since,limit:5});
  const week=read('last_week');
  assert.deepEqual(week.updated_in_period.examples.map(p=>p.site_id),['42','41']);
  assert.deepEqual(week.new_projects.examples.map(p=>p.site_id),['44']);
  assert.deepEqual(read('yesterday').updated_in_period.examples.map(p=>p.site_id),['42','44']);
  assert.equal(week.reviewed_through,null);
});

test('an open tender keeps each bidder separate before a main award',()=>{
  const at='2025-01-03T13:00:00Z';
  const site={Id:'42',SiteClosed:false,SiteDetailsCheckedAt:at,FirstSeenAt:'2025-01-01T12:00:00Z',
    MainContractor:'Listed Ltd',Contact:{group:'none',label:'No contact logged',quoteReview:{source:'package'}},
    Package:{stage:'Tender',awarded_to:null,quote_status:'Pricing',priced_for:'Private bidder',
      buyer:'Private buyer',buyer_source:'Estimate'}};
  const original=structuredClone(site);
  for(const status of ['Pricing','Returned']){
    const p={...site,Package:{...site.Package,quote_status:status}};
    const check=inbox.tenderBidderCheck(p);
    assert.equal(check.reason,'different_names');
    assert.equal(check.contact_authorised,false);
    assert.equal(inbox.buyerResearch(p),'recheck');
    assert.equal(inbox.quoteAward(p.Package),status==='Returned'?'pending':'pricing');
    assert.equal(inbox.awardResearch(p),null);
    assert.ok(inbox.matchesPackage(p,'check'));
    assert.ok(inbox.matchesPackage(p,'tender'));
    assert.ok(!inbox.matchesPackage(p,'live'));
    assert.match(inbox.packageHold(p),/Keep each bidder/);
    const call=callPreparation(p);
    assert.match(call.team_questions[0],/Which bidder/);
    assert.doesNotMatch(JSON.stringify([call,check]),/Private bidder|Private buyer|Listed Ltd/);
    const held={...p,Contact:{group:'review',label:'Do not contact'}};
    assert.equal(inbox.buyerResearch(held),null);
    assert.match(callPreparation(held).checks[0],/contact block/);
  }
  const same={...site,MainContractor:' PRIVATE   Bidder '};
  assert.equal(inbox.tenderBidderCheck(same),null);
  assert.equal(inbox.buyerResearch(same),'recorded');
  const changed={...same,LastChangedAt:at,LastChangeEvidence:{at,kinds:['contractor']}};
  assert.equal(inbox.tenderBidderCheck(changed).reason,'listing_changed');
  assert.equal(inbox.buyerResearch(changed),'recheck');
  assert.equal(inbox.tenderBidderCheck({...changed,LastChangedAt:'2025-01-04T13:00:00Z'}),null);
  assert.equal(inbox.tenderBidderCheck({...site,Package:null}),null);
  assert.equal(inbox.tenderBidderCheck({...site,Package:{...site.Package,stage:'Live',awarded_to:'Winner'}}),null);
  assert.deepEqual(site,original);
});

test('internal questions separate appointment, buying and delivery without carrying private values',()=>{
  const project={SiteClosed:false, SiteDetailsCheckedAt:'2025-01-01T12:00:00Z',
    Contact:{group:'none'},Package:{stage:'Tender',quote_status:'Pricing',priced_for:'Private bidder'}};
  const questions=extra=>callPreparation({...project,...extra}).team_questions;
  const tender=questions();
  assert.match(tender[0],/another tender round/);
  assert.match(tender[1],/evidence it was submitted/);
  assert.match(tender[2],/buying window/);
  project.Package={...project.Package,stage:'Live',awarded_to:'Private winner',
    quote_status:'Returned',trade_start_quarter:'2027-Q2'};
  const live=questions();
  assert.match(live[0],/different bidder/);
  assert.match(live[1],/acknowledge/);
  assert.match(live[2],/buying decision/);
  assert.doesNotMatch(live.join(' '),/Private|2027/);
  for(const [Contact,expected] of [
    [undefined,/missing/], [{group:'review',label:'Do not contact',queued:true},/contact block/],
    [{group:'review',label:'Check other job'},/other conversation/],
    [{group:'contacted',queued:true},/pending approach/],
  ]) {
    const held=questions({Contact});
    assert.equal(held.length,1);
    assert.match(held[0],expected);
  }
  assert.match(questions({SiteClosed:true})[0],/still open/);
});

test('daily review counts sites before paging, preserves both reasons and never turns a hold into a task',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-07-01T23:30:00Z')});
  const project=(Id,at,group='contacted')=>({
    Id,FirstSeenAt:'2026-06-01T00:00:00Z',DiscoveredAfterBaseline:true,
    Contact:{group,label:group==='review'?'Do not contact':'Call logged',
      next:{label:'Team action',at:'2026-07-01T23:00:00Z'},quoteReview:{at}},
  });
  const held=project('41','2026-07-02','review');
  const both=project('42','2026-07-01T22:59:59Z');
  const later=project('43','2026-07-03','review');
  const read=limit=>bdBrief({projects:[held,later,both]}, {limit});
  const daily=read(1).daily_review;
  assert.equal(daily.total,2);
  assert.deepEqual(daily.examples.map(p=>p.site_id),['42']);
  assert.deepEqual(daily.examples[0].reasons,[
    {label:'Quote review',day:'2026-07-01'},{label:'Team action',day:'2026-07-02'}]);
  const blocked=read(5).daily_review.examples[1];
  assert.equal(blocked.contact,'Do not contact');
  assert.equal(blocked.sitefinder_review,null);
  assert.deepEqual(blocked.reasons,[{label:'Quote review',day:'2026-07-02'}]);
  assert.equal(dailyReview(later,'2026-07-02'),null);
  held.Contact.label='History unavailable';
  assert.throws(()=>read(1),/history/i);
});

test('morning counts match the register across overlapping quotes, held sites and ranked research',t=>{
  const at='2026-07-02T09:00:00Z', today='2026-07-02';
  t.mock.timers.enable({apis:['Date'],now:Date.parse(at)});
  const next={at:'2026-07-01',label:'Team action'};
  const due={at:today};
  const base={SiteClosed:false,FirstSeenAt:at,SiteDetailsCheckedAt:at,DiscoveredAfterBaseline:true};
  const projects=[
    {next,quoteReview:due},
    {next,quoteReview:due,group:'review',label:'Do not contact'},
    {next,quoteReview:{}},
    {next:{...next,at:'2026-07-05'},quoteReview:{}},
    {group:'none',label:'No contact logged'},
    {group:'none',label:'No contact logged'},
  ].map((contact,i)=>({...base,Id:String(i+1),LaId:i===4?'West':'North',
    Contact:{group:'contacted',label:'Call logged',...contact},private_note:'private-note'}));
  const checks=morningChecks(projects,today);
  assert.deepEqual(checks.tasks.map(row=>row.project.Id),['3']);
  assert.deepEqual(checks.tenders.map(row=>row.project.Id),['1','2']);
  assert.deepEqual(checks.undated.map(row=>row.Id),['4']);
  const read=(limit,priorities)=>bdBrief({projects},{limit,priorities});
  const brief=read(1);
  const {guidance,...counts}=brief.morning_counts;
  assert.deepEqual(counts,{team_actions:1,due_quotes:2,undated_quotes:1,research:2,external_tasks:null,tender_board:null});
  assert.equal(brief.daily_review.total,counts.team_actions+counts.due_quotes);
  assert.equal(brief.daily_review.examples.length,1);
  assert.equal(brief.quotes_undated.total,2);
  const daily=read(5).daily_review.examples;
  assert.deepEqual(Object.fromEntries(daily.map(row=>[row.site_id,row.morning_section])),
    {1:'tenders',2:'tenders',3:'tasks'});
  const held=daily.find(row=>row.site_id==='2');
  assert.equal(held.needs_review,true);
  assert.equal(held.sitefinder_review,null);
  assert.doesNotMatch(JSON.stringify(daily),/private-note/);
  assert.equal(read(1,[{location:'West'}]).morning_counts.research,1);
  assert.equal(read(1,[{trade:'Metalwork'}]).morning_counts.research,null);
  projects[0].Contact.label='History unavailable';
  assert.equal(morningChecks(projects,today),null);
  assert.throws(()=>read(1),/history/i);
});

test('last week is the previous complete UK Monday to Sunday for briefing and ranking', t=>{
  const week=today=>inboxRange({period:'last_week'},today);
  assert.deepEqual(week('2026-01-05'),['2025-12-29','2026-01-04']);
  assert.deepEqual(week('2026-01-11'),week('2026-01-05'));
  assert.deepEqual(week('2026-10-26'),['2026-10-19','2026-10-25']);
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-03-29T23:05:00Z')});
  const projects=['2026-03-22T23:59:59Z','2026-03-23T00:00:00Z','2026-03-29T22:59:59Z',
    '2026-03-29T23:00:00Z','2026-03-27T12:00:00Z'].map((FirstSeenAt,i)=>({
      Id:String(40+i),FirstSeenAt,DiscoveredAfterBaseline:i!==4,LaId:'Leeds',
      Contact:{group:'none',label:'No contact logged'},SiteClosed:false,SiteDetailsCheckedAt:FirstSeenAt,
    }));
  const lastImport=Object.freeze({reviewedThrough:'2026-03-28T09:00:00Z'});
  const read=new_since=>bdBrief({projects,lastImport},{new_since,limit:5,priorities:[{location:'Leeds'}]});
  const brief=read('last_week');
  for(const list of [brief.new_projects,brief.new_business_shortlist])
    assert.deepEqual(list.examples.map(p=>p.site_id),['42','41']);
  assert.equal(brief.new_projects.search_projects.new_since,'last_week');
  assert.equal(brief.reviewed_through,lastImport.reviewedThrough);
  assert.deepEqual(read('7').new_projects.examples.map(p=>p.site_id),['43','42']);
});

test('shortlists preserve review precision, missing evidence and manual search boundaries',()=>{
  const cutoff='2025-04-11T10:00:00.123456Z';
  const site={Id:'site43',LaId:'Lambeth',FirstSeenAt:cutoff,DiscoveredAfterBaseline:true,
    SiteClosed:false,SiteDetailsCheckedAt:cutoff,Contact:{group:'none',label:'No contact logged'}};
  const newer={...site,Id:'44',FirstSeenAt:'2025-04-11T10:00:00.123457Z'};
  const read=(rows,rules=[],period='review')=>rankOpportunities(rows,rules,period,cutoff,'2025-04-12');
  assert.deepEqual(read([site,newer]).map(m=>m.project.Id),['44']);
  assert.deepEqual(read([site,newer],[],'yesterday').map(m=>m.project.Id),['44','site43']);
  assert.equal(read([newer,{...site,Contact:undefined}]),null);
  assert.equal(read([newer,{...site,FirstSeenAt:null}]),null);
  assert.equal(read([newer],[{trade:'Metalwork'}]),null);
  assert.equal(read([newer],[{location:'lambeth'}])[0].matched_on.location,'Lambeth');
  assert.equal(conversationReference(site.Id),'CCS 43');
  assert.equal(checkedConversationReference(site),'CCS 43');
  for(const Contact of [undefined,{}, {label:'History unavailable'},
    {label:'Check project reference'}, {label:'Do not contact',referenceConflict:true}])
    assert.equal(checkedConversationReference({...site,Contact}),null);
  assert.equal(conversationReference('44'),'CCS 44');
  for(const id of ['0044','site42?subject=bid','mailto:test@example.test',null])
    assert.equal(conversationReference(id),null);
});

test('agent refuses a different job before returning a correspondence reference',async t=>{
  const server=createSiteFinderMcpServer({client:{workspace:true,getProject:async()=>({Id:'site43',Name:'Other job'})}});
  const agent=new Client({name:'wrong-job',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await agent.close();await server.close()});
  await server.connect(right);
  await agent.connect(left);
  const reply=await agent.callTool({name:'get_project',arguments:{site_id:'42'}});
  assert.equal(reply.isError,true);
  assert.doesNotMatch(JSON.stringify(reply),/Other job|CCS 43/);
});

test('brief ranks all eligible jobs by explicit priorities without changing the chronological list',async t=>{
  const workspace='20000000-0000-4000-8000-000000000001';
  const now=Date.now();
  const rows=Array.from({length:8},(_,i)=>({
    Id:'site'+(i+1),Name:'Test job '+i,LaId:'North',ClientId:3,MainContractorId:i?7:3,
    FirstSeenAt:new Date(now-(i+1)*60000).toISOString(),DiscoveredAfterBaseline:true,
    SiteClosed:false,SiteDetailsCheckedAt:new Date(now).toISOString(),
    Contact:{group:'none',label:'No contact logged'},
    Package:{stage:i===2?'Tender':'Live',trade:'Steelwork'},
  }));
  rows[3].Contact.group='queued';
  rows[4].Contact.next={at:new Date(now).toISOString()};
  rows[5].Package.quote_status='Returned';
  rows[6].Package.check_contractor=true;
  rows[7].Contact={group:'review',label:'Do not contact'};
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,
    listProjects:async()=>({workspace,projects:rows,lastImport:{capturedAt:new Date(now).toISOString()}})}});
  const agent=new Client({name:'shortlist',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await agent.close();await server.close()});
  await server.connect(right);
  await agent.connect(left);
  const priorities=[{main_contractor_id:'7',trade:'steelwork',main_contract_stage:'tender'},
    {main_contractor_id:'7'},{client_id:'3',location:'north'}];
  const call=args=>agent.callTool({name:'get_bd_brief',arguments:{expected_workspace_id:workspace,...args}});
  const read=async args=>{
    const response=await call(args);
    assert.ok(!response.isError,response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
  const settings=shortlistArguments({id:workspace,name:'Private',sample:{subject:'Private'}},'7',
    priorities.map(rule=>({...rule,email:'Private'})));
  assert.deepEqual(settings,{expected_workspace_id:workspace,new_since:'7',priorities});
  assert.equal(shortlistArguments({id:workspace},'7',[]),null);
  assert.equal(shortlistArguments(undefined,'7',priorities),null);
  const pinned=shortlistArguments({id:workspace,stagingRevision:'b'.repeat(40)},'7',priorities);
  assert.equal(pinned.expected_revision,'b'.repeat(40));
  assert.ok((await call(pinned)).isError);
  assert.ok((await call({...settings,expected_workspace_id:'20000000-0000-4000-8000-000000000002'})).isError);
  const limited=await read({...settings,limit:1});
  assert.equal(limited.new_without_contact.examples[0].site_id,'1');
  assert.equal(limited.new_business_shortlist.total,3);
  assert.deepEqual(limited.new_business_shortlist.examples.map(p=>p.site_id),['3']);
  assert.deepEqual(limited.new_business_shortlist.examples[0].matched_on,{...priorities[0],trade:'Steelwork'});
  const shortlist_cursor=limited.new_business_shortlist.next_cursor;
  const more=await read({priorities,shortlist_cursor,limit:2});
  assert.deepEqual(more.new_business_shortlist.examples.map(p=>p.site_id),['2','1']);
  assert.equal(more.new_business_shortlist.next_cursor,null);
  assert.equal(more.new_without_contact.examples[0].site_id,'1');
  // Give the newest site a different weight from the two overlapping
  // criteria. Held, queued and previously priced jobs remain excluded.
  const scored=[{location:'north',points:2},{main_contractor_id:'3',points:7},
    {main_contract_stage:'tender',trade:'steelwork',points:8}];
  const scoreArgs=shortlistArguments({id:workspace},'7',scored);
  assert.deepEqual(scoreArgs.priorities,scored);
  const scoring=await read({...scoreArgs,limit:2});
  const first=scoring.new_business_shortlist;
  assert.equal(first.scoring,'points');
  assert.equal(first.total,3);
  assert.deepEqual(first.examples.map(p=>[p.site_id,p.score]),[['3',10],['1',9]]);
  assert.deepEqual(first.examples[0].ranking_facts,{
    location:'North',main_contractor_id:'7',main_contract_stage:'tender',trade:'Steelwork',
  });
  assert.deepEqual(first.examples[0].contributions,[
    {rule:1,points:2,matched_on:{location:'North'}},
    {rule:3,points:8,matched_on:{main_contract_stage:'tender',trade:'Steelwork'}},
  ]);
  const final=(await read({...scoreArgs,shortlist_cursor:first.next_cursor})).new_business_shortlist;
  assert.deepEqual(final.examples.map(p=>[p.site_id,p.score]),[['2',2]]);
  assert.equal(final.next_cursor,null);
  const ui=rankOpportunities(rows,scored,'7',null,scoring.london_day);
  assert.deepEqual(ui.map(({project,score})=>[project.Id,score]),[['site3',10],['site1',9],['site2',2]]);
  assert.deepEqual(ui.map(r=>r.contributions),[...first.examples,...final.examples].map(r=>r.contributions));
  assert.equal(scoring.new_without_contact.examples[0].site_id,'1');
  assert.equal(scoring.daily_review.total,limited.daily_review.total);
  assert.equal(scoring.quotes_due.total,limited.quotes_due.total);
  for(const changed of [scored.map(r=>({...r,points:r.points+1})),[...scored].reverse(),priorities])
    assert.ok((await call({priorities:changed,shortlist_cursor:first.next_cursor})).isError);
  rows[1].Contact.group='queued';
  assert.ok((await call({...scoreArgs,shortlist_cursor:first.next_cursor})).isError);
  rows[1].Contact.group='none';
  assert.equal(rankOpportunities(rows,[scored[0],priorities[1]],'7',null,scoring.london_day),null);
  assert.equal(shortlistArguments({id:workspace},'7',[{points:6,email:'private'}]),null);
  for(const options of [{},{priorities:[...priorities].reverse()},{priorities,new_since:'30'},
    {priorities,shortlist_cursor:{...shortlist_cursor,offset:2}}])
    assert.ok((await call({shortlist_cursor,...options})).isError);
  rows[2].ProjectType='Education';
  assert.ok((await call({priorities,shortlist_cursor})).isError);
  const byType=shortlistArguments({id:workspace},'7',[{project_type:'Education',location:'north'}]);
  assert.deepEqual(byType.priorities,[{project_type:'Education',location:'north'}]);
  const selected=(await read(byType)).new_business_shortlist;
  assert.deepEqual(selected.examples.map(p=>p.site_id),['3']);
  assert.deepEqual(selected.examples[0].matched_on,{project_type:'Education',location:'North'});
  assert.equal((await read({priorities:[{project_type:'education'}]})).new_business_shortlist.total,0);
  for (const project_type of ['unknown','<invalid>',' Education'])
    assert.ok((await call({priorities:[{project_type}]})).isError);
  delete rows[2].ProjectType;
  assert.equal((await read(byType)).new_business_shortlist.total,0);
  const original=rows[1].Contact;
  rows[1].Contact={group:'review',label:'Do not contact'};
  assert.ok((await call({priorities,shortlist_cursor})).isError);
  rows[1].Contact=original;
  const ranked=async priorities=>(await read({priorities})).new_business_shortlist.examples.map(p=>p.site_id);
  assert.deepEqual(await ranked(priorities),['3','2','1']);
  assert.deepEqual(await ranked([...priorities].reverse()),['1','2','3']);
  assert.deepEqual(await ranked([{main_contractor_id:'3'}]),['1']);
  assert.deepEqual(await ranked([{location:'Nor'}]),[]);
  assert.equal((await read({})).new_business_shortlist,undefined);
  for(const rule of [{},{location:' '},{company:'guess'},{client_id:'03'}])
    assert.ok((await call({priorities:[rule]})).isError);
  delete rows[0].Package;
  assert.equal((await read({priorities})).new_business_shortlist,null);
});

test('page a large shortlist without losing jobs or mixing contractors on a matching register',t=>{
  const now=Date.parse('2026-07-03T12:00:00Z');
  t.mock.timers.enable({apis:['Date'],now});
  const projects=Array.from({length:1001},(_,i)=>({
    Id:'site'+(i+1),FirstSeenAt:new Date(now-i*1000).toISOString(),DiscoveredAfterBaseline:true,
    SiteClosed:false,SiteDetailsCheckedAt:new Date(now).toISOString(),LaId:i%2?'West':'East',
    Contact:{group:'none',label:'No contact logged'},
  }));
  const feed={workspace:'Alder',projects,lastImport:{capturedAt:new Date(now).toISOString()}};
  const options={priorities:[{location:'West'},{location:'East'}],limit:10};
  const page=(shortlist_cursor,source=feed)=>bdBrief(source,{...options,shortlist_cursor}).new_business_shortlist;
  const first=page();
  const staged={...feed,stagingRevision:'a'.repeat(40)};
  const changed={...feed,stagingRevision:'b'.repeat(40)};
  const stagedCursor=page(null,staged).next_cursor;
  assert.throws(()=>page(stagedCursor,changed),/restart/i);
  assert.throws(()=>page(stagedCursor,feed),/restart/i);
  assert.throws(()=>page(first.next_cursor,staged),/restart/i);
  const daily=source=>bdBrief(source,options).daily_review.search_projects.daily_review_digest;
  assert.notEqual(daily(staged),daily(changed));
  assert.notEqual(daily(staged),daily(feed));
  assert.throws(()=>page(first.next_cursor,{...feed,workspace:'Birch'}),/restart/i);
  assert.throws(()=>page(first.next_cursor,{...feed,lastImport:null}),/restart/i);
  const ids=[];
  let current=first;
  while(current){
    assert.equal(current.offset,ids.length);
    assert.equal(current.total,projects.length);
    ids.push(...current.examples.map(p=>Number(p.site_id)));
    assert.ok(ids.length<=projects.length);
    current=current.next_cursor && page(current.next_cursor);
  }
  assert.deepEqual(ids,projects.map((_,i)=>i+1).sort((a,b)=>a%2-b%2 || a-b));
});

test('agent detail and morning list cannot mix imports, reviews or contact holds',async t=>{
  for(const n of [1,2]){
    const workspace='20000000-0000-4000-8000-00000000000'+n;
    const revision=String(n).repeat(40);
    const scope={expected_workspace_id:workspace,expected_revision:revision};
    const stamp='2026-01-01T00:00:00Z';
    const job={Id:'site42',Name:'Private yard '+n,MainContractorId:n,SiteClosed:false,
      FirstSeenAt:stamp,LastChangedAt:stamp,DiscoveredAfterBaseline:true,SiteDetailsCheckedAt:stamp,
      SiteContact:{name:'Private manager',role:'Surveyor'},Contact:{group:'none',label:'No contact logged'}};
    const receipt={capturedAt:stamp,importedAt:stamp,reviewedThrough:null};
    const feed={workspace,projects:[job,{...job,Id:'site43'}],lastImport:receipt};
    let override={},reads=0;
    const client={workspace:true,workspaceId:workspace,revision,
      identity:()=>({workspace_id:workspace,role:'viewer'}),
      listProjects:()=>structuredClone(feed),
      getProject:()=>{
        reads++;
        return {...job,SiteDetailsAvailable:true,SiteManagerFirstName:'Private',SiteManagerLastName:'manager',
          SiteManagerJobTitle:'Surveyor',SiteManagerPhone:'01234',...override};
      }};
    const server=createSiteFinderMcpServer({client});
    const agent=new Client({name:'register-detail',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const open=()=>openWorkspaceSession(agent,workspace,revision);
    const session=await open();
    const morning=await session.read('get_bd_brief');
    feed.lastImport={...receipt,capturedAt:'2026-01-02T00:00:00Z',importedAt:'2026-01-02T00:00:00Z'};
    await assert.rejects(session.read('get_project',{site_id:'42'}),/Discard/);
    await assert.rejects(session.read('search_projects'),/Discard/);
    feed.lastImport=receipt;
    const first=await open();
    const detail=await first.read('get_project',{site_id:'site42'});
    assert.equal(detail.task_context_digest,morning.task_context_digest);
    assert.equal(detail.telephone,'01234');
    assert.equal((await first.read('search_projects')).task_context_digest,detail.task_context_digest);
    feed.lastImport={...receipt,reviewedThrough:stamp};
    await assert.rejects(first.read('get_bd_brief'),/Discard/);
    feed.lastImport=receipt;
    const args={...scope,site_id:'42',task_context_digest:morning.task_context_digest};
    async function refused(input){
      const reply=await agent.callTool({name:'get_project',arguments:input});
      assert.equal(reply.isError,true);
      assert.doesNotMatch(reply.content[0].text,/Private|01234/);
    }
    const before=reads;
    await refused({...args,expected_workspace_id:undefined});
    await refused({...args,expected_revision:undefined});
    assert.equal(reads,before);
    feed.projects[1].Contact={group:'review',label:'Do not contact'};
    await refused(args);
    feed.projects[1].Contact=job.Contact;
    for (override of [{Contact:{group:'review',label:'Do not contact'}},{MainContractorId:n+10},
        {SiteManagerLastName:'New'}, {SiteClosed:true},{SiteDetailsCheckedAt:null},{ProjectType:'Education'},
        {PublicationDate:'2025-02-01'},{Package:{stage:'Tender'}},{LastChangedAt:'2026-01-03T00:00:00Z'}])
      await refused(args);
    override={};
    feed.projects.push({...job,Id:'42'});
    await refused(args);
    feed.projects=feed.projects.slice(1,2);
    await refused(args);
  }
});

test('opening a job requires fresh client, site, programme and activity evidence before drafting',()=>{
  for (const team of ['Alder','Birch']) {
    const listed={Name:team+' Yard',Client:'Example Client',ClientId:10,MainContractor:team,MainContractorId:'2',
      LaId:'Camden',SiteStartDate:'2026-01-01',SiteEndDate:'2027-04-01',Package:null,
      Contact:{group:'none',label:'No contact logged'}};
    const changes=patch=>projectChanges(listed,{...listed,SiteDetailsAvailable:true,...patch});
    const unchanged={client:false,contractor:false,site:false,history:false,package:false};
    assert.deepEqual(changes({ClientId:'10',MainContractorId:2}),unchanged);
    for(const [key,patch] of [
      ['client',{ClientId:11}],['client',{ClientId:undefined}],['client',{Client:'Renamed'}],
      ['contractor',{MainContractorId:3}],['site',{Name:'New yard'}],['site',{LaId:'Kent'}],
      ['site',{SiteStartDate:null}],['site',{SiteEndDate:'2027-03-31'}],
      ['history',{DiscoveredAfterBaseline:false}],['history',{FirstSeenAt:'2026-02-05'}],
      ['history',{Contact:{...listed.Contact,queued:true}}],
      ['history',{Contact:{...listed.Contact,next:{at:'2027-01-15',label:'Call'}}}],
      ['history',{Contact:{...listed.Contact,last:{at:'2026-01-15',label:'Call'}}}],
      ['package',{Package:{stage:'Tender'}}],
    ])assert.deepEqual(changes(patch),{...unchanged,[key]:true});
    assert.deepEqual(changes({SiteDetailsAvailable:false,SiteEndDate:undefined}),unchanged);
  }
});

test('company lists distinguish roles, namesakes and uncertain IDs; unavailable history is not zero',()=>{
  const key=(row,role='Main contractor')=>companyGroupKey(row,role);
  const row={MainContractor:'Example',Client:'Example',MainContractorId:7,ClientId:'7'};
  assert.notEqual(key(row),key(row,'Client'));
  assert.equal(key(row,'Other'),undefined);
  assert.equal(key(row),key({...row,MainContractor:'Renamed',MainContractorId:'7'}));
  assert.notEqual(key(row),key({...row,MainContractorId:8}));
  for(const id of [0,'0','07',' 7','not available',null,Number.MAX_SAFE_INTEGER+1]){
    assert.equal(companySourceId(id),undefined);
    const fallback=key({...row,MainContractorId:id});
    assert.notEqual(fallback,key(row));
    assert.equal(fallback,key({MainContractor:' EXAMPLE '}));
    assert.notEqual(fallback,key({MainContractor:'Other',MainContractorId:id}));
  }
  const held={Contact:{group:'review',label:'Do not contact',contacted:true}};
  assert.equal(companyContactCount([held,{Contact:{group:'queued'}}]),1);
  for(const Contact of [undefined,{group:'review',label:'History unavailable'}])
    assert.equal(companyContactCount([held,{Contact}]),undefined);
});

test('call cards show other listed jobs without guessing a buyer or joining by name',()=>{
  const rows = [1,2,3,4,5,6,7].map(n=>({
    Id:'site'+n, Name:'Job '+n, MainContractor:'Same Name', ClientId:12,
    MainContractorId:n===6?undefined:n===7?99:12,
    FirstSeenAt:'2026-06-0'+n+'T09:00:00Z', DiscoveredAfterBaseline:true,
    Contact:n===2?{group:'contacted',label:'Call logged'}:{group:'none',label:'No contact logged'},
    Package:n===3?{quote_status:'Returned',priced_for:'Unrelated bidder'}:null,
  }));
  const read=()=>taskProjectContext({workspace:'a',projects:rows},['1','6','7','100','1']).other_jobs_by_site;
  const data=read();
  assert.deepEqual(Object.keys(data),['1','6','7']);
  assert.equal(data[6],null);
  assert.equal(data[7].total,0);
  assert.equal(data[1].total,4);
  assert.deepEqual(data[1].examples.map(p=>p.site_id),['5','4','3']);
  assert.deepEqual(data[1].examples.map(p=>p.first_seen_at),
    contractorProjects(rows,rows[0]).slice(0,3).map(p=>p.FirstSeenAt));
  assert.equal(data[1].jobs_with_contact,1);
  assert.equal(data[1].jobs_with_returned_price,1);
  assert.doesNotMatch(JSON.stringify(data),/Unrelated bidder/);
  delete rows[1].Package;
  assert.equal(read()[1].jobs_with_returned_price,null);
});

test('drawer and agent omit disputed references, skip name matches and stop on aliases or incomplete history',()=>{
  const project={Id:'42',MainContractor:'A',MainContractorId:'9',Contact:{group:'none',label:'No contact logged'}};
  const rows=[project,{...project,Id:'43',Contact:{...project.Contact,referenceConflict:true}},
    {...project,Id:'44',MainContractorId:9},{...project,Id:'45',MainContractorId:10,ClientId:9}];
  const read=()=>taskProjectContext({workspace:'a',projects:rows},['42']).other_jobs_by_site['42'];
  assert.deepEqual(contractorProjects(rows,project).map(r=>r.Id),['44']);
  assert.deepEqual(read().examples.map(r=>r.site_id),['44']);
  assert.equal(contractorProjects(rows,{...project,Id:'43'}),null);
  assert.equal(contractorProjects(rows,{...project,MainContractorId:10}),null);
  rows.push({...project,Id:'site42'});
  assert.equal(contractorProjects(rows,project),null);
  assert.throws(read,/Conflicting site/);
  rows[4]={...project,Id:'46',Contact:undefined};
  assert.equal(contractorProjects(rows,project),null);
  assert.throws(read,/history unavailable/);
});

test('company portfolio separates pricing, returns, activity and reviews on listed jobs',()=>{
  const rows=[
    {Package:{quote_status:'Returned',priced_for:'Another contractor'},Contact:{group:'review',contacted:true}},
    {Package:{quote_status:'Pricing'},Contact:{group:'none',label:'No contact logged'}},
    {Package:null,Contact:{group:'contacted'}},
  ];
  assert.deepEqual(portfolioActivity(rows),{jobs_with_contact:2,jobs_with_returned_price:1,
    jobs_still_pricing:1,jobs_needing_review:1});
  assert.equal(portfolioActivity([...rows,{Contact:{group:'none'}}]).jobs_needing_review,2);
  assert.ok(Object.values(portfolioActivity([...rows,{}])).every(v=>v===null));
});

test('Due lists omit held or invalid dates, preserve precision and withhold partial company totals',()=>{
  const project=(Id,at,group='contacted')=>({Id,MainContractorId:7,Contact:{group,next:{at}}});
  const first=project('site1','2026-07-01T12:00:00.123456Z');
  const next=project('site2','2026-07-01T12:00:00.123457Z');
  const day='2026-07-01';
  assert.equal(actionDueBy(project('site3',day),day),true);
  assert.equal(actionDueBy(project('site3',day,'review'),day),false);
  assert.equal(actionDueBy(project('site3','2026-02-29'),day),false);
  assert.deepEqual([next,first].sort(earliestAction),[first,next]);
  assert.equal(contractorHistory([first,next]).get('site2').count,1);
  for(const Contact of [undefined,{group:'review',label:'History unavailable'}])
    assert.equal(contractorHistory([first,next,{Id:'site3',Contact}]).size,0);
});

test('a revised listing date or project type changes the review without restarting discovery',()=>{
  const at='2025-04-07T09:00:00Z',cutoff='2025-04-05T11:00:00Z';
  for(const [kind,label,prompt] of [
    ['publication','Publication date',/First seen/],
    ['project_type','Project type',/shortlist criteria/],
  ]){
    const project={Id:'site7000',FirstSeenAt:'2025-01-01T10:00:00Z',DiscoveredAfterBaseline:true,
      PublicationDate:'2025-04-06',ProjectType:'Education',LastChangedAt:at,
      LastChangeEvidence:{at,kinds:[kind]}};
    const check=inbox.changeReview(project);
    assert.deepEqual(check.labels,[label]);
    assert.match(check.check,prompt);
    assert.equal(check.contact_authorised,false);
    assert.equal(inbox.discoveredAfter(project,cutoff),false);
    assert.equal(inbox.updatedAfter(project,cutoff),true);
    assert.deepEqual(registerCatchUp([project],'2025-04-08',cutoff),{period:'review',arrivals:0,changes:1});
    assert.equal(inbox.updatedAfter(project,at),false);
  }
});

test('only validated marker facts establish publication date and project type',()=>{
  const receipt={capturedAt:'2026-07-01T23:15:00Z'};
  const read=marker=>sourceMarkerFacts(marker,'site42',receipt);
  const valid={PublicationDate:'2026-07-02',ProjectType:'Health & care'};
  assert.deepEqual(read({...valid,Id:'site42',extra:'private'}),valid);
  assert.deepEqual(read({...valid,Id:'site43'}),{});
  assert.deepEqual(read({...valid,held:true}),{});
  assert.deepEqual(read({LastVisitDate:'2026-06-01',Name:'School',sector:'Education'}),{});
  for (const PublicationDate of ['2026-07-03','2026-02-29','2026-07-01T23:00:00Z',20260701,null])
    assert.deepEqual(read({...valid,PublicationDate}),{ProjectType:valid.ProjectType});
  for (const ProjectType of ['','unknown','Unknown','Housing ','a'.repeat(81),'Private@example.test',
    'Office\nBlock','https://example.test',{},['Housing'],12,null])
    assert.deepEqual(read({...valid,ProjectType}),{PublicationDate:valid.PublicationDate});
});

test('API and agent: two contractors catch up without misclassifying old or contacted jobs',async t=>{
  const env=process.env;
  process.env={NODE_ENV:'production',SITEFINDER_ACCESS_MODE:'workspace',
    SITEFINDER_WORKSPACE_HISTORY:'enabled',SITEFINDER_WORKSPACE_IMPORTS:'enabled',
    SITEFINDER_WORKSPACE_REVIEWS:'enabled',VITE_SUPABASE_URL:'http://127.0.0.1:57981',
    VITE_SUPABASE_PUBLISHABLE_KEY:'fixture'};
  t.after(()=>{process.env=env});
  const now='2026-07-03T09:00:00Z';
  const cutoff='2026-07-01T22:59:59.123456Z';
  t.mock.method(Date,'now',()=>Date.parse(now));
  const request=globalThis.fetch;
  const user='10000000-0000-4000-8000-000000000001';
  const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
  const views=teams.map((workspace_id,i)=>({workspace_id,
    focus:{locations:[],project_types:[],contractor_ids:[],time_zone:i?'Europe/Dublin':'Europe/London',
      research_companies:['Fictional Supplies','Independent Works'],
      packages:[i?{trade:'Groundworks',roles:['Buyer']}:{trade:'Flooring',roles:['Estimator']}],
      crm:i?'not_configured':'external',mail:i?'not_configured':'external'},
    morning:i ? {task_source:'not_configured',order:['discovery','tenders','tasks']}
      : {task_source:'external',order:['tasks','tenders','discovery']},
    views:[{
      name:i?'Early works':'Finishes',new_since:'30',priorities:[{project_type:i?'Health & care':'Education'}],
    }]}));
  process.env.SITEFINDER_SHORTLIST_VIEWS=JSON.stringify({origin:process.env.VITE_SUPABASE_URL,workspaces:views});
  let outage=false, role='admin', heldTeam, pendingTeam, withTasks=false, queuedCallTeam, changeFault, unresolvedTeam, conflict;
  let changeReview=false, reviewed=cutoff, withAssignments=false;
  const reviewWrites=[];
  let extraReviewTeam;
  let missingDate=false, empty=false, omitActive=false, changeCount=false;
  let accepted=4;
  let badJoin=false, researchRoleChange=false, ambiguousDomain=false;
  let workspaceOrigin, changeRole=false, wrongIdentity=false, disputedTeam;
  const forwarded=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const {origin,pathname,searchParams:q}=new URL(url);
    if(origin==='http://127.0.0.1:8787' && workspaceOrigin) {
      assert.ok(['/api/projects','/api/workspace/identity','/api/workspace/research/coverage'].includes(pathname));
      const headers=new Headers(init.headers);
      assert.equal(headers.get('authorization'),'Bearer synthetic');
      if (pathname==='/api/projects') forwarded.push(headers.get('X-SiteFinder-Workspace'));
      else assert.ok(teams.includes(headers.get('X-SiteFinder-Workspace')));
      return request(workspaceOrigin+pathname,init);
    }
    assert.equal(origin,'http://127.0.0.1:57981');
    if(pathname==='/auth/v1/user')return Response.json({id:user,is_anonymous:false});
    if(pathname==='/rest/v1/tenants'){
      const id=teams.find(value=>q.get('id')==='eq.'+value);
      assert.ok(id);
      assert.equal(q.get('select'),'id,name');
      if (changeRole) role='viewer';
      return Response.json([{id:wrongIdentity ? teams[1-teams.indexOf(id)] : id,name:'Same name'}]);
    }
    if(pathname==='/rest/v1/tenant_members' && !q.has('tenant_id'))
      return Response.json(teams.map(tenant_id=>({tenant_id,role})));
    if(pathname==='/rest/v1/workspace_register_reviews' && init.method==='POST'){
      reviewWrites.push(JSON.parse(init.body));
      return new Response(null,{status:201});
    }
    const tenant_id=teams.find(id=>q.get('tenant_id')==='eq.'+id);
    assert.ok(tenant_id);
    const team=tenant_id===teams[0]?'Alder':'Birch';
    const rows=data=>Response.json(data.map(row=>({...row,tenant_id})),{
      headers:{'Content-Range':data.length?'0-'+(data.length-1)+'/'+data.length:'*/0'}});
    switch(pathname){
      case '/rest/v1/tenant_members':return rows([{role}]);
      case '/rest/v1/research_tasks':
        return rows([1,2].map(n=>({id:'task'+n,company_id:'org'+n,run_id:'run',
          company_name:'Fictional Supplies',domain:n===2 && ambiguousDomain ? 'different.test':'first.test'})));
      case '/rest/v1/research_candidates':
        assert.equal(q.get('select'),'tenant_id,id,run_id,task_id,company_id,job_title,review_status,created_at,crm_comparison,email_status,source_kind');
        if (researchRoleChange) role='viewer';
        return rows([1,2].map(n=>({id:'candidate'+n,run_id:'run',task_id:'task'+n,company_id:badJoin?'other':'org'+n,
          job_title:n===1?'Estimator':'Buyer',review_status:n===2?'rejected':team==='Alder'?'pending':'approved',
          crm_comparison:n===1?'already_in_attio':'conflicting_multiple_matches',
          email_status:n===2?'licensed_business_email_found':'public_email_found',
          source_kind:team==='Alder' && n===2?'apollo':'private-source',
          created_at:now,name:'secret name',source_url:'private',evidence_excerpt:'private'})));
      case '/rest/v1/workspace_imports':return rows([{captured_at:now,imported_at:now,baseline:false,
        accepted,new_projects:0,changed_projects:0}]);
      case '/rest/v1/workspace_register_reviews':
        assert.equal(q.get('user_id'),'eq.'+user);
        return rows([{user_id:user,workspace_imports:{imported_at:reviewed}}]);
      case '/rest/v1/ccs_projects': {
        if(empty)return rows([]);
        if(changeCount) accepted=3;
        if(changeReview) reviewed=now;
        if(changeFault==='old' && q.get('select')?.includes('last_changed_at'))
          return Response.json({code:'42703',message:'Missing column'},{status:400});
        const selection=q.get('project_id');
        // Inactive keys appear only in the complete history read. Reverse
        // the disputed site between tenants sharing the same active IDs.
        const old=disputedTeam===tenant_id && !q.has('is_active')
          ? [{project_id:team==='Alder'?'\u00a0SiTe0044\t':'43',site_closed:true}] : [];
        return rows([cutoff,'2026-07-01T22:59:59.123457Z','2026-07-01T23:00:00Z','2026-06-01T12:00:00Z']
          .map((first_seen_at,i)=>({project_id:'site'+(42+i),first_seen_at:missingDate && i===1 ? null : first_seen_at,discovered_after_baseline:i!==3,
            last_changed_at:changeFault==='old' ? undefined : changeFault && i===3 ? changeFault :
              i!==0 ? now : team==='Alder' ? '2026-07-01T22:59:59.123457Z' : cutoff,
            marker_email:'buyer@example.test',
            package:i!==1 ? null : {tenant_id,project_id:'site43',trade:'Decorating',stage:'Tender',
              stage_source:'Fixture',awarded_to:null,quote_status:null,priced_for:null,quote_source:null,
              buyer:'Recorded',buyer_source:'Team'},
            source_data:{MainContractor:team+' Build',MainContractorId:i===0?2:1,
              Client:team+' Build',ClientId:i===2?'2':'1',LaId:'Camden',Name:team+i,
              ...(i===0 || i===2 ? {ProjectType:team==='Alder'?'Education':'Health & care',
                PublicationDate:i===0?'2026-06-30':'2025-10-18'} :
                i===1 ? {ProjectType:{text:'hidden-type'},PublicationDate:'2026-02-29'} : {})},
            detail_data:{SiteClosed:false,PublicationDate:'2001-01-01',ProjectType:'Wrong source',
              LastVisitDate:'2026-02-01'},site_closed:false,detail_last_checked_at:now}))
          .filter(row=>!omitActive || row.project_id!=='site45')
          .filter(row=>!selection||selection==='in.('+row.project_id.slice(4)+','+row.project_id+')').concat(old));
      }
      case '/rest/v1/outreach_communications':{
        const events=[{id:'call',project_id:team==='Alder'?'site43':'site44',
          channel:'phone',status:'logged',occurred_at:now}];
        if (['bounce','local-bounce'].includes(conflict) && unresolvedTeam===tenant_id)
          events.push({id:'delivery',project_id:conflict==='bounce'?'inactive':'site42',
            outreach_lead_id:'older',channel:'email',direction:'outbound',status:'bounced',occurred_at:'2026-06-02T12:00:00Z'});
        return rows(events);
      }
      case '/rest/v1/outreach_suppressions':
        if(outage)return Response.json({message:'offline'},{status:400});
        return rows([]);
      case '/rest/v1/lead_tracking':return rows(withAssignments ? [
        {project_id:'site42',stage:'new',assigned_to:team==='Alder'?user:'10000000-0000-4000-8000-000000000002',
          assigned_email:null,updated_at:now},
        {project_id:'site43',stage:'new',assigned_email:'private@example.test',updated_at:now},
      ] : withTasks ? [
        {project_id:'site42',stage:'new',next_action_at:'2026-07-03T23:00:00Z'},
        {project_id:'site44',stage:'new',next_action_at:'2026-07-03T22:59:59Z'},
        {project_id:'site45',stage:'new',next_action_at:'2026-07-01T11:00:00Z'},
      ] : []);
      case '/rest/v1/outreach_reply_outcomes':
        assert.equal(q.get('select'),'tenant_id,id,project_id,outreach_lead_id');
        return rows(conflict==='outcome' && unresolvedTeam===tenant_id
          ? [{id:'reply',project_id:'inactive',outreach_lead_id:'older'}]:[]);
      case '/rest/v1/outreach_leads':
        if(q.has('or')){
          const flag=q.get('or')==='(reply_message_id.not.is.null,reply_outcome.not.is.null)'?'reply':'dispatch';
          if(flag==='dispatch')assert.equal(q.get('or'),'(send_claimed_at.not.is.null,send_error.not.is.null)');
          assert.equal(q.get('select'),'tenant_id,id');
          return rows((conflict===flag || conflict==='local') && unresolvedTeam===tenant_id?[{id:'older'}]:[]);
        }
        if(extraReviewTeam===tenant_id)return rows([{
          id:'extra',project_id:'site44',recipient_email:'private-other@example.test',status:'sent',
          sent_at:'2026-06-30T09:00:00Z',gmail_message_id:'private-message',gmail_thread_id:'private-thread',
          follow_up_enabled:true,follow_up_step:0,next_follow_up_at:'2026-07-02T11:00:00Z',
        }]);
        if(unresolvedTeam)return rows([{
          id:'older',project_id:['local','local-bounce'].includes(conflict)?'site42':'inactive',recipient_email:'Buyer@example.test',status:'sent',
          sent_at:'2026-06-01T12:00:00Z',gmail_message_id:'private-receipt',
        }]);
        if(queuedCallTeam===tenant_id)return rows([{
          id:'pending',project_id:team==='Alder'?'site43':'site44',recipient_email:'buyer@example.test',status:'queued'}]);
        if(pendingTeam===tenant_id)return rows([{
          id:'queue',project_id:'inactive',recipient_email:' Buyer@example.test ',status:'queued'}]);
        return rows(heldTeam===tenant_id?[{
        id:'older',project_id:'inactive',recipient_email:'Buyer@example.test',status:'sent',
        sent_at:'2026-06-01T12:00:00Z',gmail_message_id:null,
      }]:[]);
      default:throw Error('Unexpected path');
    }
  });
  let app;
  t.mock.method(express.application,'listen',function(){app=this});
  await import('./server.js?discovery-test');
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  process.env.SITEFINDER_SYNTHETIC_PACKAGES='enabled';
  await import('./server.js?discovery-packages');
  const withPackages=createServer(app);
  await new Promise(resolve=>withPackages.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>withPackages.close(resolve)));
  workspaceOrigin='http://127.0.0.1:'+withPackages.address().port;
  const httpTool=async (workspace,status,params)=>{
    const result=await request(workspaceOrigin+'/mcp',{
      method:'POST',headers:{Authorization:'Bearer synthetic',Accept:'application/json, text/event-stream',
        'Content-Type':'application/json',...(workspace?{'X-SiteFinder-Workspace':workspace}:{})},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params}),
    });
    assert.equal(result.status,status);
    if(status===200)return (await result.json()).result;
  };
  const httpBrief=(workspace,status=200,ids,expected_workspace_id=workspace)=>httpTool(workspace,status,
    ids ? {name:'get_task_project_context',arguments:{site_ids:ids,expected_workspace_id}}
      : {name:'get_bd_brief',arguments:{expected_workspace_id}});
  const identity=(id,status=200)=>httpTool(id,status,{name:'get_workspace_context',arguments:{}});
  await identity(null,403);
  await httpBrief(null,403);
  const taskIds=['site44','9007199254740993','43','44'];
  await httpBrief(null,403,taskIds);
  assert.deepEqual(forwarded,[]);
  for(const [i,id] of teams.entries()){
    const team=i?'Birch':'Alder';
    assert.deepEqual(JSON.parse((await identity(id)).content[0].text),
      {workspace_id:id,workspace_name:'Same name',role:'admin',supports_partial_discovery:true,workspace_morning:views[i].morning,workspace_focus:views[i].focus});
    changeRole=true;
    assert.ok((await identity(id)).isError);
    changeRole=false;
    assert.deepEqual(JSON.parse((await identity(id)).content[0].text),
      {workspace_id:id,workspace_name:'Same name',role:'viewer',supports_partial_discovery:true,workspace_morning:views[i].morning,workspace_focus:views[i].focus});
    role='admin';
    wrongIdentity=true;
    assert.ok((await identity(id)).isError);
    wrongIdentity=false;
    for(const [name,args] of [['get_bd_brief',{}],['get_task_project_context',{site_ids:taskIds}]]){
      assert.ok((await httpTool(id,200,{name,arguments:args})).isError);
    }
    for (const name of ['get_project','search_projects','list_contractors','list_locations','sitefinder_status']) {
      const args={expected_workspace_id:teams[1-i],...(name==='get_project'?{site_id:'44'}:{})};
      const rejected=await httpTool(id,200,{name,arguments:args});
      assert.ok(rejected.isError,name+' must stop on workspace change');
      assert.match(rejected.content[0].text,/Workspace changed/);
    }
    for (const wrong of [teams[1-i],null]) {
      for (const ids of [taskIds,undefined]) {
        const rejected=await httpBrief(id,200,ids,wrong);
        assert.ok(rejected.isError,'A changed workspace must stop the task briefing');
        assert.doesNotMatch(rejected.content[0].text,/Alder|Birch/);
      }
    }
    assert.deepEqual(forwarded,[]);
    const checkCompany=(company_check,patch={})=>httpTool(id,200,{name:'list_contractors',
      arguments:{expected_workspace_id:id,company_check,...patch}});
    const criteria={company:'Fictional Supplies',role:'estimating'};
    for (const access of ['admin','viewer']) {
      role=access;
      const response=await checkCompany(criteria);
      assert.ok(!response.isError,response.content[0].text);
      assert.doesNotMatch(response.content[0].text,/secret|Fictional|first.test|private|candidate1|Estimator/);
      const result=JSON.parse(response.content[0].text);
      assert.equal(result.workspace_id,id);
      assert.equal(result.company_check.records,1);
      assert.equal(result.company_check.decisions[i?'approved':'pending'],1);
      assert.equal(result.company_check.latest_found_day,'2026-07-03');
      const review=result.company_check.before_lookup;
      assert.deepEqual(review.company,{findings:2,in_role:1,excluded:1,undecided:i?0:1,undated:0,latest_age_days:0,
        crm_match:1,crm_unresolved:1,email_evidence:2,licensed:1,apollo:i?0:1});
      assert.equal(review.lookup_authorised,false);
      assert.equal(review.proposed_max_credits,null);
    }
    role='admin';
    assert.deepEqual(forwarded,[]);
    assert.ok((await checkCompany(criteria,{expected_workspace_id:teams[1-i]})).isError);
    assert.ok((await checkCompany(criteria,{query:'other'})).isError);
    assert.ok((await checkCompany(criteria,{expected_workspace_id:undefined})).isError);
    const coverage=async details=>JSON.parse((await checkCompany(details)).content[0].text).company_check;
    const trade=views[i].focus.packages[0].trade;
    const overview=(patch={})=>httpTool(id,200,{name:'list_contractors',
      arguments:{expected_workspace_id:id,research_trade:trade,...patch}});
    const teamReview=async(patch)=>{
      const response=await overview(patch);
      assert.ok(!response.isError,response.content[0].text);
      assert.doesNotMatch(response.content[0].text,/secret|first\.test|private|candidate1|https?:/);
      return JSON.parse(response.content[0].text).team_research;
    };
    assert.deepEqual((await teamReview()).companies,[
      {company:'Fictional Supplies',state:'matched',title_states:[i?'rejected_only':'review_required']},
      {company:'Independent Works',state:'unmatched',title_states:['no_finding']},
    ]);
    const dated=await teamReview({research_since:'2026-07-03'});
    assert.equal(dated.research_since,'2026-07-03');
    assert.deepEqual(dated.companies.map(row=>row.date_checks),[[i?null:{before:0,since:1,undated:0}],[null]]);
    for (const patch of [{query:''},{portfolio_role:'client'},{company_check:criteria},{limit:1},
      {research_since:'2026-02-29'},{research_since:'2099-01-01'},{research_since:'2025-01-01',research_trade:undefined},
      {research_trade:'Unconfigured'},{expected_workspace_id:undefined},{expected_workspace_id:teams[1-i]}])
      assert.ok((await overview(patch)).isError);
    const targeted=await coverage({...criteria,trade});
    assert.equal(targeted.records,i?0:1);
    assert.equal(targeted.before_lookup.company.findings,2);
    assert.equal(targeted.trade,trade);
    assert.deepEqual(targeted.title_checks,[{title:i?'Buyer':'Estimator',approved:0,to_review:i?0:1,
      rejected:i?1:0,undated:0,latest_found_day:i?null:'2026-07-03',state:i?'rejected_only':'review_required'}]);
    assert.equal((await coverage({company:'unlisted',trade})).title_checks[0].state,'no_finding');
    assert.ok((await checkCompany({...criteria,trade:views[1-i].focus.packages[0].trade})).isError);
    const proposal={provider:'lusha',max_credits:2};
    const plan=(await coverage({...criteria,proposal})).before_lookup;
    assert.equal(plan.proposed_max_credits,2);
    assert.equal(plan.check_provider_overlap,true);
    assert.equal(plan.field_change_authorised,false);
    assert.equal(plan.prior_charges,'unknown');
    assert.ok((await checkCompany({...criteria,proposal:{...proposal,approved:true}})).isError);
    assert.ok((await checkCompany({...criteria,proposal:{...proposal,max_credits:-1}})).isError);
    assert.equal((await coverage({company:criteria.company})).decisions.rejected,1);
    assert.equal((await coverage({company:'unlisted'})).state,'unmatched');
    ambiguousDomain=true;
    assert.deepEqual((await teamReview()).companies[0],{company:'Fictional Supplies',state:'ambiguous',title_states:null});
    assert.equal((await coverage({...criteria,trade})).title_checks,null);
    assert.equal((await coverage({...criteria,trade,domain:'first.test'})).title_checks[0].state,
      i?'no_finding':'review_required');
    assert.equal((await coverage(criteria)).decisions,null);
    assert.equal((await coverage(criteria)).before_lookup.company,null);
    const narrowed=(await coverage({...criteria,domain:'first.test'})).before_lookup;
    assert.equal(narrowed.other_domains,true);
    assert.equal(narrowed.company.apollo,0);
    assert.equal(narrowed.company.findings,1);
    assert.equal((await coverage({...criteria,domain:'first.test'})).records,1);
    ambiguousDomain=false;
    badJoin=true;
    assert.ok((await checkCompany(criteria)).isError);
    badJoin=false;
    researchRoleChange=true;
    assert.ok((await checkCompany(criteria)).isError);
    researchRoleChange=false;
    role='admin';
    const replyBrief=await httpBrief(id);
    assert.ok(!replyBrief.isError,replyBrief.content[0].text);
    assert.deepEqual(forwarded.splice(0),[id]);
    const viaHttp=JSON.parse(replyBrief.content[0].text);
    assert.equal(viaHttp.workspace_id,id);
    assert.deepEqual(viaHttp.workspace_shortlists,views[i].views);
    assert.deepEqual(viaHttp.workspace_morning,views[i].morning);
    assert.deepEqual(viaHttp.workspace_focus,views[i].focus);
    assert.equal(viaHttp.morning_counts.external_tasks,null);
    assert.equal(viaHttp.morning_counts.research,viaHttp.new_without_contact.total);
    assert.equal(viaHttp.buyer_checks.search_projects.expected_workspace_id,id);
    assert.equal(viaHttp.new_without_contact.examples[0].project,team+(i?1:2));
    assert.deepEqual(viaHttp.buyer_checks.examples.map(p=>p.project),[team+'2',team+'0',team+'3']);
    assert.doesNotMatch(replyBrief.content[0].text,/example\.test|gmail_message_id/);
    const taskContext=async()=>{
      const result=await httpBrief(id,200,taskIds);
      assert.deepEqual(forwarded.splice(0),[id]);
      assert.ok(!result.isError);
      assert.doesNotMatch(result.content[0].text,/example\.test|gmail_message_id/);
      const {results,capture_today,task_context_digest,call_preparation_by_site:cards,
        conversation_lookup_by_site:lookup,other_jobs_by_site:others}=JSON.parse(result.content[0].text);
      assert.deepEqual(Object.keys(others),['43','44']);
      for (const [site,other] of Object.entries(others)) {
        assert.equal(other.total,2);
        assert.deepEqual(other.search_all_including_current,{expected_workspace_id:id,main_contractor_id:'1',task_context_digest});
        assert.deepEqual(other.examples.map(p=>p.project),[team+(site==='43'?2:1),team+'3']);
        assert.ok(other.examples.every(p=>p.needs_review===(heldTeam===id)));
      }
      assert.deepEqual(Object.keys(cards),['43','44']);
      assert.deepEqual(Object.keys(lookup),['43','44']);
      for(const [site,entry] of Object.entries(lookup)){
        assert.equal(entry.reference,'CCS '+site);
        assert.equal(entry.thread_verified,false);
        assert.match(entry.guidance,/bidder and scope/);
        assert.doesNotMatch(JSON.stringify(entry),/@|https?:|mailto:|Alder|Birch/);
      }
      for (const card of Object.values(cards)) {
        assert.equal(card.external_history,'not_checked');
        assert.match(card.handover,/agreed callback/);
        assert.equal(card.checks.some(check=>check.includes('other job')),heldTeam===id);
      }
      assert.equal(capture_today,true);
      assert.deepEqual(results.map(p=>p.project),[team+'2',undefined,team+'1',team+'2']);
      assert.deepEqual(results[1],{matched:false,site_id:taskIds[1]});
      assert.deepEqual(results[0],results[3]);
      return results;
    };
    const tasks=await taskContext();
    assert.equal(tasks[0].main_contractor_id,'1');
    assert.equal(tasks[2].main_contractor_id,'1');
    assert.equal(tasks[i?0:2].contact,'Call logged');
    assert.equal(tasks[2].buyer_check,'recorded');
    for (const invalid of [['wrong'],['0042'],[42],[],Array(26).fill('42')])
      assert.ok((await httpBrief(id,200,invalid)).isError);
    assert.deepEqual(forwarded,[]);
    const api=async (args,status=200,instance=server)=>{
      const res=await request('http://127.0.0.1:'+instance.address().port+'/api/projects?'+new URLSearchParams(args),
        {headers:{Authorization:'Bearer synthetic','X-SiteFinder-Workspace':id}});
      assert.equal(res.status,status,JSON.stringify(args));
      return res.json();
    };
    const fingerprint=settingsVersion('http://127.0.0.1:57981',id,views[i]);
    for (const access of ['viewer','member','admin']) {
      role=access;
      const feed=await api({});
      assert.deepEqual(feed.shortlistProfile,views[i]);
      assert.equal(feed.settingsVersion,access==='admin'?fingerprint:undefined);
      const response=await request('http://127.0.0.1:'+server.address().port+'/api/workspace/access',
        {headers:{Authorization:'Bearer synthetic','X-SiteFinder-Workspace':id}});
      assert.equal(response.status,200);
      const heartbeat=await response.json();
      assert.equal(heartbeat.settingsVersion,feed.settingsVersion);
      assert.equal(heartbeat.profileDigest,feed.profileDigest);
      if(access!=='admin'){
        assert.match(feed.profileDigest,/^[a-f0-9]{64}$/);
        assert.notEqual(feed.profileDigest,fingerprint);
      }
    }
    const getProject=async number=>{
      const res=await request('http://127.0.0.1:'+server.address().port+'/api/projects/'+number,
        {headers:{Authorization:'Bearer synthetic','X-SiteFinder-Workspace':id}});
      assert.equal(res.status,200);
      return res.json();
    };
    const mcp=createSiteFinderMcpServer({client:{workspace:true,workspaceId:id,listProjects:()=>api({}),getProject}});
    const agent=new Client({name:'discovery',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    await mcp.connect(right);
    await agent.connect(left);
    t.after(async()=>{await agent.close();await mcp.close()});
    const search=args=>agent.callTool({name:'search_projects',arguments:args});
    const briefing=(args={})=>agent.callTool({name:'get_bd_brief',arguments:{expected_workspace_id:id,...args}});
    const brief=async(args)=>{
      const result=await briefing(args);
      assert.ok(!result.isError,result.content[0].text);
      assert.doesNotMatch(result.content[0].text,/buyer@example.test|gmail_message_id|inactive/i);
      assert.ok(!result.content[0].text.includes(i?'Alder':'Birch'));
      return JSON.parse(result.content[0].text);
    };
    const companies=async(query=team)=>{
      const result=await agent.callTool({name:'list_contractors',arguments:{query}});
      assert.ok(!result.isError);
      return JSON.parse(result.content[0].text).contractors;
    };
    const groups=await companies();
    disputedTeam=id;
    const disputed=i?'43':'44', other=i?'44':'43';
    assert.equal((await api({contact:'new_uncontacted',new_since:'review'})).total,0);
    assert.equal((await brief()).new_without_contact.total,0);
    const held=await getProject(disputed);
    assert.equal(held.Contact.label,'Check project reference');
    assert.equal(held.Contact.group,'review');
    assert.equal((await getProject(other)).Contact.label,'Call logged');
    const card=await agent.callTool({name:'get_project',arguments:{site_id:disputed}});
    assert.ok(!card.isError);
    assert.equal(JSON.parse(card.content[0].text).conversation_lookup,null);
    const linked=await httpBrief(id,200,[disputed,other]);
    assert.deepEqual(forwarded.splice(0),[id]);
    const context=JSON.parse(linked.content[0].text);
    assert.deepEqual(context.results[0],{matched:false,site_id:disputed,reason:'Check project reference'});
    assert.equal(context.results[1].matched,true);
    assert.ok(!context.conversation_lookup_by_site[disputed]);
    assert.ok(!context.call_preparation_by_site[disputed]);
    disputedTeam=teams[1-i];
    assert.equal((await getProject(disputed)).Contact.group,'none');
    disputedTeam=undefined;
    assert.ok(groups.every(g=>g.jobs_with_returned_price===null && g.jobs_still_pricing===null));
    assert.deepEqual(groups.map(g=>[g.main_contractor_id,g.active_projects,g.jobs_with_contact,g.buyer_checks]),
      [['1',3,1,null],['2',1,0,null]]);
    assert.ok(groups.every(g=>g.contractor===team+' Build'&&!g.name_match_only));
    assert.deepEqual(await companies(i?'Alder':'Birch'),[]);
    const open=async (site_id,label,review,logged)=>{
      const detail=await getProject(site_id);
      assert.equal(detail.Contact?.label,label);
      const reply=await agent.callTool({name:'get_project',arguments:{site_id}});
      assert.ok(!reply.isError);
      const project=JSON.parse(reply.content[0].text);
      assert.equal(project.project_contact_history,label);
      assert.equal(project.call_preparation.external_history,'not_checked');
      assert.equal(project.call_preparation.checks.some(check=>check.includes('other job')),label==='Check other job');
      if (label==='History unavailable') {
        assert.match(project.call_preparation.checks[0],/hold/);
        assert.equal(project.conversation_lookup,null);
      } else {
        assert.equal(project.conversation_lookup.reference,'CCS '+site_id.replace(/^site/,''));
        assert.equal(project.conversation_lookup.thread_verified,false);
      }
      assert.equal(project.needs_review,review);
      assert.equal(project.contact_logged,logged);
      assert.equal(project.next_action,null);
      assert.equal(project.ccs_record.Contact,undefined);
      assert.doesNotMatch(JSON.stringify([detail,project]),/buyer@example.test|inactive/i);
    };
    const type=i?'Health & care':'Education';
    // Site 44 has the oldest publication date but the newest first-seen time.
    const source=await getProject('44');
    assert.equal(source.ProjectType,type);
    assert.equal(source.PublicationDate,'2025-10-18');
    const detailReply=await agent.callTool({name:'get_project',arguments:{site_id:'44',expected_workspace_id:id}});
    const detailFacts=JSON.parse(detailReply.content[0].text);
    for (const row of [detailFacts,tasks[0],(await brief()).new_projects.examples[0]]) {
      assert.equal(row.project_type,type);
      assert.equal(row.publication_date,'2025-10-18');
      assert.equal(row.first_seen_at,'2026-07-01T23:00:00Z');
    }
    for (const site_id of ['43','45']) {
      const missing=await getProject(site_id);
      assert.equal(missing.PublicationDate,undefined);
      assert.equal(missing.ProjectType,undefined);
      const reply=await agent.callTool({name:'get_project',arguments:{site_id}});
      const facts=JSON.parse(reply.content[0].text);
      assert.equal(facts.publication_date,null);
      assert.equal(facts.project_type,null);
      assert.doesNotMatch(JSON.stringify([missing,facts]),/Wrong source|hidden-type|2001-01-01|2026-02-29/);
    }
    for (const project_type of ['','<invalid>','a'.repeat(81)]) {
      await api({project_type},400);
      assert.ok((await search({project_type})).isError);
    }
    await api('project_type=Education&project_type=unknown',400);
    for (const [args,expected] of [
      [{},[2,1,0,3]],
      [{project_type:type},[2,0]],
      [{project_type:type,new_since:'yesterday'},[2]],
      [{project_type:type.toLowerCase()},[]],
      [{project_type:i?'Education':'Health & care'},[]],
      [{project_type:'unknown'},[1,3]],
      [{main_contractor_id:tasks[0].main_contractor_id},[2,1,3]],
      [{new_since:'review',contact:'new_uncontacted'},i?[1]:[2]],
      [{updated_since:'review'},i?[3]:[3,0]],
      [{updated_since:'yesterday'},[]],
      [{updated_since:'last_week'},[]],
      [{updated_since:'30'},[3]],
      [{updated_since:'custom',updated_from:'2026-07-02',updated_to:'2026-07-03'},[1,3]],
      [{updated_since:'custom',updated_from:'2026-07-03',updated_to:'2026-07-03'},[2,1,3]],
      [{contact:'contacted'},i?[2]:[1]],
      [{contact:'unknown'},[]],
      [{contact:'no_contact_logged'},i?[1,0,3]:[2,0,3]],
      [{contact:'no_contact_logged',updated_since:'30'},[3]],
      [{new_since:'yesterday',location:'cam',contractor:team},[2]],
      [{contractor:team,exact_match:true},[]],
      [{main_contractor_id:'2'},[0]],
      [{client_id:'2'},[2]],
      [{main_contractor_id:'1',client_id:'1'},[1,3]],
      [{main_contractor_id:'2',client_id:'2'},[]],
      [{main_contractor_id:'1',new_since:'review',contact:'new_uncontacted'},i?[1]:[2]],
      [{location:'Camden',exact_match:true,seen_from:'2026-07-02',seen_to:'2026-07-02'},[2]],
      [{new_since:'7'},[2,1,0]],
      [{new_since:'last_week'},[]],
    ]){
      const names=expected.map(n=>team+n);
      assert.deepEqual((await api(args)).projects.map(p=>p.Name),names);
      const report=await search(args);
      assert.ok(!report.isError);
      const matches=JSON.parse(report.content[0].text).projects;
      assert.deepEqual(matches.map(p=>p.project_name),names);
      if (args.project_type===type) {
        assert.ok(matches.every(p=>p.project_type===type));
        assert.equal(matches[0].publication_date,source.PublicationDate);
      }
      if (args.project_type==='unknown')
        assert.ok(matches.every(p=>p.project_type===null && p.publication_date===null));
    }
    const window={updated_since:'custom',updated_from:'2026-07-03',updated_to:'2026-07-03'};
    for(const invalid of [
      {updated_from:window.updated_from},{updated_to:window.updated_to},
      {updated_since:'custom'}, {updated_since:'custom',updated_from:window.updated_from},
      {...window,updated_since:'30'},
      {...window,updated_to:'2026-07-02'}, {...window,updated_to:'2026-07-04'},
      {...window,updated_to:'2026-06-31'}, {...window,new_since:'7'},
    ]){
      await api(invalid,400);
      assert.ok((await search(invalid)).isError);
    }
    const firstChanges={...window,limit:1,expected_workspace_id:id};
    const changePage=JSON.parse((await search(firstChanges)).content[0].text);
    assert.equal(changePage.projects[0].project_name,team+'2');
    const moreChanges={...firstChanges,offset:1,discovery_digest:changePage.discovery_digest};
    assert.equal(JSON.parse((await search(moreChanges)).content[0].text).projects[0].project_name,team+'1');
    assert.ok((await search({...moreChanges,updated_from:'2026-07-02'})).isError);
    for (const dates of [{seen_from:'2026-07-01'}, {seen_to:'2026-07-02'},
      {seen_from:'2026-07-01',seen_to:'2026-07-02'}]) {
      const first={...dates,limit:1,expected_workspace_id:id};
      const page=JSON.parse((await search(first)).content[0].text);
      assert.match(page.discovery_digest,/^[a-f0-9]{64}$/);
      assert.equal(page.projects[0].project_name,team+'2');
      const next={...first,offset:1,discovery_digest:page.discovery_digest};
      assert.equal(JSON.parse((await search(next)).content[0].text).projects[0].project_name,team+'1');
      assert.ok((await search({...next,discovery_digest:undefined})).isError);
      assert.ok((await search({...next,seen_to:'2026-07-01'})).isError);
      assert.ok((await search({...next,project_type:type})).isError);
      heldTeam=id;
      assert.ok((await search(next)).isError);
      heldTeam=undefined;
    }
    withAssignments=true;
    const assignee=i?'other':'mine';
    for (const [tracking_assignee,site] of [[assignee,'42'],['verify','43']]) {
      const listing=await api({tracking_assignee});
      const detail=await getProject(site);
      assert.equal(listing.total,1);
      assert.deepEqual(listing.projects[0].Contact,detail.Contact);
      assert.equal(detail.Contact.assignment.status,tracking_assignee);
      const response=await search({tracking_assignee});
      assert.ok(!response.isError,response.content[0].text);
      const found=JSON.parse(response.content[0].text);
      assert.deepEqual(found.projects.map(p=>p.site_id),[site]);
      assert.equal(found.projects[0].tracking_assignee,tracking_assignee);
      assert.equal(Boolean(found.projects[0].assignment_hold),tracking_assignee!=='mine');
      assert.doesNotMatch(JSON.stringify([found,listing,detail]),/10000000-|@example\.test/);
    }
    const recorded=await brief();
    assert.equal(recorded.new_without_contact.total,0);
    await api({tracking_assignee:'self'},400);
    assert.ok((await search({tracking_assignee:'self'})).isError);
    outage=true;
    await api({tracking_assignee:'unknown'},503);
    assert.ok((await search({tracking_assignee:'unknown'})).isError);
    outage=false;
    withAssignments=false;
    assert.ok((await search({task_context_digest:recorded.task_context_digest,expected_workspace_id:id})).isError);
    withTasks=true;
    const morning=await brief({limit:1});
    assert.deepEqual(morning.workspace_morning,views[i].morning);
    const registerMorning=morningChecks((await api({})).projects,morning.london_day);
    assert.equal(morning.morning_counts.team_actions,registerMorning.tasks.length);
    assert.equal(morning.morning_counts.due_quotes,registerMorning.tenders.length);
    assert.equal(morning.morning_counts.undated_quotes,registerMorning.undated.length);
    assert.equal(morning.daily_review.examples[0].morning_section,'tasks');
    assert.equal(morning.new_since,'review');
    assert.equal(morning.reviewed_through,cutoff);
    assert.equal(morning.new_projects.total,2);
    assert.equal(morning.updated_since_review.total,i?1:2);
    assert.equal(morning.updated_since_review.examples[0].site_id,'45');
    assert.equal(morning.updated_since_review.search_projects.updated_since,'review');
    const short=await brief({new_since:'yesterday',limit:1});
    for(const [list,query,total] of [
      [short.catch_up.arrivals,{new_since:'review'},2],
      [short.catch_up.changes,{updated_since:'review'},i?1:2],
    ]){
      assert.equal(list.total,total);
      const result=await search(list.search_projects);
      assert.ok(!result.isError,result.content[0].text);
      assert.equal(JSON.parse(result.content[0].text).total_matches,total);
      assert.equal((await api(query)).total,total);
      assert.ok((await search({...list.search_projects,expected_workspace_id:teams[1-i]})).isError);
      reviewed=now;
      assert.ok((await search(list.search_projects)).isError);
      reviewed=cutoff;
    }
    for(const list of [morning.new_projects,morning.new_without_contact,morning.updated_since_review]){
      const next={...list.search_projects,offset:1,limit:1};
      const second=await search(next);
      assert.ok(!second.isError,second.content[0].text);
      assert.equal(JSON.parse(second.content[0].text).total_matches,list.total);
      reviewed=now;
      assert.ok((await search(next)).isError,'An earlier review must not page into a newer one');
      reviewed=cutoff;
      assert.match(next.discovery_digest,/^[a-f0-9]{64}$/);
      assert.ok((await search({...next,discovery_digest:undefined})).isError);
      assert.ok((await search({...next,location:'Camden'})).isError);
      assert.ok((await search({...next,expected_workspace_id:teams[1-i]})).isError);
    }
    await api({updated_since:'review',new_since:'7'},400);
    const markReview=async (expected,capturedAt=now)=>{
      const response=await request(workspaceOrigin+'/api/workspace/register-review',{
        method:'POST',headers:{Authorization:'Bearer synthetic','X-SiteFinder-Workspace':id,
          'Content-Type':'application/json',Origin:'http://127.0.0.1:8787'},
        body:JSON.stringify({capturedAt})});
      assert.equal(response.status,expected);
      assert.deepEqual(reviewWrites.splice(0),expected===204?[{tenant_id:id,captured_at:now}]:[]);
    };
    await markReview(409,cutoff);
    // A successful three-row query is still incomplete for four accepted
    // sites. No filtered result, agent briefing or personal review may pass.
    omitActive=true;
    await markReview(422);
    assert.equal((await api({},422)).projects,undefined);
    assert.equal((await api({new_since:'7'},422)).projects,undefined);
    assert.ok((await httpBrief(id,200)).isError);
    assert.deepEqual(forwarded.splice(0),[id]);
    omitActive=false;
    changeCount=true;
    await markReview(409);
    accepted=4;
    assert.equal((await api({},503)).projects,undefined);
    changeCount=false;
    // Older publications remain in the register after a smaller batch.
    assert.equal((await api({})).projects.length,4);
    accepted=4;
    for (reviewed of ['2026-02-29T00:00:00Z','2026-07-03T09:00:00.000001Z']) {
      await api({new_since:'review'},502);
      await markReview(502);
      assert.ok((await httpBrief(id,200)).isError);
      assert.deepEqual(forwarded.splice(0),[id]);
    }
    reviewed=cutoff;
    missingDate=true;
    await markReview(422);
    const discoveryGaps=await api({import_check:'discovery'});
    assert.deepEqual(discoveryGaps.projects.map(p=>[p.Id,p.ImportChecks]),[['site43',['first_seen']]]);
    const diagnostic=JSON.parse((await search({import_check:'any'})).content[0].text);
    assert.deepEqual(diagnostic.projects.map(p=>[p.site_id,p.import_checks]),[['43',['first_seen']]]);
    assert.equal(diagnostic.workspace_coverage.unknown_updates,1);
    assert.equal(diagnostic.projects[0].first_seen_at,null);
    assert.equal(diagnostic.projects[0].last_changed_at,null);
    assert.ok((await briefing()).isError);
    const paused=await brief({allow_partial_discovery:true,new_since:'review'});
    assert.equal(paused.discovery_unavailable,'incomplete_dates');
    assert.equal(paused.updated_since_review,null);
    assert.equal(paused.catch_up,null);
    assert.equal(paused.import_checks.total,1);
    assert.deepEqual(paused.import_checks.search_projects.import_check,'any');
    assert.equal(paused.import_checks.search_projects.expected_workspace_id,id);
    assert.ok((await search({new_since:'review'})).isError);
    assert.ok((await briefing({allow_partial_discovery:true,priorities:[{location:'Camden'}],
      shortlist_cursor:{offset:1,digest:'1'.repeat(64)}})).isError);
    await api({import_check:'bad'},400);
    assert.ok((await search({import_check:'bad'})).isError);
    missingDate=false;
    empty=true;
    await markReview(422);
    empty=false;
    assert.ok((await search({updated_since:'review',new_since:'7'})).isError);
    for(changeFault of ['old','2026-06-31T00:00:00Z','2026-05-31T00:00:00Z','2026-07-05T00:00:00Z']){
      await markReview(422);
      await api({updated_since:'review'},503);
      assert.ok((await search({updated_since:'review'})).isError);
      const partial=await brief();
      assert.equal(partial.updated_since_review,null);
      const expected=changeFault==='old'?4:1;
      assert.equal(partial.import_checks.total,expected);
      const query=partial.import_checks.search_projects;
      const result=JSON.parse((await search({...query,limit:1})).content[0].text);
      assert.equal(result.total_matches,expected);
      assert.equal(result.workspace_coverage.unknown_updates,expected);
      assert.equal(result.projects[0].import_checks[0],changeFault.startsWith('2026-05')?'change_order':'last_change');
      assert.equal((await api({import_check:'changes'})).total,expected);
      assert.equal((await api({import_check:'discovery'})).total,0);
      if(expected>1){
        const next={...query,offset:1,limit:1};
        assert.equal(JSON.parse((await search(next)).content[0].text).returned,1);
        for(const patch of [{import_check:'any'},{discovery_digest:undefined},{expected_workspace_id:teams[1-i]}])
          assert.ok((await search({...next,...patch})).isError);
      }
      await api({updated_since:'30'},503);
      assert.ok((await search(window)).isError);
      assert.equal((await brief({new_since:'30'})).updated_in_period,null);
      assert.equal(partial.new_projects.total,2);
      assert.equal(partial.contacted.total,morning.contacted.total);
    }
    changeFault=undefined;
    assert.equal((await api({import_check:'any'})).total,0);
    changeReview=true;
    await markReview(409);
    reviewed=cutoff;
    const staleReview=await api({updated_since:'review'},503);
    assert.equal(staleReview.projects,undefined);
    reviewed=cutoff;
    assert.ok((await httpBrief(id)).isError);
    assert.deepEqual(forwarded.splice(0),[id]);
    changeReview=false;
    assert.equal((await api({updated_since:'review'})).total,0);
    reviewed=cutoff;
    assert.equal(morning.new_projects.examples.length,1);
    assert.equal(morning.contacted.examples[0].site_id,i?'44':'43');
    assert.equal(morning.sitefinder_reviews_due.total,2);
    assert.equal(morning.daily_review.total,2);
    assert.deepEqual(morning.daily_review.examples.map(p=>p.site_id),['45']);
    const daily=morning.daily_review.search_projects;
    assert.match(daily.daily_review_digest,/^[a-f0-9]{64}$/);
    assert.deepEqual(daily,{expected_workspace_id:id,daily_review:'2026-07-03',daily_review_digest:daily.daily_review_digest,
      task_context_digest:morning.task_context_digest});
    const page=JSON.parse((await search({...daily,offset:1,limit:1})).content[0].text);
    assert.equal(page.daily_review_digest,daily.daily_review_digest);
    assert.ok((await search({expected_workspace_id:id,daily_review_digest:daily.daily_review_digest})).isError);
    assert.equal(page.total_matches,2);
    assert.equal(page.returned,1);
    assert.equal(page.projects[0].site_id,'44');
    assert.equal(page.projects[0].morning_section,'tasks');
    const dates=await api({daily_review:daily.daily_review});
    assert.deepEqual(dates.projects.map(p=>p.Id),['site45','site44']);
    assert.deepEqual(page.projects[0].daily_review,dates.projects[1].DailyReview);
    assert.deepEqual(page.projects[0].daily_review.reasons,[{day:'2026-07-03',label:'Team action'}]);
    assert.ok((await search({daily_review:daily.daily_review})).isError);
    assert.ok((await search({...daily,expected_workspace_id:teams[1-i]})).isError);
    assert.ok((await search({...daily,daily_review:'2026-07-02'})).isError);
    await api({daily_review:'2026-07-02'},409);
    await api({daily_review:'wat'},400);
    assert.equal(morning.sitefinder_reviews_due.examples[0].site_id,'45');
    assert.equal(morning.sitefinder_reviews_due.examples[0].sitefinder_review.label,'Team action');
    assert.equal(morning.buyer_checks,null);
    assert.ok((await briefing({limit:11})).isError);
    for(const [args,expected] of [
      [{action_due_by:'2026-07-03'},[3,2]],
      [{action_due_by:'2026-07-02'},[3]],
      [{action_due_by:'2026-06-30'},[]],
      [{related_activity:true},i?[1,3]:[2,3]],
      [{action_due_by:'2026-07-03',related_activity:true},i?[3]:[3,2]],
    ]){
      const names=expected.map(n=>team+n);
      assert.deepEqual((await api(args)).projects.map(p=>p.Name),names);
      const report=await search(args);
      assert.ok(!report.isError);
      assert.deepEqual(JSON.parse(report.content[0].text).projects.map(p=>p.project_name),names);
    }
    const first=JSON.parse((await search({action_due_by:'2026-07-03',limit:1})).content[0].text);
    assert.equal(first.projects[0].site_id,'45');
    extraReviewTeam=id;
    const overlap=await brief({limit:5});
    const entry=overlap.daily_review.examples.find(p=>p.site_id==='44');
    assert.equal(overlap.daily_review.total,2);
    assert.deepEqual(entry.reasons,[
      {day:'2026-07-02',label:'Review follow-up'},{day:'2026-07-03',label:'Team action'},
    ]);
    const joint=(await api({daily_review:'2026-07-03'})).projects.find(p=>p.Id==='site44');
    assert.deepEqual(joint.DailyReview,{day:entry.day,reasons:entry.reasons});
    assert.deepEqual(joint.Contact.additionalAction,{label:'Team action',at:'2026-07-03T22:59:59Z'});
    const extraPage=await search({...overlap.daily_review.search_projects,offset:1,limit:1});
    assert.ok(!extraPage.isError,extraPage.content[0].text);
    const extra=JSON.parse(extraPage.content[0].text).projects[0];
    assert.equal(extra.site_id,'44');
    assert.deepEqual(extra.next_action,entry.sitefinder_review);
    assert.deepEqual(extra.additional_action,entry.additional_action);
    assert.deepEqual(extra.additional_action,joint.Contact.additionalAction);
    assert.deepEqual(extra.daily_review,joint.DailyReview);
    assert.doesNotMatch(extraPage.content[0].text,/private-other|private-thread|private-message/);
    assert.ok((await search({...daily,offset:1,limit:1})).isError);
    extraReviewTeam=undefined;
    withTasks=false;
    const stale=await search({...daily,offset:1,limit:1});
    assert.ok(stale.isError);
    assert.match(stale.content[0].text,/Task context changed/);
    const oldDay=await search({...daily,task_context_digest:undefined,offset:1,limit:1});
    assert.ok(oldDay.isError);
    assert.match(oldDay.content[0].text,/Daily review changed/);
    const priorities=[{main_contractor_id:'1',location:'Camden'}];
    const ranked=await brief({priorities});
    assert.deepEqual(ranked.new_business_shortlist.examples.map(p=>p.project),[team+(i?1:2)]);
    assert.deepEqual((await brief()).new_without_contact.examples.map(p=>p.site_id),[i?'43':'44']);
    for(const args of [{buyer_research:'needs_check'},{main_contractor_id:'01'},{client_id:'0'},
        {client_id:' 2'},{main_contractor_id:'unknown'}]){
      await api(args,400);
      assert.ok((await search(args)).isError);
    }
    await api('client_id=1&client_id=2',400);
    const checks={buyer_research:'needs_check',main_contractor_id:'1'};
    assert.deepEqual((await api(checks,200,withPackages)).projects.map(p=>p.Name),[team+'2',team+'3']);
    assert.deepEqual((await api({...checks,client_id:'2'},200,withPackages)).projects.map(p=>p.Name),[team+'2']);
    for(queuedCallTeam of [id,teams[1-i]]){
      const called=i?'44':'43';
      const expected=queuedCallTeam===id?[called]:[];
      const args={contact:'queued'};
      assert.deepEqual((await api(args)).projects.map(p=>p.Id.slice(4)),expected);
      const queued=JSON.parse((await search(args)).content[0].text).projects;
      assert.deepEqual(queued.map(p=>p.site_id),expected);
      const [contacted]=JSON.parse((await search({contact:'contacted'})).content[0].text).projects;
      const details=await agent.callTool({name:'get_project',arguments:{site_id:called}});
      const {call_preparation:card}=JSON.parse(details.content[0].text);
      assert.equal(card.checks.some(check=>check.includes('queue entry')),queuedCallTeam===id);
      for(const item of [contacted,JSON.parse(details.content[0].text),...queued]){
        assert.equal(item.outreach_pending,queuedCallTeam===id);
        assert.equal(item.contact_logged,true);
        assert.equal(item.project_contact_history,'Call logged');
      }
      const pending=await brief();
      assert.deepEqual(pending.queued.examples.map(p=>p.site_id),expected);
      assert.equal(pending.contacted.examples[0].queued,queuedCallTeam===id);
    }
    queuedCallTeam=undefined;
    for(const bad of ['action_due_by=2026-02-29','action_due_by=2026-07-03&action_due_by=2026-07-04',
        'related_activity=false','contact=bad','contact=queued&contact=contacted','new_since=5','seen_from=2026-02-29',
        'seen_from=2026-07-02&seen_to=2026-06-01','exact_match=0'])await api(bad,400);
    for (heldTeam of [id,teams[1-i]]) {
      const args={new_since:'review',contact:'new_uncontacted'};
      const expected=heldTeam===id?[]:[team+(i?1:2)];
      assert.deepEqual((await api(args)).projects.map(p=>p.Name),expected);
      const report=await search(args);
      assert.deepEqual(JSON.parse(report.content[0].text).projects.map(p=>p.project_name),expected);
      const review=await search({contact:'review'});
      const held=JSON.parse(review.content[0].text).projects;
      assert.equal(held.length,heldTeam===id?4:0);
      assert.ok(held.every(row=>row.needs_review && !row.next_action));
      assert.doesNotMatch(review.content[0].text,/buyer@example.test|inactive/i);
      const heldHere=heldTeam===id;
      const uncertain=heldHere?held.filter(row=>row.contact_logged===null):[];
      assert.equal(uncertain.length,heldHere?3:0);
      const unknown={contact:'unknown'};
      assert.deepEqual((await api(unknown)).projects.map(p=>p.Name),uncertain.map(p=>p.project_name));
      assert.deepEqual(JSON.parse((await search(unknown)).content[0].text).projects,uncertain);
      if (heldHere) assert.equal((await api({contact:'no_contact_logged'})).total,0);
      const linked=await taskContext();
      assert.equal(linked[0].needs_review,heldHere);
      if (heldHere) assert.equal(linked[0].contact,'Check other job');
      const summary=await brief({priorities});
      assert.equal(summary.new_business_shortlist.total,heldHere?0:1);
      assert.equal(summary.review.total,heldHere?4:0);
      assert.equal(summary.other_job.total,heldHere?4:0);
      assert.equal(summary.do_not_contact.total,0);
      assert.deepEqual(summary.other_job.search_projects,{expected_workspace_id:id,contact:'other_job',task_context_digest:summary.task_context_digest});
      assert.equal(summary.new_without_contact.total,heldHere?0:1);
      assert.ok(summary.review.examples.every(p=>p.contact==='Check other job' && p.sitefinder_review===null));
      await open(i?'43':'44',heldHere?'Check other job':'No contact logged',heldHere,heldHere?null:false);
      await open(i?'44':'43',heldHere?'Check other job':'Call logged',heldHere,true);
    }
    heldTeam=undefined;
    for (conflict of ['dispatch','reply','outcome','bounce']) for (unresolvedTeam of [id,teams[1-i]]) {
      const args={new_since:'review',contact:'new_uncontacted'};
      const expected=unresolvedTeam===id?[]:[team+(i?1:2)];
      assert.deepEqual((await api(args)).projects.map(p=>p.Name),expected);
      assert.deepEqual(JSON.parse((await search(args)).content[0].text).projects.map(p=>p.project_name),expected);
      const summary=await brief({priorities});
      assert.equal(summary.new_business_shortlist.total,expected.length);
      assert.equal(summary.other_job.total,unresolvedTeam===id?4:0);
      assert.equal(summary.email_check.total,0);
      assert.doesNotMatch(JSON.stringify(summary),/private-receipt|buyer@example.test|inactive/i);
    }
    conflict='local';
    for (unresolvedTeam of [id,teams[1-i]]) {
      const summary=await brief({priorities});
      const expected=unresolvedTeam===id?['42']:[];
      const emails=summary.email_check;
      assert.equal(emails.total,expected.length);
      assert.deepEqual(emails.examples.map(p=>p.site_id),expected);
      assert.deepEqual((await api({contact:'email_check'})).projects.map(p=>p.Id),expected.map(n=>'site'+n));
      const page=JSON.parse((await search(emails.search_projects)).content[0].text);
      assert.deepEqual(page.projects.map(p=>p.site_id),expected);
      if (expected.length) {
        await open('42','Check send & reply',true,true);
        assert.equal(summary.other_job.total,3);
        assert.equal(page.projects[0].last_contact.label,'Email sent');
      }
      assert.doesNotMatch(JSON.stringify([page,emails]),/private-receipt|buyer@example.test/i);
    }
    conflict='local-bounce';
    for (unresolvedTeam of [id,teams[1-i]]) {
      const summary=await brief({priorities});
      const expected=unresolvedTeam===id?['42']:[];
      assert.equal(summary.bounce_check.total,expected.length);
      assert.equal(summary.email_check.total,expected.length);
      assert.deepEqual((await api({contact:'bounce'})).projects.map(p=>p.Id),expected.map(n=>'site'+n));
      const page=JSON.parse((await search(summary.bounce_check.search_projects)).content[0].text);
      assert.deepEqual(page.projects.map(p=>p.site_id),expected);
      if (expected.length) {
        await open('42','Check bounce',true,true);
        assert.equal(summary.other_job.total,3);
        assert.equal(page.projects[0].last_contact.label,'Email sent');
        assert.equal(page.projects[0].bounce_review,true);
      }
      assert.doesNotMatch(JSON.stringify([page,summary]),/private-receipt|buyer@example.test/i);
    }
    unresolvedTeam=undefined;
    for (pendingTeam of [id,teams[1-i]]) {
      const args={contact:'new_uncontacted'};
      const expected=pendingTeam===id?[]:[team+(i?1:2),team+'0'];
      assert.deepEqual((await api(args)).projects.map(p=>p.Name),expected);
      assert.deepEqual(JSON.parse((await search(args)).content[0].text).projects.map(p=>p.project_name),expected);
      if (pendingTeam===id) await open(i?'43':'44','Check other job',true,null);
      else await open(i?'43':'44','No contact logged',false,false);
    }
    pendingTeam=undefined;
    role='viewer';
    await markReview(403);
    await taskContext();
    assert.equal((await brief()).new_since,'7');
    const month=await brief({new_since:'30'});
    assert.equal(month.updated_since_review,undefined);
    assert.equal(month.catch_up.reviewed_through,null);
    assert.equal(month.catch_up.arrivals.total,month.new_projects.total);
    assert.equal(month.catch_up.changes.total,month.updated_in_period.total);
    assert.equal(month.updated_in_period.total,1);
    assert.equal(month.updated_in_period.examples[0].site_id,'45');
    assert.equal(month.new_projects.total,3);
    assert.equal((await api({updated_since:'30'})).total,1);
    const follow=await search(month.updated_in_period.search_projects);
    assert.deepEqual(JSON.parse(follow.content[0].text).projects.map(p=>p.project_name),[team+'3']);
    assert.ok((await briefing({new_since:'review'})).isError);
    assert.deepEqual((await api(checks,200,withPackages)).projects.map(p=>p.Name),[team+'2',team+'3']);
    await api({new_since:'review'},503);
    await api({updated_since:'review'},503);
    assert.ok((await search({updated_since:'review'})).isError);
    assert.equal((await search({new_since:'review'})).isError,true);
    role='admin';
    outage=true;
    await markReview(422);
    assert.ok((await briefing()).isError);
    assert.equal((await httpBrief(id)).isError,true);
    assert.equal((await httpBrief(id,200,taskIds)).isError,true);
    assert.deepEqual(forwarded.splice(0),[id,id]);
    assert.ok((await companies()).every(g=>g.jobs_with_contact===null && g.buyer_checks===null));
    assert.ok(JSON.parse((await search({})).content[0].text).projects.every(p=>p.outreach_pending===null));
    await api(checks,503,withPackages);
    await open('42','History unavailable',true,null);
    disputedTeam=id;
    await open(disputed,'History unavailable',true,null);
    disputedTeam=undefined;
    await api({contact:'new_uncontacted'},503);
    const gaps={contact:'unknown'};
    const unknownJobs=JSON.parse((await search(gaps)).content[0].text).projects;
    assert.deepEqual(unknownJobs.map(row=>row.project_name),[2,1,0,3].map(n=>team+n));
    assert.ok(unknownJobs.every(row=>row.needs_review && row.contact_logged===null && row.outreach_pending===null));
    assert.equal((await api(gaps)).total,4);
    assert.equal((await api({...gaps,updated_since:'30'})).total,1);
    for(const args of [{contact:'no_contact_logged'},{...gaps,tracking_assignee:'unknown'},
      {...gaps,action_due_by:'2026-07-03'},{...gaps,related_activity:true},{...gaps,buyer_research:'all'}]){
      await api(args,503);
      assert.ok((await search(args)).isError);
    }
    await api({daily_review:daily.daily_review},503);
    assert.ok((await search(daily)).isError);
    for(const contact of ['other_job','do_not_contact','email_check']) {
      await api({contact},503);
      assert.ok((await search({contact})).isError);
    }
    assert.equal((await search({contact:'new_uncontacted'})).isError,true);
    for(const args of [{action_due_by:'2026-07-03'},{related_activity:true}]){
      const result=await search(args);
      assert.equal(result.isError,true);
      assert.match(result.content[0].text,/history unavailable/i);
      await api(args,503);
    }
    assert.equal((await api({})).coverage.missingHistory,4);
    outage=false;
    await markReview(204);
  }
});

test('legacy list_contractors cannot silently turn a workspace company check into a register read',async t=>{
  let reads=0;
  const server=createSiteFinderMcpServer({client:{workspace:false,listProjects:async()=>{
    reads++;
    return {projects:[]};
  }}});
  const agent=new Client({name:'legacy-scope',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await agent.close();await server.close()});
  await server.connect(right);
  await agent.connect(left);
  const call=args=>agent.callTool({name:'list_contractors',arguments:args});
  const response=await call({company_check:{company:'Fictional'},expected_workspace_id:'20000000-0000-4000-8000-000000000001'});
  assert.ok((await agent.callTool({name:'search_projects',arguments:{tracking_assignee:'mine'}})).isError);
  assert.equal(reads,0);
  assert.ok(response.isError);
  assert.ok(!(await call({query:'Fictional'})).isError);
  assert.equal(reads,1);
});
