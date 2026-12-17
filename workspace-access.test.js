import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { buyerRole, buyerResearch, matchesContact, matchesPackage, matchesQuote, matchesSiteFinish, siteFinishQuarter } from './src/projectInbox.js';
import test from 'node:test';
import express from 'express';
import {stableResearchTaskId} from './research-agent-ingest.js';
import { lastImport, reviewedThrough, workspaceMode, workspaceProjects, workspaceDetail } from './workspace-access.js';
import { createSiteFinderClient, createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { openWorkspaceSession } from './mcp/workspace-session.js';
import { loadProjectFeed } from './src/projectSession.js';
import { taskProjectContext } from './mcp/bd-brief.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const a = '20000000-0000-0000-0000-000000000001';
const b = '20000000-0000-0000-0000-000000000002';
const userId = '10000000-0000-0000-0000-000000000001';

test('quote review uses London midnight across both clock changes and never borrows an email date', () => {
  const quote = at=>({Contact:{quoteReview:{at}}});
  for (const [today,previous,start] of [
    ['2026-03-30','2026-03-29T22:59:59Z','2026-03-29T23:00:00Z'],
    ['2026-10-26','2026-10-25T23:59:59Z','2026-10-26T00:00:00Z'],
  ]) {
    assert.ok(matchesQuote(quote(previous),'overdue',today));
    assert.ok(matchesQuote(quote(start),'today',today));
    assert.ok(!matchesQuote(quote(start),'overdue',today));
    assert.ok(matchesQuote(quote('bad date'),'undated',today));
    assert.ok(!matchesQuote({Contact:{next:{at:start}}},'all',today));
  }
});

test('workspace agent orders quote reviews before paging and reports history outages',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-07-01T23:30:00Z')});
  for(const team of ['Alder','Birch']){
    const projects = [null,'2026-07-03T10:00:00Z','2026-07-01T23:00:00Z','2026-07-01T22:59:59Z']
      .map((at,i)=>({Id:String(42+i),Name:team+' '+i,
        Contact:{group:'review',label:'Do not contact',quoteReview:at?{at}:{source:'package',at}}}));
    const workspace='20000000-0000-4000-8000-00000000000'+(team==='Alder'?1:2);
    const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,listProjects:async()=>({projects,workspace})}});
    const agent=new Client({name:'quotes',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const call=(quote_review,args={})=>agent.callTool({name:'search_projects',arguments:{quote_review,...args}});
    for(const [filter,expected] of Object.entries({
      all:['45','44','43','42'],due:['45','44'],today:['44'],overdue:['45'],upcoming:['43'],undated:['42'],
    })){
      const result=await call(filter);
      assert.ok(!result.isError);
      const rows=JSON.parse(result.content[0].text).projects;
      assert.deepEqual(rows.map(row=>row.site_id),expected);
      assert.ok(rows.every(row=>row.project_name.startsWith(team) && row.needs_review && !row.next_action));
    }
    const page=JSON.parse((await call('all',{limit:1,offset:1})).content[0].text);
    assert.equal(page.total_matches,4);
    assert.equal(page.projects[0].quote_review.team_date,'2026-07-02');
    assert.equal(page.projects[0].quote_review.timing,'Today');
    const daily=async (offset,daily_review_digest)=>agent.callTool({name:'search_projects',arguments:{
      expected_workspace_id:workspace,daily_review:'2026-07-02',limit:1,offset,daily_review_digest,
    }});
    const digest=JSON.parse((await daily(0)).content[0].text).daily_review_digest;
    assert.match(digest,/^[a-f0-9]{64}$/);
    assert.ok((await daily(1)).isError);
    for(const [offset,site] of ['45','44'].entries()){
      const result=JSON.parse((await daily(offset,digest)).content[0].text);
      assert.equal(result.total_matches,2);
      assert.equal(result.returned,1);
      const [row]=result.projects;
      assert.equal(row.site_id,site);
      assert.ok(row.project_name.startsWith(team) && row.needs_review && !row.next_action);
      assert.deepEqual(row.daily_review.reasons,[{label:'Quote review',day:row.quote_review.team_date}]);
    }
    assert.deepEqual(JSON.parse((await daily(2,digest)).content[0].text).projects,[]);
    // Same number of jobs, but a colleague moved the first review after the second.
    const original=projects[3].Contact.quoteReview.at;
    projects[3].Contact.quoteReview.at='2026-07-02T10:00:00Z';
    const changed=await daily(1,digest);
    assert.ok(changed.isError);
    assert.match(changed.content[0].text,/Daily review changed/);
    const refreshed=JSON.parse((await daily(0)).content[0].text);
    assert.equal(refreshed.total_matches,2);
    assert.equal(refreshed.projects[0].site_id,'44');
    projects[3].Contact.quoteReview.at=original;
    // A changed hold must invalidate a previous briefing even in the same order.
    projects[3].Contact.label='Check other job';
    assert.ok((await daily(1,digest)).isError);
    projects[3].Contact.label='Do not contact';
    assert.ok(!(await daily(1,digest)).isError);
    assert.ok((await call('invalid')).isError);
    for(const contact of [undefined,{group:'review',label:'History unavailable'}]){
      projects[0].Contact=contact;
      const result=await call('due');
      assert.ok(result.isError);
      assert.match(result.content[0].text,/Quote history unavailable/);
    }
  }
});

test('compare returned quotes to the award, not the CCS listing, for both workspaces', async t=>{
  for(const team of ['Alder','Birch']){
    const workspace='20000000-0000-4000-8000-00000000000'+(team==='Alder'?1:2);
    const returned={stage:'Live',quote_status:'Returned',priced_for:'Firm One',awarded_to:'Firm Two'};
    const projects=[returned,{...returned,awarded_to:'  FIRM   One ', check_contractor:true},
      {...returned,stage:'Tender',awarded_to:null},{...returned,quote_status:'Pricing'},null,
      {...returned,priced_for:'Firm Two Ltd'},returned].map((item,i)=>({
        Id:String(42+i),Name:team+' '+i,MainContractor:'Firm Two',Package:item,
        FirstSeenAt:'2025-01-01T12:00:00Z',DiscoveredAfterBaseline:false,
        Contact:{group:'review',label:'Do not contact',quoteReview:i===6?undefined:{at:i===5?'2026-01-01T12:00:00Z':null}},
      }));
    const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:workspace,listProjects:async()=>({projects,workspace})}});
    const agent=new Client({name:'awards',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const search=(quote_award,extra={})=>agent.callTool({name:'search_projects',arguments:{quote_award,...extra}});
    for(const [filter,ids] of Object.entries({
      different:['47','42'],same:['43'],pending:['44'],pricing:['45'],unknown:['46'],
    })){
      const result=await search(filter);
      assert.ok(!result.isError);
      const rows=JSON.parse(result.content[0].text).projects;
      assert.deepEqual(rows.map(p=>p.site_id),ids);
      assert.ok(rows.every(p=>p.project_name.startsWith(team) && p.quote_review.award_comparison===filter
        && p.needs_review && !p.next_action));
    }
    const page=await search('different',{quote_review:'undated',limit:1});
    assert.deepEqual(JSON.parse(page.content[0].text).projects.map(p=>p.site_id),['42']);
    assert.ok((await search('lost')).isError);
    const brief=async(name,args)=>{
      const result=await agent.callTool({name,arguments:{expected_workspace_id:workspace,...args}});
      assert.ok(!result.isError,result.content[0].text);
      return JSON.parse(result.content[0].text);
    };
    const morning=await brief('get_bd_brief',{limit:1});
    const alerts=morning.quote_award_checks;
    assert.equal(alerts.total,2);
    assert.deepEqual(alerts.examples.map(row=>row.site_id),['47']);
    assert.deepEqual(alerts.search_projects,{expected_workspace_id:workspace,quote_award:'different',
      task_context_digest:morning.task_context_digest});
    const follow=await brief('search_projects',alerts.search_projects);
    assert.deepEqual(follow.projects.map(row=>row.site_id),['47','42']);
    const {results,call_preparation_by_site:cards}=await brief('get_task_project_context',{site_ids:projects.map(p=>p.Id)});
    assert.ok(Object.values(cards).every(card=>card.checks[0].includes('contact block')));
    assert.ok(Object.values(cards).every(card=>card.team_questions.length===1 &&
      card.team_questions[0].includes('contact block')));
    assert.match(cards[42].checks.join(' '),/bidder’s price private/);
    assert.match(cards[42].checks.join(' '),/acknowledgement/);
    assert.match(cards[42].award_check,/both sources and dates/);
    assert.match(cards[45].checks.join(' '),/whether a price was submitted/);
    assert.deepEqual(results.map(row=>row.quote_award),['different','same','pending','pricing','unknown','different',null]);
    assert.equal(results[3].quote_status,'Pricing');
    assert.equal(results[0].quote_status,'Returned');
    assert.ok(results.every(row=>row.contact==='Do not contact' && !row.sitefinder_review));
    projects[0].Package=undefined;
    assert.equal((await brief('get_bd_brief',{})).quote_award_checks,null);
    assert.ok((await search('different')).isError);
    projects[0].Contact=undefined;
    assert.match((await search('same')).content[0].text,/history unavailable/);
  }
});

test('company and site lists use consistent buyer titles without promoting generic surveyors', () => {
  for (const [role, titles] of Object.entries({
    qs: ['Senior QS','SQS','Q.S.', 'Quantity-Surveyor'],
    commercial: ['Head of Commercial','Commercial Manager'],
    project: ['Senior Project Manager','Project-Manager'],
    estimating: ['Senior Estimator','Estimator – Fit Out','Pre-construction Estimating Manager','Head of Estimating'],
    procurement: ['Buyer','Head of Procurement','Purchasing Officer'],
    other: ['Estimating Assistant','Estimates Administrator','Land Surveyor','Surveyor','Commercial Assistant', 'Site Manager', '', undefined],
  })) for (const title of titles) {
    assert.equal(buyerRole(title), role);
    const project = {SiteClosed:false, SiteDetailsCheckedAt:'2025-09-01', Contact:{group:'none'},
      SiteContact:{name:'Fixture',role:title}};
    assert.equal(buyerResearch(project),role === 'other' ? 'other' : 'possible');
    assert.equal(buyerResearch({...project,SiteContact:{role:title}}),'missing');
  }
});

test('buyer research uses only checked jobs in the selected workspace and keeps contact evidence separate', async t => {
  for (const team of ['Alder','Birch']) {
    const stamp = '2025-01-01T09:00:00Z';
    const site = {SiteClosed:false, SiteDetailsCheckedAt:stamp, DiscoveredAfterBaseline:true,
      FirstSeenAt:stamp, Contact:{group:'none',label:'No contact logged'},
      SiteContact:{name:team+' Test',role:'Senior Quantity Surveyor'}};
    const projects = [
      {}, {SiteContact:{name:team,role:'Site manager'}}, {SiteContact:undefined},
      {SiteClosed:true}, {SiteClosed:null}, {Contact:{group:'review',label:'Do not contact'}},
      {Contact:{group:'review'}}, {SiteDetailsCheckedAt:null}, {SiteDetailsCheckedAt:'2999-01-01'},
      {Contact:{group:'queued'}}, {Contact:{group:'contacted'}}, {DiscoveredAfterBaseline:false},
      {SiteContact:{name:team,role:'Commercial manager'}},
      {Contact:{group:'review',quoteReview:{at:null}}}, {SiteContact:{name:team,role:'Land surveyor'}},
      {SiteContact:undefined,Package:{buyer:team+' buyer',buyer_source:'Team confirmation',check_contractor:false}},
      {Package:{buyer:team+' previous',buyer_source:'Tender',check_contractor:true}},
      {Package:{buyer:team+' held',buyer_source:'Team',check_contractor:false},Contact:{group:'review'}},
    ].map((overrides,i)=>({...site,Package:null,Id:String(42+i),Name:team+' job '+i,
      MainContractorId:i>=15?2:1,ClientId:i===0?2:1,...overrides}));
    const server=createSiteFinderMcpServer({client:{workspace:true,listProjects:async()=>({projects})}});
    const agent=new Client({name:'research',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    async function search(category, extra={}) {
      const result=await agent.callTool({name:'search_projects',arguments:{buyer_research:category,...extra}});
      assert.ok(!result.isError);
      const rows=JSON.parse(result.content[0].text).projects;
      assert.ok(rows.every(p=>p.project_name.startsWith(team) && p.buyer_research &&
        (category==='all'||category===p.buyer_research||
         (category==='needs_check' && p.buyer_research!=='recorded'))));
      return rows.map(p=>p.site_id);
    }
    assert.deepEqual(await search('all'),['42','43','44','51','52','53','54','56','57','58']);
    assert.deepEqual(await search('needs_check'),['42','43','44','51','52','53','54','56','58']);
    assert.deepEqual(await search('needs_check',{main_contractor_id:'2'}),['58']);
    assert.deepEqual(await search('needs_check',{client_id:'2'}),['42']);
    const directory=async query=>{
      const result=await agent.callTool({name:'list_contractors',arguments:{query}});
      assert.ok(!result.isError);
      return JSON.parse(result.content[0].text);
    };
    const name=team+' Build';
    for (const p of projects) p.MainContractor=name;
    projects[0].MainContractor='Former name';
    const report=await directory(team);
    assert.ok(report.contractors.every(c=>c.check_identity && c.shared_names.includes(name)));
    assert.deepEqual(report.contractors[0].listed_names,['Former name',name]);
    assert.deepEqual(report.contractors.map(c=>[c.main_contractor_id,c.active_projects,c.buyer_checks]),
      [['1',15,8],['2',3,1]]);
    assert.equal((await directory('former')).contractors[0].active_projects,15);
    projects[0].MainContractor=name;
    projects[0].MainContractorId='unknown';
    projects[1].MainContractorId=0;
    projects[2].MainContractor='';
    const regrouped=await directory('');
    assert.equal(regrouped.projects_without_contractor_name,1);
    const byName=regrouped.contractors.filter(c=>c.name_match_only);
    assert.equal(byName.length,1);
    assert.equal(byName[0].main_contractor_id,null);
    assert.equal(byName[0].active_projects,2);
    assert.equal(byName[0].buyer_checks,2);
    assert.deepEqual(await search('recorded'),['57']);
    assert.deepEqual(await search('recheck'),['58']);
    assert.equal(buyerResearch({...site,Package:{buyer:team,buyer_source:'  '}}),'possible');
    assert.deepEqual(await search('possible',{contact:'new_uncontacted'}),['42','54']);
    assert.deepEqual(await search('missing'),['44']);
    assert.deepEqual(await search('other'),['43','56']);
    assert.deepEqual(await search('possible',{contact:'contacted'}),['52']);
    assert.deepEqual(await search('all',{contact:'review'}),[]);
    for(const contact of [undefined,{group:'review',label:'History unavailable'}]){
      projects[6].Contact=contact;
      const result=await agent.callTool({name:'search_projects',arguments:{buyer_research:'possible'}});
      assert.ok(result.isError);
      assert.match(result.content[0].text,/Contact history unavailable/);
      const unfiltered=await agent.callTool({name:'search_projects',arguments:{}});
      assert.equal(JSON.parse(unfiltered.content[0].text).workspace_coverage.unknown_contact_history,1);
    }
  }
});

test('an award change outranks the site job title even before a buyer is recorded', async t => {
  for (const team of ['Alder','Birch']) {
    const stamp='2026-01-01T08:00:00Z';
    const job={Id:'42', Name:team+' site', MainContractor:team+' Listed', SiteClosed:false,
      SiteDetailsCheckedAt:stamp, FirstSeenAt:stamp,DiscoveredAfterBaseline:true,
      SiteContact:{name:team+' Surveyor',role:'Project QS'},Contact:{group:'none',label:'No contact logged'},
      Package:{stage:'Live',awarded_to:team+' Winner',check_contractor:true}};
    assert.equal(buyerResearch(job),'recheck');
    assert.equal(matchesContact(job,'new_uncontacted'),false);
    assert.equal(buyerResearch({...job,SiteContact:undefined}),'recheck');
    const server=createSiteFinderMcpServer({client:{workspace:true,listProjects:async()=>({projects:[job]}),
      getProject:async()=>({...job,SiteContact:undefined,SiteManagerFirstName:team,
        SiteManagerLastName:'Surveyor',SiteManagerJobTitle:'Project QS'})}});
    const agent=new Client({name:'buyer-review',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    for (const [quote,expected] of [[null,'recheck'],['Pricing','recheck'],['Returned','recheck'],['no package','possible']]) {
      if (quote==='no package') {
        job.Package=null;
        delete job.Contact.quoteReview;
      } else if (quote) {
        Object.assign(job.Package,{quote_status:quote,priced_for:job.MainContractor});
        job.Contact.quoteReview={source:'package',at:null};
      }
      const read=async(name,args)=>JSON.parse((await agent.callTool({name,arguments:args})).content[0].text);
      const [listed]=(await read('search_projects',{buyer_research:expected})).projects;
      const detail=await read('get_project',{site_id:'42'});
      assert.equal(detail.buyer_research,expected);
      assert.equal(detail.package_hold,listed.package_hold);
      if (expected==='recheck') assert.match(detail.package_hold,/winning contractor/);
      else assert.equal(detail.package_hold,null);
      assert.deepEqual(detail.quote_review,listed.quote_review);
      assert.equal(detail.quote_review?.award_comparison,quote==='Pricing'?'pricing':quote==='Returned'?'different':undefined);
      assert.equal(detail.contact_logged,false);
    }
  }
});

test('site finish is a checked calendar quarter, not a package or review date', () => {
  const site = {SiteClosed:false, SiteDetailsCheckedAt:'2025-01-01', SiteEndDate:'2027-03-31'};
  for (const [date,expected] of [
    ['2028-02-29','2028-Q1'],['2027-03-31','2027-Q1'],['2027-04-01','2027-Q2'],
    ['2027-07-01','2027-Q3'],['2027-12-31','2027-Q4'],['2028-01-01','2028-Q1'],
  ]) {
    const p={...site,SiteEndDate:date};
    assert.equal(siteFinishQuarter(p),expected);
    assert.ok(matchesSiteFinish(p,expected));
    assert.ok(!matchesSiteFinish(p,'unknown'));
  }
  for (const overrides of [{SiteStartDate:'2027-04-01'}, {SiteStartDate:'bad'},
      {SiteEndDate:null}, {SiteEndDate:'2027-02-29'}, {SiteEndDate:'2027-03-31T23:00:00Z'},
      {SiteDetailsCheckedAt:null}, {SiteDetailsCheckedAt:'2999-01-01'}, {SiteClosed:null}]) {
    const p = {...site,...overrides};
    assert.equal(siteFinishQuarter(p),null);
    assert.ok(matchesSiteFinish(p,'unknown'));
    assert.ok(!matchesSiteFinish(p,'2027-Q1'));
  }
  for (const choice of ['unknown','2027-Q1']) assert.ok(!matchesSiteFinish({...site,SiteClosed:true},choice));
});

test('import and review receipts require real timestamps in database order, including microseconds',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-03-02T12:00:00Z'));
  const first='2026-03-01T00:00:00.123455Z';
  const last='2026-03-01T00:00:00.123456Z';
  const after='2026-03-01T00:00:00.123457Z';
  const same='2026-03-01T01:00:00.123456+01:00';
  for (const id of [a,b]) {
    const batch={tenant_id:id,captured_at:first,imported_at:last,baseline:false,accepted:1,new_projects:1,changed_projects:0};
    const review={tenant_id:id,user_id:userId,workspace_imports:{imported_at:first}};
    const db={from:name=>({
      select(){return this},eq(){return this},order(){return this},limit(){return this},
      maybeSingle:async()=>({data:name==='workspace_imports'?batch:review}),
    })};
    const workspace={id,db,userId};
    assert.equal((await lastImport(workspace)).importedAt,last);
    for(const value of [first,same]){
      review.workspace_imports.imported_at=value;
      assert.equal(await reviewedThrough(workspace,last),value);
    }
    for(const value of [after,'2026-02-29T00:00:00Z','2026-02-28','2026-01-01T12:00:00','2025',true]){
      batch.captured_at=value;
      await assert.rejects(lastImport(workspace),/Invalid import/);
      review.workspace_imports.imported_at=value;
      await assert.rejects(reviewedThrough(workspace,last),/Invalid review/);
    }
    batch.captured_at='2026-02-28T23:59:59Z';
    batch.imported_at='2026-02-29T01:00:00Z';
    await assert.rejects(lastImport(workspace),/Invalid import/);
  }
});

test('browser and agent reject partial full registers and repeated site numbers',async t=>{
  const stamp='2025-01-02T00:00:00Z';
  const lastImport={capturedAt:stamp,importedAt:stamp,baseline:false,accepted:1,added:0,changed:1};
  const projects=[{Id:'site42'},{Id:'43'}];
  const feed={workspace:a,role:'viewer',total:2,coverage:{projects:2},projects,lastImport};
  let data=feed;
  const reply=()=>Response.json(data);
  t.mock.method(globalThis,'fetch',async()=>reply());
  const client=createSiteFinderClient('https://example.test','fictional',a);
  for(const read of [client.listProjects,()=>loadProjectFeed(reply())]){
    data=feed;
    assert.deepEqual((await read()).projects,projects);
    for(const change of [
      {projects:projects.slice(1)},{projects:[...projects.slice(0,1),{Id:'42'}]},
      {projects:[projects[1],projects[1]]},{projects:[null,projects[0]]},
      {projects:[projects[0],{Id:'043'}]},{total:undefined},{total:'2'},{total:1},
      {coverage:null},{coverage:{projects:3}},{total:1,projects:projects.slice(1)},
      ...[{accepted:3},{accepted:0},{accepted:'1'},{added:1},{changed:-1},{baseline:null}]
        .map(patch=>({lastImport:{...lastImport,...patch}})),
    ]){
      data={...feed,...change};
      await assert.rejects(read(),/register|import/i);
    }
    data={...feed,projects:[],total:0,coverage:{projects:0},lastImport:null};
    assert.deepEqual((await read()).projects,[]);
  }
});

test('both clients reject a malformed import or review before showing the register',async t=>{
  const stamp='2024-02-29T00:00:00.123456Z';
  const later='2024-02-29T00:00:00.123457Z';
  const receipt={capturedAt:stamp,importedAt:stamp,reviewedThrough:'2024-02-29T01:00:00.123456+01:00',
    baseline:false,accepted:1,added:0,changed:0};
  const feed={workspace:a,projects:[{Id:'42'}],total:1,coverage:{projects:1},lastImport:receipt};
  const reply=()=>Response.json(feed);
  t.mock.method(globalThis,'fetch',async()=>reply());
  const client=createSiteFinderClient('https://example.test','fictional',a);
  for (const read of [client.listProjects,()=>loadProjectFeed(reply())]){
    feed.lastImport=receipt;
    assert.deepEqual((await read()).lastImport,receipt);
    for (const patch of [{capturedAt:later},{reviewedThrough:later},{reviewedThrough:'2023-02-29T12:00:00Z'},
      {importedAt:'2024-02-30T12:00:00Z'},{importedAt:undefined}]){
      feed.lastImport={...receipt,...patch};
      await assert.rejects(read(),/import or review/);
    }
    feed.lastImport=null;
    assert.deepEqual((await read()).projects,feed.projects);
  }
});

test('the register and agent agree on checked contacts and closed sites in both workspaces', async t=>{
  for(const [id,person] of [[a,'Alder'],[b,'Birch']]){
    const stamp='2026-01-01T08:00:00Z';
    const row={tenant_id:id,project_id:'site42',source_data:{Name:person+' project'},
      site_start_date:'2026-11-01',site_end_date:id===a?'2027-03-31':'2027-04-01',
      given:'Sam',family:person,job:'Surveyor',site_closed:false,closed:false,
      detail_last_checked_at:stamp,detail_data:{SiteClosed:false,SiteManagerFirstName:'Sam',
        SiteStartDate:'1999-01-01',SiteEndDate:'1999-03-01',
        SiteManagerLastName:person,SiteManagerJobTitle:'Surveyor',SiteManagerPhone:'fixture-phone'}};
    const db={from:()=>({
      select(){return this},eq(){return this},order(){return this},in(){return this},
      limit(){return {data:[row],count:1}},
    })};
    let checks=true,receipt;
    const client={workspace:true,
      listProjects:async()=>({projects:await workspaceProjects({id,db},checks,receipt)}),
      getProject:()=>workspaceDetail({id,db},'42',checks,receipt)};
    const server=createSiteFinderMcpServer({client});
    const agent=new Client({name:'synthetic',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    async function call(name,args){
      const reply=await agent.callTool({name,arguments:args});
      assert.ok(!reply.isError);
      return JSON.parse(reply.content[0].text);
    }
    const search=args=>call('search_projects',args);
    const detail=()=>call('get_project',{site_id:'42'});
    const quarter = id===a?'2027-Q1':'2027-Q2';
    const other = id===a?'2027-Q2':'2027-Q1';
    const list = await search({site_finish_quarter:quarter});
    assert.equal(list.total_matches,1);
    for(const project of [list.projects[0],await detail()]){
      assert.equal(project.site_finish_quarter,quarter);
      assert.equal(project.completion_date,row.site_end_date);
      assert.equal(project.start_date,row.site_start_date);
      assert.doesNotMatch(JSON.stringify(project),/1999-/);
    }
    assert.equal((await search({site_finish_quarter:other})).total_matches,0);
    assert.equal((await search({site_finish_quarter:'unknown'})).total_matches,0);
    assert.equal((await agent.callTool({name:'search_projects',arguments:{site_finish_quarter:'2027-Q5'}})).isError,true);
    assert.equal((await detail()).telephone,'fixture-phone');
    assert.equal((await search({missing_site_contact:false})).projects[0].site_contact,'Sam '+person);
    for(receipt of [null,{capturedAt:'2026-01-01T08:00:00.000001Z'},{capturedAt:'2026-01-02T08:00:00Z'}]){
      const held=await detail();
      assert.equal(held.site_finish_quarter,null);
      assert.equal(held.completion_date,null);
      assert.equal((await search({site_finish_quarter:quarter})).total_matches,0);
      assert.equal((await search({site_finish_quarter:'unknown'})).total_matches,1);
      assert.equal(held.previous_site_check_at,stamp);
      assert.equal(held.site_details_available,false);
      assert.doesNotMatch(JSON.stringify(held),/Sam|fixture-phone|Surveyor/);
      const recheck=await search({site_check_needed:true});
      assert.equal(recheck.total_matches,1);
      assert.equal(recheck.projects[0].previous_site_check_at,stamp);
      assert.equal(recheck.projects[0].site_closed,false);
      assert.equal((await search({site_role:'Surveyor'})).total_matches,0);
    }
    receipt={capturedAt:'2026-01-01T09:00:00.000000+01:00'};
    assert.equal((await detail()).telephone,'fixture-phone');
    assert.equal((await search({site_check_needed:true})).total_matches,0);
    receipt=undefined;
    for(const [enabled,at,closed] of [
      [false,stamp,false],[true,null,false],[true,'invalid',false],
      [true,'2026-02-29T08:00:00Z',false],[true,'2026-01-01T08:00:00',false],
      [true,'2999-01-01T00:00:00Z',false],[true,stamp,null],[true,stamp,true],
    ]){
      checks=enabled;
      row.detail_last_checked_at=at;
      row.site_closed=closed;
      const result=await detail();
      assert.doesNotMatch(JSON.stringify(result),/Sam|fixture-phone|Surveyor/);
      assert.equal((await search({site_role:'Surveyor'})).total_matches,0);
      assert.equal((await search({missing_site_contact:true})).total_matches,closed?0:1);
      assert.equal((await search({missing_site_contact:false})).total_matches,0);
    }
    row.closed=row.detail_data.SiteClosed=true;
    assert.equal((await detail()).telephone,'');
    assert.equal((await search({site_check_needed:true})).total_matches,0);
    row.site_closed=false;
    assert.equal((await detail()).site_details_available,false);
    assert.equal((await search({site_check_needed:true})).total_matches,1);
  }
});

test('package evidence requires the selected tenant and project; never trust CCS claims', async () => {
  const row = {tenant_id:a,project_id:'42',source_data:{Name:'Example',Package:{trade:'Injected'}}};
  const db={from:()=>({
    select(){return this},eq(){return this},order(){return this},in(){return this},
    limit(){return {data:[row],count:1}},
  })};
  const scope={id:a,db};
  assert.equal((await workspaceProjects(scope))[0].Package,undefined);
  const list=async()=>(await workspaceProjects(scope,false,undefined,true))[0];
  const detail=()=>workspaceDetail(scope,'42',false,undefined,true);
  const valid={tenant_id:a,project_id:'42',stage:'Live',trade:'Fit out',stage_source:'Notice',
    awarded_to:'Winning Co',priced_for:'Other Co',quote_status:'Returned',quote_source:'Estimate',internal:'private'};
  for (const invalid of [undefined,[],{...valid,tenant_id:b},{...valid,project_id:'43'},
      {...valid,quote_status:'Sent'},{...valid,quote_source:null},{...valid,priced_for:'  '},
      {...valid,quote_status:null},{...valid,quote_source:{private:true}},
      {...valid,stage:'Tender'},{...valid,awarded_to:null},{...valid,awarded_to:'   '},
      {...valid,stage_source:'   '},{...valid,trade:{private:true}}]) {
    row.package=invalid;
    await assert.rejects(list,/Invalid package/);
    await assert.rejects(detail,/Invalid package/);
  }
  row.package=null;
  assert.ok(matchesPackage(await list(),'unknown','unknown'));
  row.package=valid;
  const result=await list();
  assert.deepEqual(result.Package,(await detail()).Package);
  assert.doesNotMatch(JSON.stringify(result),/Injected|private|tenant_id/);
  assert.ok(matchesPackage(result,'check','unknown'));
  row.source_data.MainContractor='Winning Co';
  row.package={...valid,priced_for:' winning   CO '};
  assert.equal((await list()).Package.check_contractor,false);
  row.source_data.MainContractor='Listed Co';
  assert.equal((await list()).Package.check_contractor,true);
  assert.ok(!matchesPackage(result,'tender'));
  const project={FirstSeenAt:'2026-01-01',DiscoveredAfterBaseline:true,SiteClosed:false,
    SiteDetailsCheckedAt:'2026-01-01',Contact:{group:'none'}};
  assert.ok(!matchesContact(project,'new_uncontacted'));
  project.Contact.label='No contact logged';
  assert.ok(matchesContact(project,'new_uncontacted'));
  assert.ok(!matchesContact({...project,...result},'new_uncontacted'));
});

test('workspace mode is explicit and a typo cannot silently fall back', () => {
  assert.equal(workspaceMode('workspace'),true);
  assert.equal(workspaceMode('legacy'),false);
  assert.throws(() => workspaceMode('workspaces'));
});

test('distinct workspace sessions do not share results and revocation is immediate',async t => {
  const env = process.env;
  process.env = {
    SITEFINDER_ACCESS_MODE: 'workspace',
    VITE_SUPABASE_URL: 'https://fixture.invalid',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test',
    SUPABASE_SECRET_KEY: 'never-use',
  };
  t.after(() => { process.env = env; });
  const request = globalThis.fetch;
  const unexpected = [];
  let allowed = [a,b];
  let detailMissing = false;
  let pendingChange;
  let pageLimit = 0;
  let pageFailure;
  let membershipError = false;
  const queryLog = [];
  let role = 'viewer';
  const commands = [];
  const previews = [];
  let preview;
  let afterPreview;
  t.mock.method(globalThis,'fetch',async (url,init) => {
    const target = new URL(url);
    const headers = new Headers(init.headers);
    const filter = target.searchParams;
    if (target.origin !== 'https://fixture.invalid' || headers.get('apikey') !== 'public-test'
      || headers.get('authorization') !== 'Bearer synthetic-session') {
      unexpected.push(target.pathname);
      throw new Error('Unexpected request');
    }
    if (target.pathname === '/auth/v1/user') return Response.json({id:userId,email:'member@example.test'});
    if (target.pathname === '/rest/v1/tenant_members' && filter.get('user_id') === 'eq.'+userId) {
      if (membershipError) return Response.json({message:'test'}, {status:400});
      return Response.json(allowed.filter(id=>!filter.has('tenant_id') || filter.get('tenant_id')==='eq.'+id)
        .map(tenant_id=>({tenant_id,role})));
    }
    if (target.pathname === '/rest/v1/rpc/workspace_handoff_preview') {
      previews.push(JSON.parse(init.body));
      afterPreview?.();
      return Response.json(preview);
    }
    if (target.pathname === '/rest/v1/rpc/workspace_research_action') {
      const command = JSON.parse(init.body);
      commands.push(command);
      const {op,target:id,payload} = command;
      if (op==='queue') return Response.json({runId:id,status:'queued',companyCount:1});
      if (op==='control') return Response.json({status:'queued'});
      if (op==='review') return Response.json({decision:payload.decision});
    }
    if (target.pathname === '/rest/v1/ccs_projects' && filter.get('is_active') === 'eq.true') {
      const id = allowed.find(id=>filter.get('tenant_id')==='eq.'+id);
      if (id) {
        queryLog.push(id);
        if (pageLimit && !filter.has('project_id')) {
          assert.match(headers.get('prefer'),/count=exact/);
          return Response.json(Array.from({length:pageLimit},(_,i)=>({
            tenant_id:id,project_id:String(1000+i),source_data:{Name:id}
          })),{headers:{'Content-Range':`0-${pageLimit-1}/${pageLimit+1}`}});
        }
        if (pendingChange) {
          allowed = pendingChange;
          pendingChange = null;
        }
        if (pageLimit) {
          assert.equal(filter.get('project_id'),'gt.'+(999+pageLimit));
          if (pageFailure==='empty') return Response.json([]);
          return Response.json([{
            tenant_id:pageFailure==='foreign'?(id===a?b:a):id,
            project_id:pageFailure==='duplicate'?'1000':String(1000+pageLimit),
            source_data:{Name:id},
          }]);
        }
        if (filter.has('project_id')) {
          if (filter.get('project_id') !== 'in.(42,site42)') unexpected.push('detail filter');
          return Response.json(detailMissing ? [] : [{tenant_id:id,project_id:'site42',detail_data:{Name:id}}]);
        }
        return Response.json([{tenant_id:id,project_id:'site42',source_data:{Name:id,LaId:'Glasgow'}}],
          {headers:{'Content-Range':'0-0/1'}});
      }
    }
    unexpected.push(target.pathname);
    throw new Error('Unscoped request');
  });
  let app;
  t.mock.method(express.application,'listen',function(){ app=this; });
  await import('./server.js?workspace-test');
  const server = createServer(app);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(path,workspace,expected) {
    const headers = {Authorization:'Bearer synthetic-session'};
    if (workspace) headers['X-SiteFinder-Workspace'] = workspace;
    const response = await request(base+path,{headers});
    assert.equal(response.status,expected,path);
    if (expected===200) assert.match(response.headers.get('cache-control'),/no-store/);
    return response.json();
  }
  for (const path of ['/','/index.html','/assets/main.js','/projects/42']) {
    const response = await request(base+path);
    assert.equal(response.status,404);
    assert.deepEqual(await response.json(),{error:'Workspace API only'});
  }
  assert.equal((await request(base+'/api/projects')).status,401);
  await call('/api/projects',null,403);
  await call('/api/workspace/access',null,403);
  for(const id of [a,b])assert.deepEqual(await call('/api/workspace/access',id,200),{workspace:id,role:'viewer'});
  await call('/api/projects','unknown',403);
  await call('/mcp',userId,403);
  await call('/api/projects/42',userId,403);
  await call('/api/research/worker/claim',a,404);
  for(const team of [a,b]) for(const ref of ['0','site0042','42'.repeat(33)]) {
    await call('/api/projects/'+ref,team,400);
    const response=await request(base+'/api/workspace/notes/'+ref,
      {headers:{Authorization:'Bearer synthetic-session','X-SiteFinder-Workspace':team}});
    assert.equal(response.status,400);
  }
  assert.deepEqual(queryLog,[]);
  const pages = await Promise.all([a,b].map(id=>call('/api/projects?region=all',id,200)));
  assert.deepEqual(pages.map(p=>p.projects[0].Name),[a,b]);
  assert.equal((await call('/api/projects/site42',a,200)).Name,a);
  for (const id of [a,b]) {
    await call('/api/projects?site_finish_quarter=2027-Q5',id,400);
    await call('/api/projects?site_finish_quarter=unknown&site_finish_quarter=2027-Q1',id,400);
    assert.deepEqual((await call('/api/projects?site_finish_quarter=unknown',id,200)).projects.map(p=>p.Name),[id]);
    assert.equal((await call('/api/projects?site_finish_quarter=2027-Q1',id,200)).total,0);
    for (const path of ['/api/projects','/api/projects/42']) {
      allowed = [a,b];
      pendingChange = allowed.filter(other=>other!==id);
      assert.deepEqual(await call(path,id,403),{error:'Workspace access changed'});
    }
    allowed = [a,b];
    pageLimit = 2;
    const capped=await call('/api/projects',id,200);
    assert.deepEqual(capped.projects.map(p=>p.Id),['1000','1001','1002']);
    assert.ok(capped.projects.every(p=>p.Name===id));
    for (pageFailure of ['empty','duplicate','foreign']) {
      assert.deepEqual(await call('/api/projects',id,502),{error:'Project feed unavailable'});
    }
    pageFailure = undefined;
    pendingChange = allowed.filter(other=>other!==id);
    pageLimit = 500;
    assert.deepEqual(await call('/api/projects',id,403),{error:'Workspace access changed'});
    pageLimit = 0;
    allowed = [id];
    pendingChange = [a,b];
    assert.deepEqual(await call('/api/projects',null,403),{error:'Workspace access changed'});
  }
  detailMissing = true;
  await call('/api/projects/42',b,404);
  allowed = [b];
  await call('/api/workspace/access',a,403);
  assert.deepEqual(await call('/api/workspace/access',b,200),{workspace:b,role:'viewer'});
  await call('/api/projects',a,403);
  assert.equal((await call('/api/projects',null,200)).projects[0].Name,b);
  const post = async (path,body,expected)=>{
    const result = await request(base+'/api/research/'+path,{method:'POST',body:JSON.stringify(body),
      headers:{Authorization:'Bearer synthetic-session','Content-Type':'application/json','X-SiteFinder-Workspace':b}});
    assert.equal(result.status,expected);
    return result.json();
  };
  const payload = {name:'Trial',companies:[{companyId:'one',companyName:'One',domain:'one.test'}],
    sources:{website:true,apollo:false,procurement:false,companiesHouse:false},apolloMaxPeople:1,procurementDays:0};
  await post('runs',payload,403);
  const lead='77777777-7777-4777-8777-777777777777';
  const path='/api/outreach/'+lead+'/preview';
  await call(path,b,403);
  role='member';
  await call(path,a,403);
  await call('/api/outreach/not-an-id/preview',b,400);
  assert.deepEqual(previews,[]);
  preview=null;
  await call(path,b,404);
  preview={provider:'gmail',digest:'bad'};
  await call(path,b,503);
  for (const provider of ['gmail','attio']) {
    preview={provider,digest:'a'.repeat(64),account:'private',dispatchAuthorized:true};
    assert.deepEqual(await call(path+'?tenant_id='+a,b,200),{
      provider,digest:preview.digest,previewOnly:true,dispatchAuthorized:false,
    });
  }
  assert.deepEqual(previews,Array(4).fill({t:b,lead}));
  for (const id of [a,b]) {
    for (const change of ['removed','viewer','unavailable']) {
      allowed=[a,b];
      role='member';
      afterPreview=()=>{
        if(change==='removed') allowed=allowed.filter(other=>other!==id);
        if(change==='viewer') role='viewer';
        if(change==='unavailable') membershipError=true;
      };
      const result=await call(path,id,change==='unavailable'?503:403);
      assert.deepEqual(result,{error:change==='unavailable'?'Preview unavailable':'Workspace access changed'});
      assert.deepEqual(previews.at(-1),{t:id,lead});
      afterPreview=null;
      membershipError=false;
    }
  }
  allowed=[b];
  role='member';
  await post('runs',{...payload,tenant_id:a},400);
  await post('runs',{...payload,sources:{...payload.sources,apollo:true}},403);
  assert.deepEqual(commands,[]);
  const {runId} = await post('runs',payload,201);
  assert.equal((await post('runs/'+runId+'/control',{status:'running'},200)).status,'queued');
  const candidateId='44444444-4444-4444-8444-444444444444';
  const decision=await post('candidates/'+candidateId+'/review',{decision:'approved'},200);
  assert.equal(decision.crmWritebackAuthorized,false);
  assert.deepEqual(commands,[
    {t:b,op:'queue',target:runId,payload},
    {t:b,op:'control',target:runId,payload:{status:'running'}},
    {t:b,op:'review',target:candidateId,payload:{decision:'approved'}},
  ]);
  membershipError = true;
  await call('/api/projects',b,503);
  assert.deepEqual(unexpected,[]);
});

test('workspace briefing works without a CRM and never defaults to the legacy tenant',async t=>{
  const workspace='20000000-0000-4000-8000-000000000001';
  assert.throws(()=>createSiteFinderClient('  ','session',workspace),/SITEFINDER_URL/);
  const server=createSiteFinderMcpServer({client:{
    workspace:true,workspaceId:workspace,
    listProjects:async()=>({workspace,projects:[],lastImport:{capturedAt:new Date().toISOString()}}),
  }});
  const agent=new Client({name:'standalone',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await agent.close();await server.close()});
  await server.connect(right);
  await agent.connect(left);
  assert.equal(agent.getServerVersion().name,'sitefinder');
  const {tools}=await agent.listTools();
  const brief=tools.find(tool=>tool.name==='get_bd_brief');
  assert.match(brief.description,/No CRM required/);
  assert.doesNotMatch(JSON.stringify(tools),/\b(GSD|Attio)\b/i);
  const result=await agent.callTool({name:'get_bd_brief',arguments:{expected_workspace_id:workspace}});
  assert.ok(!result.isError,result.content[0].text);
  assert.equal(JSON.parse(result.content[0].text).new_projects.total,0);
});

test('agent verifies the release before every follow-up tool for each contractor',async t=>{
  const revision='a'.repeat(40);
  for (const n of [1,2]) {
    const workspace='20000000-0000-4000-8000-00000000000'+n;
    const job={Id:'42',Name:'Private '+n,MainContractorId:n,FirstSeenAt:'2026-01-01T00:00:00Z',
      DiscoveredAfterBaseline:true,Contact:{group:'none',label:'No contact logged'}};
    let reads=0;
    const client={workspace:true,workspaceId:workspace,revision,
      identity:async()=>({workspace_id:workspace,role:'viewer'}),
      listProjects:async()=>{reads++;return {workspace,projects:[job]}},
      getProject:async()=>{reads++;return job},health:async()=>({ok:true})};
    const server=createSiteFinderMcpServer({client});
    const agent=new Client({name:'versioned',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const call=(name,args)=>agent.callTool({name,arguments:args});
    const identity=JSON.parse((await call('get_workspace_context',{})).content[0].text);
    assert.equal(identity.staging_revision,revision);
    const scope={expected_workspace_id:workspace,expected_revision:identity.staging_revision};
    for (const [name,params] of Object.entries({
      get_task_project_context:{site_ids:['42']},get_project:{site_id:'42'},get_bd_brief:{},
      list_locations:{},list_contractors:{},sitefinder_status:{},search_projects:{},
    })) {
      const before=reads;
      const refused=await call(name,{...scope,...params,expected_revision:'b'.repeat(40)});
      assert.equal(refused.isError,true,name);
      assert.match(refused.content[0].text,/reconnect/);
      assert.doesNotMatch(refused.content[0].text,/Private/);
      assert.equal(reads,before);
      const result=await call(name,{...scope,...params});
      assert.ok(!result.isError,result.content[0].text);
      const data=JSON.parse(result.content[0].text);
      assert.equal(data.staging_revision,revision);
      if (name==='get_bd_brief') {
        assert.equal(data.daily_review.search_projects.expected_revision,revision);
        assert.equal(data.new_projects.search_projects.expected_revision,revision);
      }
      if (name==='get_task_project_context') {
        assert.equal(data.other_jobs_by_site['42'].search_all_including_current.expected_revision,revision);
        assert.match(data.task_context_digest,/^[a-f0-9]{64}$/);
        const continuation={...scope,...params,task_context_digest:data.task_context_digest};
        assert.ok(!(await call(name,continuation)).isError);
        const original=job.Contact;
        job.Contact={group:'review',label:'Do not contact'};
        const stale=await call(name,continuation);
        const held=await call('get_bd_brief',scope);
        assert.ok(!held.isError,held.content[0].text);
        assert.equal(JSON.parse(held.content[0].text).do_not_contact.total,1);
        const mixed=await call('get_bd_brief',{...scope,task_context_digest:data.task_context_digest});
        assert.equal(mixed.isError,true);
        assert.match(mixed.content[0].text,/restart/i);
        assert.doesNotMatch(mixed.content[0].text,/Private/);
        const morning=await openWorkspaceSession(agent,workspace,revision);
        await morning.read('get_bd_brief');
        job.Contact=original;
        await assert.rejects(morning.taskCards(['42']),/Discard the briefing/);
        await assert.rejects(morning.read('sitefinder_status'),/Discard the briefing/);
        assert.equal(stale.isError,true);
        assert.match(stale.content[0].text,/restart/i);
        assert.doesNotMatch(stale.content[0].text,/Private/);
      }
    }
  }
});

test('briefing lists and other jobs reject a new hold even when the requested page is unchanged',async t=>{
  for (const n of [1,2]) {
    const team='20000000-0000-4000-8000-00000000000'+n;
    const projects=['42','43'].map(Id=>({Id,Name:'Private '+Id,MainContractorId:Id,
      FirstSeenAt:'2026-01-01T00:00:00Z',DiscoveredAfterBaseline:true,
      Package:{stage:'Tender'},Contact:{group:'none',label:'No contact logged'}}));
    const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:team,
      identity:async()=>({workspace_id:team,role:'admin'}),listProjects:async()=>({workspace:team,projects})}});
    const agent=new Client({name:'brief-lists',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const session=await openWorkspaceSession(agent,team);
    const brief=await session.read('get_bd_brief');
    const {cards}=await session.taskCards(['42']);
    const portfolio=cards[0].other_jobs.search_all_including_current;
    const lists=[portfolio,...Object.values(brief).filter(item=>item?.search_projects).map(item=>item.search_projects)];
    const search=args=>agent.callTool({name:'search_projects',arguments:args});
    for(const args of lists) {
      assert.equal(args.task_context_digest,brief.task_context_digest);
      const page=await search(args);
      assert.ok(!page.isError,page.content[0].text);
      assert.equal(JSON.parse(page.content[0].text).task_context_digest,brief.task_context_digest);
    }
    assert.ok((await search({...portfolio,expected_workspace_id:undefined})).isError);
    const reverse=await openWorkspaceSession(agent,team);
    await reverse.read('search_projects',{main_contractor_id:'42'});
    projects[1].Contact={group:'review',label:'Do not contact'};
    await assert.rejects(reverse.taskCards(['42']),/discard/i);
    for(const args of lists){
      const changed=await search(args);
      assert.equal(changed.isError,true,JSON.stringify(args));
      assert.doesNotMatch(changed.content[0].text,/Private/);
    }
    await assert.rejects(session.read('search_projects',{main_contractor_id:'42'}),/discard/i);
    const fresh=await openWorkspaceSession(agent,team);
    assert.equal((await fresh.read('get_bd_brief')).do_not_contact.total,1);
  }
});

test('daily checks stay visible alongside existing task positions, without implying a second chase',async t=>{
  const capture=new Date(Date.now()-1000).toISOString();
  for(const n of [1,2]){
    const team='20000000-0000-4000-8000-00000000000'+n;
    const refs=n===1?['site42','43','42',null]:undefined;
    const projects=['42','43','44'].map((Id,i)=>({Id,Name:team+Id,FirstSeenAt:capture,
      DiscoveredAfterBaseline:true,SiteClosed:false,SiteDetailsCheckedAt:capture,
      Contact:{group:'review',label:i?'Check other job':'Do not contact',
        assignment:{status:'other',trackingUpdatedAt:capture},
        quoteReview:{at:'2025-01-0'+(i+1)+'T10:00:00Z'}}}));
    const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:team,
      identity:async()=>({workspace_id:team,role:'viewer'}),
      listProjects:async()=>({workspace:team,projects,lastImport:{capturedAt:capture}})}});
    const agent=new Client({name:'daily',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const session=await openWorkspaceSession(agent,team);
    const {review,task_coverage}=await session.morningReview(refs,{limit:1});
    const start=review.daily_review;
    assert.equal(start.total,3);
    assert.equal(start.next_offset,1);
    assert.deepEqual(start.examples[0].task_indices,refs?[0,2]:null);
    assert.equal(start.examples[0].contact,'Do not contact');
    start.search_projects.daily_review_digest='0'.repeat(64);
    const rest=await session.nextDailyPage(refs);
    assert.equal(rest.task_coverage,task_coverage);
    assert.deepEqual(rest.examples.map(p=>p.site_id),['43','44']);
    for (const p of [...start.examples,...rest.examples]) {
      assert.equal(p.tracking_assignee,'other');
      assert.equal(p.tracking_updated_at,capture);
      assert.match(p.assignment_hold,/Another account/);
    }
    assert.deepEqual(rest.examples.map(p=>p.task_indices),refs?[[1],[]]:[null,null]);
    assert.ok(rest.examples.every(p=>p.needs_review && p.contact==='Check other job' &&
      p.reasons[0].label==='Quote review' && p.project===team+p.site_id));
    assert.equal(rest.next_offset,null);
    assert.equal(await session.nextDailyPage(refs),null);
    const changed=await openWorkspaceSession(agent,team);
    await changed.morningReview(refs,{limit:1});
    await assert.rejects(changed.nextDailyPage([]),/discard/i);
    const stale=await openWorkspaceSession(agent,team);
    await stale.morningReview(refs,{limit:1});
    projects[0].Contact.quoteReview.at='2025-01-04T10:00:00Z';
    await assert.rejects(stale.nextDailyPage(refs),/discard/i);
    await assert.rejects(stale.read('get_bd_brief'),/discard/i);
  }
});

test('morning review separates tasks from research per workspace, even across ranked pages',async t=>{
  const capture=new Date(Date.now()-1000).toISOString();
  for (const n of [1,2]) {
    const team='20000000-0000-4000-8000-00000000000'+n;
    const projects=['42','43','44'].map(Id=>({Id,Name:team+Id,MainContractorId:'7',
      FirstSeenAt:capture,DiscoveredAfterBaseline:true,SiteClosed:false,SiteDetailsCheckedAt:capture,
      Contact:{group:'none',label:'No contact logged'}}));
    const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:team,
      identity:async()=>({workspace_id:team,role:'viewer'}),
      listProjects:async()=>({workspace:team,projects,lastImport:{capturedAt:capture}})}});
    const agent=new Client({name:'morning',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await agent.close();await server.close()});
    await server.connect(right);
    await agent.connect(left);
    const session=await openWorkspaceSession(agent,team);
    const prefs={limit:1,priorities:[{main_contractor_id:'7'}]};
    const refs=n===1 ? ['site42',null,'42','43'] : undefined;
    const {tasks,task_coverage,unresolved_tasks,review}=await session.morningReview(refs,prefs);
    assert.equal(task_coverage,refs?'unresolved_links':'not_checked');
    assert.equal(unresolved_tasks,refs?1:null);
    assert.equal(tasks?.cards.length,refs?.length);
    for(const list of [review.new_without_contact,review.new_business_shortlist]){
      assert.equal(list.register_total,3);
      assert.equal(Object.hasOwn(list,'examples'),false);
      assert.deepEqual(list.already_assigned,refs?[{site_id:'42',task_indices:[0,2]}]:[]);
      assert.deepEqual(list.research.map(p=>p.project),refs?[]:[team+'42']);
    }
    const next={...prefs,shortlist_cursor:review.new_business_shortlist.next_cursor};
    assert.equal(review.new_without_contact.next_offset,1);
    // The ordinary worklist is independent of the ranked shortlist and
    // advances over all rows, even when the entire page is assigned.
    review.new_without_contact.search_projects.contact='contacted';
    if (tasks) tasks.cards[3].matched=false;
    const page=await session.nextResearchPage(refs,1);
    assert.equal(page.register_total,3);
    assert.equal(page.task_coverage,task_coverage);
    assert.equal(page.next_offset,2);
    assert.deepEqual(page.already_assigned,refs?[{site_id:'43',task_indices:[3]}]:[]);
    assert.deepEqual(page.research.map(p=>p.project_name),refs?[]:[team+'43']);
    assert.equal(Object.hasOwn(page,'projects'),false);
    const changedTasks=await openWorkspaceSession(agent,team);
    await changedTasks.morningReview(refs,prefs);
    await assert.rejects(changedTasks.nextResearchPage(refs?[...refs].reverse():[]),/discard/i);
    const pending=await openWorkspaceSession(agent,team);
    await pending.morningReview(refs,prefs);
    const reordered=await openWorkspaceSession(agent,team);
    await reordered.morningReview(refs,prefs);
    await assert.rejects(reordered.morningReview(refs ? [...refs].reverse() : [],next),/discard/i);
    const wrong=await openWorkspaceSession(agent,team);
    await assert.rejects(wrong.morningReview(refs,{expected_workspace_id:a}),/discard/i);
    const ranked=(await session.morningReview(refs,next)).review;
    assert.equal(ranked.new_without_contact.next_offset,2);
    const second=ranked.new_business_shortlist;
    assert.deepEqual(second.already_assigned,refs?[{site_id:'43',task_indices:[3]}]:[]);
    assert.deepEqual(second.research.map(p=>p.site_id),refs?[]:['43']);
    const end=await session.nextResearchPage(refs);
    assert.equal(end.next_offset,null);
    assert.deepEqual(end.research.map(p=>p.site_id),['44']);
    assert.equal(await session.nextResearchPage(refs),null);
    // A valid server cursor still belongs to one particular step in this
    // session. Retrying an earlier page must not repeat a research suggestion.
    const last={...prefs,shortlist_cursor:second.next_cursor};
    const final=(await session.morningReview(refs,last)).review.new_business_shortlist;
    assert.deepEqual(final.research.map(p=>p.site_id),['44']);
    assert.equal(final.next_cursor,null);
    await assert.rejects(session.morningReview(refs,last),/discard/i);
    await assert.rejects(session.read('get_bd_brief'),/discard/i);

    const skipped=await openWorkspaceSession(agent,team);
    const start=(await skipped.morningReview(refs,prefs)).review.new_business_shortlist;
    Object.assign(start.next_cursor,last.shortlist_cursor);
    await assert.rejects(skipped.morningReview(refs,last),/discard/i);

    const parallel=await openWorkspaceSession(agent,team);
    await parallel.morningReview(refs,prefs);
    await Promise.all([1,2].map(()=>assert.rejects(parallel.morningReview(refs,next),/discard/i)));
    await assert.rejects(parallel.nextResearchPage(refs),/discard/i);
    // No package evidence is a valid unknown, distinct from zero matches.
    for (const [rule,missing] of [[{trade:'Roofing'},true],[{main_contractor_id:'8'},false]]) {
      const plain=await openWorkspaceSession(agent,team);
      const {review}=await plain.morningReview(refs,{priorities:[rule]});
      if (missing) assert.equal(review.new_business_shortlist,null);
      else {
        assert.equal(review.new_business_shortlist.register_total,0);
        assert.equal(review.new_business_shortlist.next_cursor,null);
      }
    }
    for (const corrupt of [
      list=>{ list.examples[0].site_id='42' },
      list=>{ list.offset++ },
      list=>{ list.total-- },
      list=>{ list.next_cursor.offset++ },
      list=>{ list.next_cursor=null },
    ]) {
      const faulty=await openWorkspaceSession({async callTool(request) {
        const reply=await agent.callTool(request);
        if(request.arguments.shortlist_cursor){
          const data=JSON.parse(reply.content[0].text);
          corrupt(data.new_business_shortlist);
          reply.content[0].text=JSON.stringify(data);
        }
        return reply;
      }},team);
      await faulty.morningReview(refs,prefs);
      await assert.rejects(faulty.morningReview(refs,next),/discard/i);
      await assert.rejects(faulty.read('get_bd_brief'),/discard/i);
    }
    for (const corrupt of [
      p=>{ p.projects[0].site_id='42' },
      p=>{ p.total_matches++ },
      p=>{ p.projects[0].needs_review=true },
    ]) {
      const faulty=await openWorkspaceSession({async callTool(request) {
        const reply=await agent.callTool(request);
        if(request.name==='search_projects'){
          const data=JSON.parse(reply.content[0].text);
          corrupt(data);
          reply.content[0].text=JSON.stringify(data);
        }
        return reply;
      }},team);
      await faulty.morningReview(refs,prefs);
      await assert.rejects(faulty.nextResearchPage(refs),/discard/i);
      await assert.rejects(faulty.read('get_bd_brief'),/discard/i);
    }
    projects[2].Contact={group:'review',label:'Do not contact'};
    await assert.rejects(pending.nextResearchPage(refs),/discard/i);
    await assert.rejects(pending.read('get_bd_brief'),/discard/i);
    await assert.rejects(session.morningReview(refs,prefs),/discard/i);
    const fresh=await openWorkspaceSession(agent,team);
    const restarted=await fresh.morningReview([],prefs);
    assert.equal(restarted.task_coverage,'supplied_tasks_only');
    assert.equal(restarted.review.do_not_contact.total,1);
    assert.equal(restarted.review.new_without_contact.register_total,2);
  }
});

test('SDK rejects mixed briefing snapshots even for parallel reads or servers ignoring the digest',async()=>{
  for (const team of [a,b]) {
    const response=digest=>({content:[{type:'text',text:JSON.stringify({
      workspace_id:team,task_context_digest:digest,
    })}]});
    const first='1'.repeat(64);
    for (const changed of [undefined,'2'.repeat(64)]) {
      const pending=Promise.withResolvers();
      const agent={callTool:async({name})=>name==='get_bd_brief' ? pending.promise : response(first)};
      const session=await openWorkspaceSession(agent,team);
      const brief=session.read('get_bd_brief');
      await session.read('get_task_project_context',{site_ids:['42']});
      pending.resolve(response(changed));
      await assert.rejects(brief,/Discard the briefing/);
      await assert.rejects(session.read('sitefinder_status'),/Discard the briefing/);
    }
  }
});

test('SDK cards preserve task slots, send unique references and stop on mixed imports',async()=>{
  for (const team of [a,b]) {
    const calls=[];
    const references=Array.from({length:51},(_,i)=>String(i+1));
    const projects=references.map(Id=>({Id,Name:team+' Site '+Id,Contact:{
      group:'none',label:'No contact logged',referenceConflict:Id==='26',
    }}));
    let change;
    const agent={callTool:async({name,arguments:args})=>{
      const data={workspace_id:team};
      if(name!=='get_workspace_context'){
        assert.equal(name,'get_task_project_context');
        calls.push(args);
        const capturedAt=change==='missing' ? null :
          change==='changed' && calls.length===2 ? '2026-12-14T11:00:00Z' : '2026-12-14T10:00:00Z';
        const rows=change==='hold' && calls.length===2
          ? [{...projects[0],Contact:{group:'review',label:'Do not contact'}},...projects.slice(1)]
          : projects;
        Object.assign(data,taskProjectContext({workspace:team,projects:rows,lastImport:{capturedAt}},args.site_ids));
        if(change==='legacy' && calls.length===2)delete data.task_context_digest;
        if(change==='order')data.results.reverse();
      }
      return {content:[{type:'text',text:JSON.stringify(data)}]};
    }};
    const session=await openWorkspaceSession(agent,team);
    const ids=[null,'unrelated private task','01',1,...references,'site1','99'];
    const {cards}=await session.taskCards(ids);
    assert.equal(cards.length,ids.length);
    assert.deepEqual(calls.map(call=>call.site_ids.length),[25,25,2]);
    assert.deepEqual(calls.flatMap(call=>call.site_ids),[...references,'99']);
    assert.ok(calls.every(call=>call.expected_workspace_id===team));
    assert.equal(calls[0].task_context_digest,undefined);
    assert.match(calls[1].task_context_digest,/^[a-f0-9]{64}$/);
    assert.equal(calls[1].task_context_digest,calls[2].task_context_digest);
    assert.doesNotMatch(JSON.stringify(calls),/private task/);
    assert.deepEqual(cards.map((c,i)=>c.matched?null:i).filter(i=>i!==null),[0,1,2,3,29,56]);
    assert.equal(cards[29].reason,'Check project reference');
    assert.equal(cards[29].manual_reference,undefined);
    assert.deepEqual(cards[4],cards[55]);
    cards[4].project.project='separate task';
    assert.equal(cards[55].project.project,team+' Site 1');
    for(change of ['changed','missing','order','hold','legacy']){
      calls.length=0;
      const fresh=await openWorkspaceSession(agent,team);
      await assert.rejects(fresh.taskCards(ids),/Discard the briefing/);
      assert.ok(calls.length<=2);
    }
  }
});

test('SDK briefing rejects mixed replies, lost connections and pending reads after failure',async()=>{
  const revision='a'.repeat(40);
  for(const [team,other] of [[a,b],[b,a]]){
    const reply=(id,sha)=>({content:[{type:'text',text:JSON.stringify({
      workspace_id:id,staging_revision:sha,private:'never print a rejected result',
    })}]});
    for(const failed of [
      ()=>reply(other,revision),()=>reply(team),()=>reply(team,'b'.repeat(40)),
      ()=>{throw Error('private transport details')},()=>({isError:true,...reply(team,revision)}),
    ]){
      const pending=Promise.withResolvers();
      const calls=[];
      const session=await openWorkspaceSession({callTool:async request=>{
        calls.push(request);
        if(request.name==='get_workspace_context')return reply(team,revision);
        if(request.name==='search_projects')return pending.promise;
        return failed();
      }},team,revision);
      const page=session.read('search_projects',{offset:0});
      assert.deepEqual(calls[1].arguments,{offset:0,expected_workspace_id:team,expected_revision:revision});
      await assert.rejects(session.read('get_bd_brief'),/Discard the briefing/);
      pending.resolve(reply(team,revision));
      await assert.rejects(page,/Discard the briefing/);
      await assert.rejects(session.read('sitefinder_status'),/Discard the briefing/);
      assert.equal(calls.length,3);
    }
    for(const args of [{expected_workspace_id:other},{expected_revision:'f'.repeat(40)}]){
      let calls=0;
      const session=await openWorkspaceSession({callTool:async()=>{calls++;return reply(team,revision)}},team,revision);
      await assert.rejects(session.read('search_projects',args),/Discard the briefing/);
      assert.equal(calls,1);
    }
  }
});

test('workspace MCP stops on changed or missing staging revision and requires reconnection',async t=>{
  const first='a'.repeat(40);
  let revision;
  let sent;
  t.mock.method(globalThis,'fetch',async (url,{headers})=>{
    sent=headers['X-SiteFinder-Revision'];
    if (revision==='conflict') return new Response(null,{status:409});
    return Response.json({workspace:a,projects:[]},{headers:revision?{'X-SiteFinder-Revision':revision}:{}});
  });
  for (const [before,after] of [[first,'b'.repeat(40)],[first,null],[null,first],[first,'conflict'],[first,'invalid']]) {
    const client=createSiteFinderClient('https://fixture.invalid','session',a);
    revision=before;
    await client.identity();
    revision=after;
    await assert.rejects(client.listProjects(),/reconnect/i);
    assert.equal(sent,before??undefined);
    revision=before;
    await assert.rejects(client.getProject('42'),/reconnect/i);
  }
});

test('MCP passes workspace and user credentials on each lookup, refuses redirects',async t=>{
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push([url,options.headers.Authorization,options.headers['X-SiteFinder-Workspace'],options.redirect]);
    return Response.json({workspace:a,projects:[],total:0,coverage:{projects:0}});
  });
  const client = createSiteFinderClient('https://fixture.invalid','session',a);
  await client.listProjects();
  await client.getProject('site42');
  assert.deepEqual(calls,['/api/projects','/api/projects/42'].map(path=>[
    'https://fixture.invalid'+path,'Bearer session',a,'error',
  ]));
});

test('worker session, expected workspace and scoped queue are all required',async t=>{
  const env = process.env;
  process.env = {
    SITEFINDER_ACCESS_MODE:'workspace', VITE_SUPABASE_URL:'https://fixture.invalid',
    VITE_SUPABASE_PUBLISHABLE_KEY:'public-test', SUPABASE_SECRET_KEY:'never-use',
    RESEARCH_AGENT_INGEST_TOKEN:'legacy',
  };
  t.after(()=>{process.env=env;});
  const tenant = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const runId = '33333333-3333-4333-8333-333333333333';
  const taskId = stableResearchTaskId(runId,'company');
  const created_at = '2026-12-01T12:00:00.123456+00:00';
  const request = globalThis.fetch;
  const calls = [];
  let active = true;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const target = new URL(url);
    const filter = target.searchParams;
    const headers = new Headers(init.headers);
    const table = target.pathname.split('/').at(-1);
    const body = init.body && JSON.parse(init.body);
    const one = row=>Response.json(headers.get('accept')?.includes('object') ? row : [row]);
    assert.equal(target.origin,'https://fixture.invalid');
    assert.equal(headers.get('apikey'),'public-test');
    if (table==='user') {
      if (headers.get('authorization')!=='Bearer worker') return Response.json({message:'bad'},{status:401});
      return Response.json({id:userId});
    }
    assert.equal(headers.get('authorization'),'Bearer worker');
    if (table==='tenant_members') return Response.json([]);
    if (table==='research_workers') {
      assert.equal(filter.get('user_id'),'eq.'+userId);
      return active && filter.get('tenant_id')==='eq.'+tenant ? one({tenant_id:tenant}) : Response.json([]);
    }
    calls.push([table,init.method]);
    if(init.method==='POST') {
      assert.equal(table,'workspace_research_evidence');
      assert.deepEqual(body,{t:tenant,kind:'event',payload:{
        run_id:runId,sequence:2,event_type:'run',message:'test',
      }});
      return Response.json(true);
    }
    assert.equal(filter.get('tenant_id'),'eq.'+tenant);
    if(init.method==='PATCH') {
      assert.equal('configuration' in body,false);
      assert.equal('tenant_id' in body,false);
      if(table==='research_tasks') {
        assert.equal(filter.get('run_id'),'eq.'+runId);
        assert.equal(filter.get('company_id'),'eq.company');
        assert.equal('domain' in body,false);
        return one({id:taskId});
      }
      assert.equal(filter.get('status'),'eq.queued');
      return one({id:runId});
    }
    if(table==='research_tasks') return Response.json([{
      id:taskId,run_id:runId,company_id:'company',company_name:'Test',
      domain:'example.test',status:'waiting',created_at,
    }]);
    if(filter.has('id')) return one({status:'running'});
    return Response.json([{
      id:runId,name:'Test',source:'file',status:'queued',company_limit:1,created_at,
      configuration:{requestedSources:['website'],apolloMaxPeople:1,procurementDays:0,
        companies:[{companyId:'company',domain:'example.test'}],requestedBy:other,requestVersion:1},
    }]);
  });
  let app;
  t.mock.method(express.application,'listen',function(){app=this;});
  await import('./server.js?worker-test');
  const server = createServer(app);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/api/research/';
  async function send(path,id,body,status,token='worker'){
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+token};
    if(id) headers['X-SiteFinder-Workspace']=id;
    const result=await request(base+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
    assert.equal(result.status,status,path);
    return result.json();
  }
  const claim={workerId:'test',availableSources:['website']};
  await send('worker/claim',tenant,claim,401,'legacy');
  await send('worker/claim',null,claim,403);
  await send('worker/claim',other,claim,403);
  await send('runs',tenant,{},403);
  assert.deepEqual(calls,[]);
  assert.equal((await send('worker/claim',tenant,claim,200)).run.id,runId);
  await send('runs/'+runId+'/control',tenant,undefined,200);
  await send('ingest',tenant,{type:'task.upsert',task:{
    id:taskId,runId,companyId:'company',companyName:'Test',domain:'example.test',status:'running',
  }},202);
  const event={type:'event.append',event:{runId,sequence:2,eventType:'run',message:'test'}};
  await send('ingest',tenant,{...event,tenant_id:other},400);
  await send('ingest',tenant,event,202);
  active=false;
  await send('ingest',tenant,event,403);
  assert.deepEqual(calls,[['research_runs','GET'],['research_tasks','GET'],['research_runs','PATCH'],
    ['research_runs','GET'],['research_tasks','PATCH'],['workspace_research_evidence','POST']]);
});
