import test from 'node:test';
import assert from 'node:assert/strict';
import {demoRegister} from './src/demoRegister.js';
import {taskProjectContext} from './mcp/bd-brief.js';
import {reviewPursuit} from './mcp/pursuit-review.js';
import {compareMinimum,pursuitReview,pursuitSignal} from './src/pursuitReview.js';

const amount=(amount,currency='GBP',basis='net')=>({amount,currency,basis});
function fixture(crm=true) {
  const feed=demoRegister(crm?'alder':'birch','viewer');
  const workspace_id=feed.workspace=feed.shortlistProfile.workspace_id='20000000-0000-4000-8000-00000000000'+(crm?1:2);
  const account={workspace_id,role:'viewer',operator_id:'private-op',register_id:'private-list',
    crm_workspace_id:crm?'private-crm':null,offline_demo:false,staging_revision:'a'.repeat(40)};
  const selected={...account,source:'ccs',source_id:'42',bidder_id:'private-firm',package_id:'private-trade',invitation_id:null};
  const focus=feed.shortlistProfile.focus;
  const input={...selected,state:'checked',authorised:true,complete:true,stage:'listing',
    checked_at:new Date(Date.now()-10000).toISOString(),valid_until:new Date(Date.now()+60000).toISOString(),
    focus:structuredClone(focus),scope:'confirmed',owner:'clear',capacity:'available',
    estimate:crm?amount('9007199254740999.9901'):null,minimum:crm?amount('9007199254740999.9900'):null,
    projects:[{...account,record_id:'private-project',source:'ccs',source_id:'42'}],records:[]};
  const row={...account,record_id:'private-work',kind:'task',related_project:'private-project',legacy_project:null,
    bidder_id:selected.bidder_id,package_id:selected.package_id,invitation_id:null};
  const calls=[];
  const run=async alter=>{
    const client={async callTool(req){
      const body=req.name==='get_workspace_context'?{role:'viewer',workspace_focus:structuredClone(focus)}:
        taskProjectContext(feed,req.arguments.site_ids);
      const data={workspace_id,staging_revision:account.staging_revision,...body};
      calls.push(req);
      alter?.(data,calls.length,req);
      return {content:[{type:'text',text:JSON.stringify(data)}]};
    }};
    const advice=await reviewPursuit(client,selected,input);
    assert.doesNotMatch(JSON.stringify([advice,calls]),/private-|900719925|GBP|Greenbank|Northern|Alder|Birch/);
    for(const key of ['creation','contact','field_change','promotion'])
      assert.equal(advice[key+'_authorised'],false);
    return advice;
  };
  const invite=()=>{input.stage='invitation';input.invitation_id=selected.invitation_id=row.invitation_id='private-round'};
  return {feed,focus,input,row,selected,run,invite,calls};
}

test('exact package comparison preserves unknowns, explicit zero and four decimal places',()=>{
  const limit=amount('9007199254740999.9900');
  assert.equal(compareMinimum(amount('9007199254740999.9899'),limit),'below');
  assert.equal(compareMinimum(amount('9007199254740999.99'),limit),'meets');
  assert.equal(compareMinimum(amount('0.00'),limit),'below');
  for(const bad of [undefined,null,'',' 2','01',1,'1e6','-5','20,000','100.00001','NaN'])
    assert.equal(compareMinimum(amount(bad),limit),'unknown');
  assert.equal(compareMinimum(amount('42','USD'),limit),'unknown');
  assert.equal(compareMinimum(null,null),'unknown');
});

test('same site ID yields contractor-specific public checks, advice and private reviewer',async()=>{
  for(const crm of [true,false]){
    const {run,feed,focus,calls}=fixture(crm);
    const advice=await run();
    const flags=pursuitSignal(feed.projects[0],focus);
    assert.equal(advice.state,crm?'review':'watch');
    assert.equal(advice.reviewer,crm?'commercial':'account_owner');
    assert.deepEqual(advice,{...pursuitReview(focus,flags,{stage:'listing',scope:'confirmed',capacity:'available',
      owner:'clear',record:crm?'project':'none',value:crm?'meets':'unknown'}),reviewer:focus.qualification.reviewer});
    assert.deepEqual(calls.map(c=>c.name),['get_workspace_context','get_task_project_context','get_workspace_context']);
    assert.deepEqual(Object.keys(calls[1].arguments).sort(),['expected_revision','expected_workspace_id','site_ids']);
  }
});

test('missing figures, incompatible basis, history, existing quotes, assignment and contact holds prevent progression',async()=>{
  for(const patch of [{estimate:null},{minimum:null},{estimate:amount('22','GBP','gross')},
    {estimate:amount('23','EUR')},{scope:'unknown'},{capacity:'unknown'},{owner:'hold'},
    {stage:'reply'},{complete:false}]){
    const {run,input}=fixture();
    Object.assign(input,patch);
    assert.equal((await run()).state,'hold');
  }
  for(const patch of [{SiteClosed:true},{SiteDetailsCheckedAt:null},{Package:undefined},
    {Package:{trade:'Decorating',quote_status:'Returned'}},...[
      {group:'review',label:'Do not contact'},{queued:true},{assignment:{status:'other'}},
      {group:'contacted',label:'Reply received'},{group:'contacted',last:{label:'Reply received'}},
    ].map(c=>({Contact:{group:'none',label:'No contact logged',...c}}))]){
    const {run,feed}=fixture();
    Object.assign(feed.projects[0],patch);
    assert.equal((await run()).state,'hold');
  }
  const {run,input}=fixture();
  input.estimate=amount('0');
  assert.equal((await run()).state,'watch');
  input.capacity='full';
  assert.match((await run()).heading,/decline/);
});

test('project identity precedes work identity, conflicting links, duplicates and missing rights stay unresolved',async()=>{
  const {run,input,row}=fixture();
  input.records=[row];
  assert.match((await run()).heading,/existing task/);
  row.kind='lead';
  assert.match((await run()).heading,/existing lead/);
  for(const patch of [{bidder_id:'other'},{package_id:'other'}]){
    input.records=[{...row,...patch}];
    assert.equal((await run()).state,'review');
  }
  for (const records of [[row,row],[row,{...row,kind:'task'}],[row,{...row,record_id:'other'}],[{...row,legacy_project:'different'}],
    [{...row,related_project:null,legacy_project:row.related_project}],[{...row,related_project:'unknown'}]]){
    input.records=records;
    assert.equal((await run()).state,'hold');
  }
  input.records=[row];
  const original=input.projects[0];
  input.projects.push({...original,record_id:'other'});
  assert.equal((await run()).state,'hold');
  input.projects[1].source='other';
  assert.equal((await run()).state,'reuse');
  input.projects=[input.projects[1]];
  input.records=[];
  assert.doesNotMatch(JSON.stringify(await run()),/matched project/);
});

test('new invitation, old round, original tender and addendum remain distinct with or without CRM',async()=>{
  for(const crm of [true,false]){
    const {run,invite,input,row}=fixture(crm);
    invite();
    assert.equal((await run()).state,'intake');
    input.records=[{...row,invitation_id:null}];
    assert.equal((await run()).state,'hold');
    row.kind=crm?'deal':'tender';
    input.records=[{...row,invitation_id:'earlier'}];
    assert.equal((await run()).state,'intake');
    input.stage='revision';
    assert.equal((await run()).state,'hold');
    input.records.push(row);
    assert.equal((await run()).state,'hold');
    input.records[0].record_id='earlier-work';
    assert.equal((await run()).state,'reuse');
    row.invitation_id=null;
    assert.equal((await run()).state,'hold');
  }
});

test('wrong operator, account, role, source, fields, dates or bound row never reach the workspace',async()=>{
  for(const key of Object.keys(fixture().selected)){
    const {input,run,calls}=fixture();
    input[key]='other';
    await assert.rejects(run(),/Cannot verify/);
    assert.equal(calls.length,0);
  }
  for(const patch of [{authorised:false},{checked_at:'2099-12-01T12:00:00Z'},{state:'denied'},
    {valid_until:'2000-01-01T12:00:00Z'},{project_value:amount('12')},{stage:'invitation'}]){
    const {input,run,calls}=fixture();
    Object.assign(input,patch);
    await assert.rejects(run(),/Cannot verify/);
    assert.equal(calls.length,0);
  }
  for(const source of ['projects','records']){
    const {input,row,run,calls}=fixture();
    input.records=[row];
    input[source][0].operator_id='elsewhere';
    await assert.rejects(run(),/Cannot verify/);
    assert.equal(calls.length,0);
  }
});

test('settings order is immaterial. Changes to reviewer, workspace, role, evidence or snapshot invalidate a read',async()=>{
  const {run,feed}=fixture();
  const digest=taskProjectContext(feed,['42']).task_context_digest;
  const reverse=r=>Object.fromEntries(Object.entries(r).reverse());
  const focus=feed.shortlistProfile.focus;
  focus.qualification=reverse(focus.qualification);
  assert.equal(taskProjectContext(feed,['42'],digest).task_context_digest,digest);
  await run((data,n)=>{if(n===3)data.workspace_focus.qualification=reverse(data.workspace_focus.qualification)});
  focus.qualification.reviewer='manager';
  assert.throws(()=>taskProjectContext(feed,['42'],digest),/Task context changed/);
  await assert.rejects(run(),/Cannot verify/);
  for(const change of [d=>d.role='admin',d=>d.workspace_focus.qualification.reviewer='manager',
    d=>d.workspace_id='other',d=>d.offline_demo=true,d=>d.staging_revision='b'.repeat(40),
    (_,f)=>f.input.capacity='full',(_,f)=>f.selected.operator_id='other',
    (_,f)=>f.input.focus.qualification.reviewer='manager']){
    const f=fixture();
    await assert.rejects(f.run((d,n)=>{if(n===3)change(d,f)}),/Cannot verify/);
  }
});

test('the real offline MCP server accepts only its own workspace and provides a read-only fit check',async t=>{
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
  const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
  const {demoWorkspace}=await import('./mcp/demo-workspace.js');
  for(const crm of [true,false]){
    const {server,target}=demoWorkspace(crm?'alder':'birch','viewer');
    const client=new Client({name:'private-fit',version:'1'});
    const [left,right]=InMemoryTransport.createLinkedPair();
    t.after(async()=>{await client.close();await server.close()});
    await Promise.all([server.connect(left),client.connect(right)]);
    const {selected,input}=fixture(crm);
    for(const item of [selected,input,...input.projects]){
      Object.assign(item,target);
      delete item.staging_revision;
    }
    const result=await reviewPursuit(client,selected,input);
    assert.equal(result.state,crm?'review':'watch');
    assert.doesNotMatch(JSON.stringify(result),/private-|900719925|GBP/);
    await assert.rejects(reviewPursuit(client,{...selected,offline_demo:false},
      {...input,offline_demo:false,projects:input.projects.map(p=>({...p,offline_demo:false}))}),/Cannot verify/);
  }
});
