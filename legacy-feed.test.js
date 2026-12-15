import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createSiteFinderMcpServer } from './mcp/sitefinder-mcp.js';
import { compareSchedule, checkedSchedule, scheduleWarning } from './src/legacyFeed.js';
import { loadProjectFeed } from './src/projectSession.js';
import { importWarning } from './src/projectStatus.js';

const now=Date.parse('2026-12-12T12:00Z');
const run={status:'completed',started_at:'2026-12-12T02:00Z',completed_at:'2026-12-12T02:01Z',
  total_projects:1,detail_projects:1,detail_errors:0};
const row={is_active:true,first_seen_at:'2026-12-01T02:00Z',last_seen_at:'2026-12-12T02:00:30Z'};
const projects=[{Id:'site42',Name:'Fictional',LaId:'City of London'}];
const comparison={state:'different',matched:0,markersOnly:1,scheduleOnly:1,outsideTarget:0,
  markersReadAt:now,scheduleReadAt:now-5000};
const feed={projects,total:1,updatedAt:new Date(now).toISOString(),stale:false,
  scheduleComparison:{...comparison,unexpected:'private-name'}};

test('active history compares both directions including excess rows and equal totals with different keys',()=>{
  const warn=(history,items=projects,receipt=run)=>importWarning(receipt,items,history,now);
  assert.equal(warn({site42:row,site43:{...row,is_active:false}}),'');
  assert.match(warn({site42:row,site43:row}),/1 matched, 0 feed only, 1 import only/);
  assert.match(warn({site43:row}),/0 matched, 1 feed only, 1 import only/);
  assert.match(warn({'42':row}),/0 matched, 0 feed only, 0 import only, 1 with different ID formats/);
  assert.match(warn({'42':row,site42:row}),/invalid or repeated/);
  assert.match(warn({'':row,site42:row}),/invalid or repeated/);
  assert.match(warn({site42:row},[{Id:'site042'}]),/invalid or repeated/);
  assert.match(warn({site42:row},[{Id:'a'}]),/invalid or repeated/);
  assert.match(warn({site42:row},[...projects,...projects]),/repeated/);
  const issue=warn({site43:row},projects,{...run,detail_errors:1});
  assert.match(issue,/Site checks failed.*1 import only/);
  assert.doesNotMatch(issue,/site42|site43|Fictional/);
});

test('compare the full marker catalogue to 1445 schedules before filtering, keeping out-of-area rows distinct',()=>{
  const markers=Array.from({length:1445},(_,i)=>({Id:'site'+(i+1),target:i<1444}));
  const schedules=new Map(markers.map(m=>[m.Id,{}]));
  const report=()=>compareSchedule(markers,schedules,m=>m.target,now,now-5000);
  assert.deepEqual(report(),{...comparison,matched:1444,markersOnly:0,scheduleOnly:0,outsideTarget:1});
  markers.pop();
  assert.deepEqual(report(),{...comparison,matched:1444,markersOnly:0});
  markers.push({Id:'site1446',target:true});
  assert.deepEqual(report(),{...comparison,matched:1444});
  assert.match(scheduleWarning(report()),/assuming a site closed/);
});

test('stale, missing, malformed and cross-workspace comparisons never become verified counts',async()=>{
  for(const patch of [{stale:true},{scheduleComparison:null},{updatedAt:null},{projects:[]},
    ...[{matched:1},{scheduleOnly:-1},{markersOnly:'1'},{state:'aligned'},{scheduleReadAt:0}].map(change=>({
      scheduleComparison:{...comparison,...change}}))]){
    const read=checkedSchedule({...feed,...patch});
    assert.equal(read,null);
    assert.match(scheduleWarning(read),/Could not compare/);
  }
  const load=data=>loadProjectFeed(Response.json(data));
  await assert.rejects(load({...feed,workspace:'fictional'}),/Refresh the register/);
  const workspace=await load({...feed,workspace:'fictional',coverage:{projects:1}});
  assert.equal(Object.hasOwn(workspace,'scheduleComparison'),false);
  assert.deepEqual((await load(feed)).scheduleComparison,comparison);
});

test('legacy status and search share a count-only comparison of the whole target area',async t=>{
  const items=structuredClone(feed);
  const server=createSiteFinderMcpServer({client:{health:async()=>({ok:true}),listProjects:async()=>items}});
  const client=new Client({name:'compare',version:'1'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  await server.connect(left);
  await client.connect(right);
  t.after(async()=>{await client.close();await server.close()});
  for(const name of ['sitefinder_status','search_projects']){
    for(const stale of [false,true]){
      items.stale=stale;
      const reply=await client.callTool({name,arguments:name==='search_projects'?{query:'nothing'}:{}});
      assert.ok(!reply.isError,reply.content[0].text);
      const data=JSON.parse(reply.content[0].text);
      if(name==='search_projects')assert.equal(data.total_matches,0);
      assert.deepEqual(data.target_schedule_comparison,stale?null:comparison);
      assert.doesNotMatch(JSON.stringify(data),/private-name|site42|Fictional/);
    }
  }
});
