import test from 'node:test';
import assert from 'node:assert/strict';
import {loadWorkspaceViews,checkedViews} from './workspace-views.js';
import {bdBrief} from './mcp/bd-brief.js';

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
