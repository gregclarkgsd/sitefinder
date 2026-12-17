import test from 'node:test';
import assert from 'node:assert/strict';
import {fitImpact, prepareTeamProposal, prepareShortlistProposal, shortlistIssue, teamIssues} from './teamProposal.js';
import {reviewTeamProposal, settingsVersion} from '../workspace-views.js';
import {londonDay} from './projectInbox.js';

const id='20000000-0000-4000-8000-000000000001', origin='https://first.test';
const projects=[{Id:'42',LaId:'North',Note:'private'},{Id:'43',LaId:'East'},{Id:'44'}];
const focus={locations:['North'],project_types:[],contractor_ids:[],packages:[],crm:'unknown',mail:'not_configured',time_zone:'Europe/London'};
const morning={order:['tasks','discovery','tenders'],task_source:'external'};
function shortlistFixture() {
  const {args,feed,entry,controller}=fixture();
  const prior={name:'North teams',new_since:'review',priorities:[{location:'North'}]};
  entry.views=[prior];
  feed.settingsVersion=args.version=settingsVersion(origin,id,entry);
  args.current=structuredClone(entry.views);
  args.draft={action:'replace',view:{name:prior.name,new_since:'30',
    priorities:[{location:'East',points:5},{client_id:'17',points:2}]}};
  return {args,feed,entry,controller};
}

test('a shortlist review shares only the selected criteria, retaining other team policies on operator review',async()=>{
  const {args,entry}=shortlistFixture();
  const raw=JSON.stringify({origin,workspaces:[entry]});
  for (const action of ['replace','add']) {
    args.draft.action=action;
    if (action==='add') args.draft.view.name='Client projects';
    const proposal=await prepareShortlistProposal(args);
    assert.deepEqual(proposal,{workspace_id:id,base_version:args.version,shortlist:args.draft});
    assert.deepEqual(reviewTeamProposal(raw,origin,id,proposal),
      {...entry,views:[...(action==='add'?entry.views:[]),args.draft.view]});
    assert.doesNotMatch(JSON.stringify(proposal),/private|Note|capturedAt|reviewedThrough|morning|focus/);
  }
  const empty=fixture(true);
  const first=await prepareShortlistProposal({...empty.args,current:[],draft:args.draft});
  assert.deepEqual(reviewTeamProposal(undefined,origin,id,first),{workspace_id:id,views:[args.draft.view]});
});

test('shortlist review rejects duplicate, unchanged, oversized and unrelated inputs before reading',async()=>{
  const {args}=shortlistFixture();
  const {view}=args.draft;
  const change=values=>({action:'replace',view:{...view,...values}});
  let reads=0;
  for (const draft of [null, {action:'add',view},{action:'delete',view},{action:'replace',view:args.current[0]},
    {...args.draft,focus},change({name:'North teams '}),change({name:'north teams'}),change({new_since:'365'}),
    change({owner:'private'}),...[[{location:'East'},{location:'east'}],[{location:'West',note:'private'}],
      [{client_id:'0'}],[{main_contract_stage:'unknown'}],[{project_type:'unknown'}],[{points:1}],
      [{trade:'Finishes',points:1},{location:'East'}],[],Array.from({length:11},(_,i)=>({client_id:String(i+1)}))]
      .map(priorities=>change({priorities}))]) {
    assert.ok(shortlistIssue(args.current,draft));
    await assert.rejects(prepareShortlistProposal({...args,draft,read:()=>{reads++}}),/Refresh/);
  }
  assert.equal(reads,0);
});

test('a shortlist proposal stops on lost access, drift, navigation and pending changes',async()=>{
  for (const drift of [{role:'viewer'},{workspace:'other'},{stale:true},{settingsVersion:'a'.repeat(64)},
    {projects:[]},{shortlistProfile:{workspace_id:id,views:[]}},{lastImport:null}]) {
    const {args,feed}=shortlistFixture();
    Object.assign(feed,drift);
    await assert.rejects(prepareShortlistProposal(args),/Refresh/);
  }
  for (const abort of [true,false]) {
    const {args,controller}=shortlistFixture();
    const pending=prepareShortlistProposal(args);
    if (abort) controller.abort();
    else args.draft.view.priorities[0].points++;
    await assert.rejects(pending,/Refresh/);
  }
});
function fixture(empty=false) {
  const current=empty?{focus:null,morning:null}:{focus,morning};
  const entry=empty?undefined:{workspace_id:id,views:[],focus,morning};
  const draft={focus:{...focus,locations:['East']},morning:null};
  const version=settingsVersion(origin,id,entry);
  const capture='2026-12-12T00:00:00Z', cutoff='2026-12-10T00:00:00Z';
  const feed={workspace:id,role:'admin',projects,shortlistProfile:entry,settingsVersion:version,
    total:projects.length,coverage:{projects:projects.length},
    lastImport:{capturedAt:capture,importedAt:capture,reviewedThrough:cutoff,baseline:false,accepted:1,added:1,changed:0}};
  const controller=new AbortController();
  const args={current,draft,id,projects,version,capture,cutoff,today:londonDay(Date.now()),signal:controller.signal,
    read:async (team,route,signal)=>{
      assert.equal(team,id); assert.equal(route,'projects'); assert.equal(signal,controller.signal);
      return Response.json(feed);
    }};
  return {entry,args,feed,controller};
}
test('company searches are workspace settings independent of project fit and carry no CRM records',async()=>{
  const {entry,args}=fixture();
  const research_companies=['O’Neil & Co. Ltd','37 Build','Élan (UK)'];
  args.draft={morning,focus:{...focus,research_companies}};
  const raw=JSON.stringify({origin,workspaces:[entry]});
  const proposal=await prepareTeamProposal(args);
  const next=reviewTeamProposal(raw,origin,id,proposal);
  assert.deepEqual(next.focus.research_companies,research_companies);
  assert.deepEqual(fitImpact(projects,focus,next.focus).changes,[]);
  assert.notEqual(settingsVersion(origin,id,next),args.version);
  assert.throws(()=>reviewTeamProposal(JSON.stringify({origin,workspaces:[next]}),origin,id,proposal),/changed/);
  assert.equal(entry.focus.research_companies,undefined);
  for (const invalid of [[],null,'Firm',['Firm','FIRM'],[' Firm'],['No  gap'],['Unknown'],['12345'],
    ['Company\nOther'],['test@example.test'],['https://example.test'],[{name:'Firm',email:'test@example.test'}],
    ['x'.repeat(121)],Array.from({length:26},(_,i)=>'F'+i)]) {
    const bad={...focus,research_companies:invalid};
    assert.ok(teamIssues({morning,focus:bad}).length);
    assert.throws(()=>reviewTeamProposal(raw,origin,id,{...proposal,focus:bad}),/Cannot verify/);
  }
});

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
    {lastImport:{capturedAt:fixture().args.capture,importedAt:fixture().args.capture,reviewedThrough:null}},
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

test('optional team review rules survive operator handoff, reject private data and invalidate stale proposals',async()=>{
  const {entry,args}=fixture();
  const rule={before_invitation:'existing_lead',value_rule:'private_minimum',reviewer:'commercial'};
  args.draft.focus={...focus,crm:'external',qualification:rule};
  const proposal=await prepareTeamProposal(args);
  const raw=()=>JSON.stringify({origin,workspaces:[entry]});
  assert.deepEqual(reviewTeamProposal(raw(),origin,id,proposal).focus.qualification,rule);
  for(const qualification of [{},null,undefined,{...rule,amount:'10000'},{...rule,reviewer:'Alice'},
    {...rule,value_rule:'0'},{...rule,before_invitation:'deal'}]){
    const draft={...args.draft,focus:{...args.draft.focus,qualification}};
    assert.ok(teamIssues(draft).length);
    await assert.rejects(prepareTeamProposal({...args,draft}),/Refresh/);
    assert.throws(()=>reviewTeamProposal(raw(),origin,id,{...proposal,focus:draft.focus}));
  }
  for(const crm of ['unknown','not_configured'])
    assert.ok(teamIssues({...args.draft,focus:{...args.draft.focus,crm}}).length);
  entry.focus={...args.draft.focus,qualification:{...rule,reviewer:'manager'}};
  assert.throws(()=>reviewTeamProposal(raw(),origin,id,proposal));
});
