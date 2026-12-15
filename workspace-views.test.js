import test from 'node:test';
import assert from 'node:assert/strict';
import {loadWorkspaceViews,checkedViews} from './workspace-views.js';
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
