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

test('a changed team shortlist invalidates the briefing and the ranked continuation',()=>{
  const now=new Date().toISOString();
  const feed={workspace:id,shortlistProfile:entry,projects:['1','2'].map(Id=>({
    Id,FirstSeenAt:now,DiscoveredAfterBaseline:true,SiteClosed:false,SiteDetailsCheckedAt:now,
    LaId:'North',Contact:{group:'none',label:'No contact logged'},
  }))};
  const options={priorities:[{location:'North'}],limit:1};
  const result=bdBrief(feed,options);
  const cursor=result.new_business_shortlist.next_cursor;
  assert.ok(cursor);
  const updated={...feed,shortlistProfile:{...entry,views:[{...view,name:'Updated'}]}};
  assert.throws(()=>bdBrief(updated,{...options,shortlist_cursor:cursor}),/changed/);
  assert.throws(()=>bdBrief(updated,{...options,task_context_digest:result.task_context_digest}),/changed/);
  assert.throws(()=>bdBrief({...feed,workspace:other},options),/Cannot verify/);
});
