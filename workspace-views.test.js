import test from 'node:test';
import assert from 'node:assert/strict';
import {loadWorkspaceViews,checkedViews,settingsVersion,reviewTeamProposal} from './workspace-views.js';
import {previewTeamSettings} from './scripts/review-team-settings.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {createSiteFinderMcpServer} from './mcp/sitefinder-mcp.js';
import {priorityRules} from './workspace-discovery.js';
import {bdBrief} from './mcp/bd-brief.js';
import {focusFor,targetTrades} from './src/teamFocus.js';

const origin='https://first.test';
const id='20000000-0000-4000-8000-000000000001';
const other='20000000-0000-4000-8000-000000000002';
const view={name:'School work',new_since:'30',priorities:[{project_type:'Education',trade:'Steel'}]};
const entry={workspace_id:id,views:[view]};
const profiles=(workspaces,url=origin)=>loadWorkspaceViews(JSON.stringify({origin,workspaces}),url);

test('operator profiles stay in the selected database and workspace or fail closed',()=>{
  assert.equal(loadWorkspaceViews(undefined,origin)(id),undefined);
  const read=profiles([entry]);
  assert.deepEqual(checkedViews(read(id),id),[view]);
  assert.equal(read(other),undefined);
  assert.throws(()=>checkedViews(read(id),other),/Cannot verify/);
  assert.throws(()=>profiles([entry],'https://second.test'),/configuration/);
  assert.throws(()=>profiles([entry,entry]),/configuration/);
  for(const changed of [{name:' '},{name:'https://private.test'},{new_since:'daily'},
    {priorities:[{trade:'Steel',location:'West'},{location:'west',trade:'steel'}]},
    {notes:'secret'},{priorities:[{phone:'private'}]},{priorities:[]},{priorities:[{project_type:'unknown'}]}])
    assert.throws(()=>profiles([{...entry,views:[{...view,...changed}]}]),
      err=>/configuration/.test(err.message) && !/secret|private/.test(err.message));
  assert.throws(()=>profiles([{...entry,views:[view,{...view,name:'school WORK'}]}]),/configuration/);
});

test('a changed shortlist, task source or morning order invalidates the briefing and the ranked continuation',()=>{
  const now=new Date().toISOString();
  const morning={task_source:'external',order:['tasks','tenders','discovery']};
  const feed={workspace:id,shortlistProfile:{...entry,morning},projects:['1','2'].map(Id=>({
    Id,FirstSeenAt:now,DiscoveredAfterBaseline:true,SiteClosed:false,SiteDetailsCheckedAt:now,
    LaId:'North',Contact:{group:'none',label:'No contact logged'},
  }))};
  const options={priorities:[{location:'North'}],limit:1};
  const result=bdBrief(feed,options);
  const cursor=result.new_business_shortlist.next_cursor;
  assert.ok(cursor);
  for(const patch of [{views:[{...view,name:'Updated'}]}, {morning:undefined},
    {morning:{...morning,task_source:'not_configured'}},
    {morning:{...morning,order:['tasks','discovery','tenders']}}]) {
    const updated={...feed,shortlistProfile:{...feed.shortlistProfile,...patch}};
    assert.throws(()=>bdBrief(updated,{...options,shortlist_cursor:cursor}),/changed/);
    assert.throws(()=>bdBrief(updated,{...options,task_context_digest:result.task_context_digest}),/changed/);
  }
  assert.throws(()=>bdBrief({...feed,workspace:other},options),/Cannot verify/);
});

test('morning plans may stand alone and are bound to one workspace with no inferred provider',()=>{
  const external={task_source:'external',order:['tasks','tenders','discovery']};
  const local={task_source:'not_configured',order:['discovery','tasks','tenders']};
  const read=profiles([{...entry,morning:external},{workspace_id:other,views:[],morning:local}]);
  for(const [workspace,morning] of [[id,external],[other,local]]) {
    const shortlistProfile=read(workspace);
    const brief=bdBrief({workspace,shortlistProfile,projects:[]},{limit:1});
    assert.deepEqual(brief.workspace_morning,morning);
    assert.deepEqual(brief.workspace_shortlists,workspace===id?[view]:[]);
    assert.equal(brief.morning_counts.external_tasks,null);
    assert.equal(brief.morning_counts.tender_board,null);
    assert.throws(()=>bdBrief({workspace:workspace===id?other:id,shortlistProfile,projects:[]},
      {limit:1}),/Cannot verify/);
  }
  assert.equal(profiles([entry])(id).morning,undefined);
  assert.throws(()=>profiles([{workspace_id:id,views:[]}]),/configuration/);
  assert.equal(profiles([{...entry,morning:{...external,task_source:'unknown'}}])(id).morning.task_source,'unknown');
  for(const morning of [null,[],{}, {order:external.order}, {...external,task_source:'private-provider'},
    {...external,owner:'private-user'}, {...external,order:['tasks','tasks','discovery']},
    {...external,order:['tasks','tenders']}, {...external,order:['tasks','tenders','private-section']}]) {
    const reject=err=>/configuration|Cannot verify/.test(err.message) && !/private-/.test(err.message);
    assert.throws(()=>profiles([{...entry,morning}]),reject);
    assert.throws(()=>checkedViews({...entry,morning},id),reject);
  }
});

test('morning company context follows exact IDs and priority order and keeps other bidders private',t=>{
  const now='2026-11-11T09:00:00Z';
  t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
  function row(Id,MainContractorId,LaId){
    return {Id,MainContractorId,MainContractor:'Sample Build',LaId,FirstSeenAt:now,DiscoveredAfterBaseline:true,
      SiteClosed:false,SiteDetailsCheckedAt:now,Contact:{group:'none',label:'No contact logged'},Package:null};
  }
  const projects=[row('42',1,'North'),row('43',2,'West'),row('44',1,'West'),row('45',null,'West'),
    {...row('46',1,'South'),Contact:{group:'contacted',label:'Call logged'},
      Package:{quote_status:'Returned',priced_for:'Private recipient'}}];
  const feed={workspace:id,projects,lastImport:{capturedAt:now}};
  const priorities=[{location:'West'},{location:'North'}];
  const read=()=>bdBrief(feed,{priorities,limit:5});
  const result=read(), firms=result.morning_companies;
  assert.equal(firms.unmatched_sites,1);
  assert.equal(firms.total,2);
  assert.deepEqual(firms.examples.map(f=>[f.main_contractor_id,f.matched_projects,f.active_projects,f.jobs_with_contact,
    f.jobs_with_returned_price]),[['2',1,1,0,0],['1',2,3,1,1]]);
  assert.deepEqual(firms.examples[1].search_all_projects,{expected_workspace_id:id,
    task_context_digest:result.task_context_digest,main_contractor_id:'1'});
  assert.doesNotMatch(JSON.stringify(firms),/Private recipient/);
  projects[4].MainContractor='Disputed firm';
  const conflict=read().morning_companies.examples[1];
  assert.equal(conflict.check_identity,true);
  assert.equal(conflict.contractor,null);
  assert.equal(conflict.jobs_with_contact,undefined);
  assert.throws(()=>bdBrief(feed,{priorities,limit:5,task_context_digest:result.task_context_digest}),/changed/);
  projects[4].Package=undefined;
  assert.equal(bdBrief(feed,{priorities:[{trade:'Steel'}],limit:2}).morning_companies,null);
  const otherFeed={...feed,workspace:other,projects:[row('42',1,'North')]};
  const single=bdBrief(otherFeed,{limit:5}).morning_companies.examples[0];
  assert.equal(single.active_projects,1);
  assert.equal(single.jobs_with_returned_price,0);
  assert.equal(single.search_all_projects.expected_workspace_id,other);
});

const preferences={locations:['North'],project_types:['Education'],contractor_ids:['9007199254740993'],
  packages:[{trade:'Steel',roles:['Senior estimator','Buyer']},{trade:'Cladding',roles:['Buyer']}],
  time_zone:'Europe/Dublin',crm:'not_configured',mail:'unknown'};

test('focus profiles remain optional, bounded and workspace specific',()=>{
  const setting={workspace_id:id,views:[],focus:preferences};
  const configured=profiles([setting,{...entry,workspace_id:other}]);
  assert.deepEqual(configured(id).focus,preferences);
  assert.deepEqual(profiles([{...setting,focus:{...preferences,project_types:['Office','office']}}])(id)
    .focus.project_types,['Office','office']);
  assert.equal(configured(other).focus,undefined);
  assert.throws(()=>checkedViews(configured(id),other),/Cannot verify/);
  for(const patch of [{locations:['North','north']},{project_types:[' ']},{contractor_ids:[42]},
    {contractor_ids:['0042']},{time_zone:'Mars/Base'},{crm:'connected'},{mail:'send'},
    {project_types:['unknown']},{project_types:['123']},{project_types:['a.b']},
    {packages:[{trade:'Steel',roles:['Buyer','buyer']}]},{packages:[{trade:'Steel',roles:[]}]},
    {packages:[{trade:'Steel',roles:['Buyer'],account:'private'}]},
    {locations:[],project_types:[],contractor_ids:[],packages:[]},
    {approved:true},{locations:['https://private.example']}]){
    assert.throws(()=>profiles([{...setting,focus:{...preferences,...patch}}]),
      error=>/configuration/.test(error.message) && !/private/.test(error.message));
  }
});

test('trade-specific research titles never fill gaps in project, buyer or award evidence',()=>{
  const project={LaId:' north ',MainContractorId:'9007199254740993',ProjectType:'Education',
    Package:{trade:'steel'}, SiteContact:{name:'Sample',role:' senior estimator '}};
  assert.deepEqual(focusFor(project,preferences),{fit:'match',missing:[],different:[],
    trade:'Steel',roles:['Senior estimator','Buyer'],site_role_match:true});
  const other={...project,MainContractorId:9007199254740993,ProjectType:'education',Package:null};
  assert.deepEqual(focusFor(other,preferences),{fit:'outside',missing:['main_contractor_id','trade'],
    different:['project_type'],trade:null,roles:[],site_role_match:null});
  assert.equal(focusFor({...project,Package:undefined},preferences).fit,'check');
  assert.equal(focusFor({...project,SiteContact:{role:'Estimator'}},preferences).site_role_match,false);
  assert.deepEqual(targetTrades('BUYER',preferences),['Steel','Cladding']);
  assert.deepEqual(targetTrades('Assistant buyer',preferences),[]);
});

const morning = {order:['discovery','tenders','tasks'],task_source:'not_configured'};
const raw = (...workspaces)=>JSON.stringify({origin,workspaces});
const draft = (current, changes={})=>({
  workspace_id:id,base_version:settingsVersion(origin,id,current),
  morning:structuredClone(morning),focus:structuredClone(preferences),...changes,
});

test('settings versions pin the canonical origin, workspace and ordered validated criteria',()=>{
  const current={...entry,morning,focus:preferences};
  const hash=settingsVersion(origin,id,current);
  assert.match(hash,/^[a-f0-9]{64}$/);
  assert.equal(hash,settingsVersion(origin,id,{
    focus:{...preferences,packages:preferences.packages.map(({trade,roles})=>({roles,trade}))},
    morning:{task_source:morning.task_source,order:morning.order},
    views:[{...view,priorities:[{trade:'Steel',project_type:'Education'}]}],workspace_id:id,
  }));
  assert.notEqual(settingsVersion(origin,id),settingsVersion(origin,other));
  assert.notEqual(settingsVersion(origin,id),settingsVersion('https://other.test',id));
  assert.notEqual(hash,settingsVersion(origin,other,{...current,workspace_id:other}));
  const changed = draft(current,{morning:null});
  for (const patch of [
    {views:[{...view,name:'New name'}]}, {views:[{...view,new_since:'7'}]},
    {views:[{...view,priorities:[{trade:'Steel'}]}]},
    {morning:{...morning,order:['tasks','discovery','tenders']}},
    {focus:{...preferences,packages:[...preferences.packages].reverse()}},
    {focus:{...preferences,contractor_ids:[]}},
  ]) assert.throws(()=>reviewTeamProposal(raw({...current,...patch}),origin,id,changed),/changed/);
  assert.throws(()=>reviewTeamProposal(undefined,origin,id,changed),/changed/);
  assert.throws(()=>reviewTeamProposal(undefined,'https://other.test',id,draft()),/changed/);
  assert.throws(()=>reviewTeamProposal(undefined,origin,other,draft(undefined,{workspace_id:other})),/changed/);
  assert.throws(()=>reviewTeamProposal(raw(current),origin,other,changed),/verify/);
  assert.throws(()=>settingsVersion(origin,other,current),/verify/);
  assert.throws(()=>settingsVersion(origin,'invalid'),/verify/);
  for (const bad of ['https://private.test/', 'https://user:secret@private.test', 'file:///private','bad'])
    assert.throws(()=>settingsVersion(bad,id), e=>/verify/.test(e.message) && !/private|secret/.test(e.message));
});

test('review is detached, preserves named views and ignores unrelated valid workspace changes',()=>{
  const sibling={workspace_id:other,views:[{...view,name:'Private team'}]};
  const first=draft();
  assert.deepEqual(reviewTeamProposal(undefined,origin,id,first),{workspace_id:id,views:[],morning,focus:preferences});
  assert.deepEqual(reviewTeamProposal(raw(sibling),origin,id,first),reviewTeamProposal(undefined,origin,id,first));
  const edits=draft(entry);
  const prospective=reviewTeamProposal(raw(sibling,entry),origin,id,edits);
  assert.deepEqual(prospective,{...entry,morning,focus:preferences});
  assert.deepEqual(reviewTeamProposal(raw(entry,{...sibling,morning}),origin,id,edits),prospective);
  assert.deepEqual(reviewTeamProposal(raw(prospective),origin,id,draft(prospective,{morning:null,focus:null})),entry);
  const last={workspace_id:id,views:[],morning};
  assert.equal(reviewTeamProposal(raw(last,sibling),origin,id,draft(last,{morning:null,focus:null})),null);
  edits.morning.order.reverse();
  prospective.focus.packages[0].roles.pop();
  assert.deepEqual(prospective.morning,morning);
  assert.deepEqual(edits.focus,preferences);
});

test('strict review rejects no-ops, partial edits, sensitive additions and invalid criteria',()=>{
  const current={...entry,morning,focus:preferences};
  const unchanged=draft(current);
  const review=patch=>reviewTeamProposal(raw(current),origin,id,{...unchanged,...patch});
  assert.throws(()=>review({morning:{task_source:morning.task_source,order:morning.order}}),/no change/);
  assert.throws(()=>reviewTeamProposal(undefined,origin,id,draft(undefined,{morning:null,focus:null})),/no change/);
  const reject = err=>/verify/.test(err.message) && !/private|secret|https:/.test(err.message);
  for(const patch of [
    {workspace_id:other},{base_version:'private'}, {views:[]}, {approval:'secret'}, {morning:undefined},
    {morning:{...morning,order:['tasks','tasks','discovery']}}, {focus:undefined},
    {focus:{...preferences,mail:'connected'}}, {focus:{...preferences,locations:['https://private.test']}},
    {focus:{...preferences,packages:[{trade:'Steel',roles:['Buyer','buyer']}]}},
  ]) assert.throws(()=>review(patch),reject);
  const {focus,...incomplete}=unchanged;
  assert.throws(()=>reviewTeamProposal(raw(current),origin,id,incomplete),reject);
  assert.throws(()=>reviewTeamProposal('private invalid JSON',origin,id,unchanged),reject);
  assert.throws(()=>reviewTeamProposal(raw(current,current),origin,id,unchanged),reject);
});

const shortlistDraft=(current,action,view)=>({
  workspace_id:id,base_version:settingsVersion(origin,id,current),shortlist:{action,view},
});

test('shortlist proposals append or replace in place and retain other team settings',()=>{
  const sibling={...entry,workspace_id:other};
  const initial=shortlistDraft(undefined,'add',view);
  assert.deepEqual(reviewTeamProposal(undefined,origin,id,initial),entry);
  assert.deepEqual(reviewTeamProposal(raw(sibling),origin,id,initial),entry);
  const before={...view,name:'Before'}, after={...view,name:'After'};
  const current={...entry,morning,focus:preferences,views:[before,view,after]};
  const added={...view,name:'Local work',priorities:[{location:'West'}]};
  const append=shortlistDraft(current,'add',added);
  assert.deepEqual(reviewTeamProposal(raw(current,sibling),origin,id,append),
    {...current,views:[...current.views,added]});
  const updated={...view,new_since:'last_week',priorities:[{location:'North',points:5},{trade:'Steel',points:2}]};
  const replace=shortlistDraft(current,'replace',updated);
  const files={current:raw({...sibling,morning},current),proposal:JSON.stringify(replace)};
  const result=previewTeamSettings([origin,id,'current','proposal'],name=>files[name]);
  assert.deepEqual(result,{...current,views:[before,updated,after]});
  const detached=reviewTeamProposal(files.current,origin,id,replace);
  updated.priorities[0].points=9;
  assert.equal(detached.views[1].priorities[0].points,5);
  assert.throws(()=>reviewTeamProposal(raw(result),origin,id,append),/changed/);
  assert.throws(()=>reviewTeamProposal(raw(current),origin,other,append),/verify/);
  assert.throws(()=>reviewTeamProposal(undefined,'https://other.test',id,initial),/changed/);
});

test('shortlist review rejects ambiguous, mixed, silently trimmed and ineffective proposals',()=>{
  const replace=shortlistDraft(entry,'replace',view);
  const add=shortlistDraft(entry,'add',{...view,name:'Another'});
  const review=proposal=>reviewTeamProposal(raw(entry),origin,id,proposal);
  assert.throws(()=>review(replace),/no change/);
  const reject=error=>/verify/.test(error.message) && !/private|secret/.test(error.message);
  for (const proposal of [
    {...add,morning:null,focus:null},{...add,focus:preferences},{...add,views:[]},{...add,approval:'secret'},
    {...add,shortlist:{...add.shortlist,previous_name:view.name}},
    {...add,shortlist:null},{...add,shortlist:{view}},{...add,shortlist:{action:'add'}},
    shortlistDraft(entry,'delete',view),shortlistDraft(entry,'add',view),
    shortlistDraft(entry,'add',{...view,name:'SCHOOL work'}),
    ...['New name','school work',view.name+' '].map(name=>shortlistDraft(entry,'replace',{...view,name,new_since:'7'})),
    ...[{name:''},{name:' Another'},{new_since:'today'},{notes:'private'},{priorities:[]},
      {priorities:[{trade:'Steel '}]},{priorities:[{location:' North'}]},
      {priorities:[{location:'North',phone:'private'}]},
      {priorities:[{trade:'Steel',points:1},{trade:'steel',points:2}]},
      {priorities:[{trade:'Steel'},{location:'North',points:3}]},
    ].map(patch=>shortlistDraft(entry,'add',{...add.shortlist.view,...patch})),
  ]) assert.throws(()=>review(proposal),reject);
  const full={...entry,views:Array.from({length:8},(_,i)=>({...view,name:'View '+i}))};
  assert.throws(()=>reviewTeamProposal(raw(full),origin,id,shortlistDraft(full,'add',view)),reject);
  const updated={...full.views[7],new_since:'90'};
  assert.deepEqual(reviewTeamProposal(raw(full),origin,id,shortlistDraft(full,'replace',updated)).views[7],updated);
});

test('offline operator preview takes explicit files and emits only the selected entry or null',()=>{
  const current={workspace_id:id,views:[],morning};
  const sibling={...entry,workspace_id:other};
  const files=new Map([['current.json',raw(current,sibling)],
    ['proposal.json',JSON.stringify(draft(current,{morning:null,focus:null}))],
    ['first.json',JSON.stringify(draft(undefined,{focus:null}))]]);
  const preview=(...args)=>previewTeamSettings([origin,id,...args],name=>files.get(name));
  assert.equal(preview('current.json','proposal.json'),null);
  assert.deepEqual(preview('--empty','first.json'),current);
  assert.throws(()=>preview('current.json'),/Usage/);
  assert.throws(()=>preview('current.json','private-file'),e=>/files/.test(e.message) && !/private/.test(e.message));
});

test('optional points require actual criteria, consistent scoring and unique scored matches',()=>{
  const low={location:'North',trade:'Steel',points:1};
  const high={location:'West',points:1000};
  const profile=priorities=>({...entry,views:[{...view,priorities}]});
  assert.deepEqual(priorityRules.parse([low,high]),[low,high]);
  for(const priorities of [
    [{points:5}], [{points:5,location:undefined}], [low,{location:'East'}], [{trade:'Steel'},high],
    [low,{points:2,trade:'steel',location:' NORTH '}],
    [high,{points:1,location:'west',trade:undefined}],
    ...[0,-1,1.5,1001,null,true,'10',Infinity,NaN].map(points=>[{location:'North',points}]),
  ]){
    assert.equal(priorityRules.safeParse(priorities).success,false);
    assert.throws(()=>checkedViews(profile(priorities),id),/Cannot verify/);
  }
  const ordered=[{location:'North'},{location:'north'}];
  assert.deepEqual(priorityRules.parse(ordered),ordered);
  assert.throws(()=>profiles([profile(ordered)]),/configuration/);
  const exact=profile([{project_type:'Office',points:4},{project_type:'office',points:4}]);
  assert.deepEqual(profiles([exact])(id),exact);
  const rules=Array.from({length:50},(_,i)=>({main_contractor_id:String(i+1),points:i+1}));
  assert.equal(priorityRules.parse(rules).length,50);
  assert.equal(priorityRules.safeParse([...rules,{location:'West',points:1}]).success,false);
  assert.throws(()=>profiles([profile(rules.slice(0,11))]),/configuration/);
  const views=Array.from({length:8},(_,i)=>({...view,name:'View '+i,priorities:rules.slice(0,10)}));
  assert.deepEqual(profiles([{...entry,views}])(id).views,views);
  assert.throws(()=>profiles([{...entry,views:[...views,view]}]),/configuration/);
});

test('the SDK preserves scoped points, ordered behaviour and a weight change invalidates review',async t=>{
  const priorities=[{location:'North',points:1},{location:'West',points:5}];
  const weighted={...entry,views:[{...view,priorities}]};
  const changed={...entry,views:[{...view,priorities:[{location:'North',points:8},priorities[1]]}]};
  const teams=profiles([weighted,{...entry,workspace_id:other}]);
  assert.deepEqual(teams(other).views,[view]);
  assert.throws(()=>reviewTeamProposal(raw(changed),origin,id,draft(weighted)),/changed/);
  assert.deepEqual(reviewTeamProposal(raw(weighted),origin,id,draft(weighted)).views,weighted.views);
  const now=new Date().toISOString();
  const projects=['North','West'].map((LaId,i)=>({
    Id:String(i+1),Name:LaId,LaId,FirstSeenAt:now,DiscoveredAfterBaseline:true,
    SiteClosed:false,SiteDetailsCheckedAt:now,Contact:{group:'none',label:'No contact logged'},
  }));
  const server=createSiteFinderMcpServer({client:{workspace:true,workspaceId:id,
    listProjects:async()=>({workspace:id,projects,shortlistProfile:teams(id)})}});
  const agent=new Client({name:'scoring',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await agent.close();await server.close()});
  await server.connect(right);
  await agent.connect(left);
  const {tools}=await agent.listTools();
  const schema=tools.find(tool=>tool.name==='get_bd_brief').inputSchema.properties.priorities.items;
  const {type,minimum,maximum}=schema.properties.points;
  assert.deepEqual([type,minimum,maximum],['integer',1,1000]);
  async function rank(rules){
    const reply=await agent.callTool({name:'get_bd_brief',arguments:{expected_workspace_id:id,priorities:rules}});
    assert.ok(!reply.isError,reply.content[0].text);
    const brief=JSON.parse(reply.content[0].text);
    assert.deepEqual(brief.workspace_shortlists,weighted.views);
    return brief.new_business_shortlist.examples.map(row=>row.site_id);
  }
  assert.deepEqual(await rank(priorities),['2','1']);
  assert.deepEqual(await rank(priorities.map(({location})=>({location}))),['1','2']);
});

test('channel rules are complete per company and cannot be silently dropped or applied to another team',()=>{
  const channels={phone:'manager_review',personal_email:'unknown',campaign:'disabled'};
  const focus={...preferences,channels};
  const current={...entry,morning,focus};
  const separate={...entry,workspace_id:other,focus:preferences};
  const config=raw(current,separate);
  const get=loadWorkspaceViews(config,origin);
  assert.deepEqual(get(id).focus.channels,channels);
  assert.equal(get(other).focus.channels,undefined);
  const proposed={...focus,channels:{...channels,phone:'disabled'}};
  const update=draft(current,{focus:proposed});
  assert.deepEqual(reviewTeamProposal(config,origin,id,update).focus,proposed);
  assert.throws(()=>reviewTeamProposal(config,origin,other,update));
  assert.throws(()=>reviewTeamProposal(raw({...current,focus:proposed}),origin,id,update));
  for(const value of [null,preferences,{...focus,channels:null},{...focus,channels:{phone:'disabled'}},
    {...focus,channels:{...channels,campaign:'approved'}},{...focus,channels:{...channels,send:true}}])
    assert.throws(()=>reviewTeamProposal(config,origin,id,draft(current,{focus:value})));
  const rename={workspace_id:id,base_version:update.base_version,shortlist:{action:'add',view:{...view,name:'Nearby'}}};
  assert.deepEqual(reviewTeamProposal(config,origin,id,rename).focus,focus);
});
