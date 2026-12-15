import test from 'node:test';
import assert from 'node:assert/strict';
import {fitImpact, prepareTeamProposal, teamIssues} from './teamProposal.js';
import {reviewTeamProposal, settingsVersion} from '../workspace-views.js';
import {londonDay} from './projectInbox.js';

const id='20000000-0000-4000-8000-000000000001', origin='https://first.test';
const projects=[{Id:'42',LaId:'North',Note:'private'},{Id:'43',LaId:'East'},{Id:'44'}];
const focus={locations:['North'],project_types:[],contractor_ids:[],packages:[],crm:'unknown',mail:'not_configured',time_zone:'Europe/London'};
const morning={order:['tasks','discovery','tenders'],task_source:'external'};
function fixture(empty=false) {
  const current=empty?{focus:null,morning:null}:{focus,morning};
  const entry=empty?undefined:{workspace_id:id,views:[],focus,morning};
  const draft={focus:{...focus,locations:['East']},morning:null};
  const version=settingsVersion(origin,id,entry);
  const capture='2026-12-12T00:00:00Z', cutoff='2026-12-10T00:00:00Z';
  const feed={workspace:id,role:'admin',projects,shortlistProfile:entry,settingsVersion:version,
    lastImport:{capturedAt:capture,reviewedThrough:cutoff}};
  const controller=new AbortController();
  const args={current,draft,id,projects,version,capture,cutoff,today:londonDay(Date.now()),signal:controller.signal,
    read:async (team,route,signal)=>{
      assert.equal(team,id); assert.equal(route,'projects'); assert.equal(signal,controller.signal);
      return Response.json(feed);
    }};
  return {entry,args,feed,controller};
}
test('new work comparison keeps missing evidence distinct and supports first-time setup',()=>{
  const {args:{draft}}=fixture();
  const impact=fitImpact(projects,focus,draft.focus);
  assert.deepEqual(impact.before,{match:1,check:1,outside:1});
  assert.deepEqual(impact.changes.map(c=>[c.project.Id,c.from,c.to]),[['42','match','outside'],['43','outside','match']]);
  assert.equal(fitImpact(null,null,focus),null);
  assert.equal(fitImpact([],null,focus).before,null);
  assert.deepEqual(fitImpact(projects,null,focus).after,impact.before);
  assert.equal(fitImpact(projects,focus,null).after,null);
});
test('first setup and edit reach the operator with criteria only, clearing is explicit',async()=>{
  for(const empty of [true,false]) {
    const {args,entry}=fixture(empty);
    const raw=entry?JSON.stringify({origin,workspaces:[entry]}):undefined;
    const proposal=await prepareTeamProposal(args);
    assert.deepEqual(proposal,{workspace_id:id,base_version:args.version,focus:args.draft.focus,morning:null});
    assert.deepEqual(reviewTeamProposal(raw,origin,id,proposal),{workspace_id:id,views:[],focus:args.draft.focus});
    if(!empty) {
      args.draft={focus:null,morning:null};
      assert.equal(reviewTeamProposal(raw,origin,id,await prepareTeamProposal(args)),null);
    }
  }
});
test('invalid criteria, unchanged settings in a different key order and extra fields stop before a read',async()=>{
  const {args}=fixture();
  const reordered={morning:{task_source:morning.task_source,order:morning.order},focus};
  assert.deepEqual(teamIssues(reordered),[]);
  let reads=0;
  for (const draft of [reordered,{...args.draft,notes:'private'},{focus:{...focus,locations:[]},morning},
    {focus:{...focus,locations:['North','north']},morning},{focus,morning:{...morning,mail:'external'}},{morning}])
    await assert.rejects(prepareTeamProposal({...args,draft,read:()=>{reads++}}),/Refresh/);
  assert.equal(reads,0);
});
test('no proposal survives changed access, scope, settings, register, review or day',async()=>{
  for(const changed of [{role:'member'},{role:'viewer'},{workspace:'different'},{settingsVersion:'c'.repeat(64)},
    {settingsVersion:null},{stale:true},{projects:projects.slice(1)},{lastImport:null},
    {lastImport:{capturedAt:fixture().args.capture,reviewedThrough:null}},
    {shortlistProfile:{workspace_id:id,views:[],morning}},{shortlistProfile:{workspace_id:'other',focus,morning}}]) {
    const {args,feed}=fixture();
    Object.assign(feed,changed);
    await assert.rejects(prepareTeamProposal(args),/Refresh/);
  }
  await assert.rejects(prepareTeamProposal({...fixture().args,today:'1900-01-01'}),/Refresh/);
  for(const abort of [true,false]) {
    const {args,controller}=fixture();
    const pending=prepareTeamProposal(args);
    if(abort) controller.abort();
    else args.draft.focus.locations.push('South');
    await assert.rejects(pending,/Refresh/);
  }
});
