import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, statSync, readdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {loadWorkspaceViews,settingsVersion} from './workspace-views.js';
import {planSettings} from './scripts/prepare-team-settings.mjs';

const origin='https://first.test';
const team='20000000-0000-4000-8000-000000000001';
const other='20000000-0000-4000-8000-000000000002';
const morning={order:['discovery','tasks','tenders'],task_source:'not_configured'};
const view={name:'North',new_since:'7',priorities:[{location:'North'}]};
const before={workspace_id:team,views:[view]};
const neighbour={workspace_id:other,views:[{...view,name:'Other team'}],
  morning:{order:['tenders','discovery','tasks'],task_source:'external'},
  focus:{locations:['Leeds'],project_types:[],contractor_ids:[],time_zone:'Europe/London',
    crm:'external',mail:'external',packages:[{trade:'Roofing',roles:['Buyer']}]}};
const config=(...workspaces)=>JSON.stringify({origin,workspaces},null,2)+'\n';
const proposal=(entry,change={morning,focus:null})=>JSON.stringify({
  workspace_id:team,base_version:settingsVersion(origin,team,entry),...change,
});

test('full settings candidate replaces only the selected workspace at its original position',()=>{
  for(const original of [[before,neighbour],[neighbour,before]]){
    const raw=config(...original);
    const result=planSettings(origin,team,raw,proposal(before));
    assert.equal(result.before,raw);
    assert.deepEqual(JSON.parse(result.after).workspaces,original.map(t=>t===before?{...t,morning}:t));
    assert.deepEqual(loadWorkspaceViews(result.after,origin)(team),{...before,morning});
    assert.deepEqual(loadWorkspaceViews(result.after,origin)(other),neighbour);
    assert.throws(()=>planSettings(origin,team,result.after,proposal(before)));
  }
  const next={...view,new_since:'30'};
  const change={shortlist:{action:'replace',view:next}};
  const current={...before,morning};
  const plan=planSettings(origin,team,config(current,neighbour),proposal(current,change));
  assert.deepEqual(JSON.parse(plan.after).workspaces,[{...current,views:[next]},neighbour]);
});

test('first setup and removing the last team setting distinguish absent configuration from an empty list',()=>{
  const first={workspace_id:team,views:[],morning};
  const added=planSettings(origin,team,undefined,proposal(undefined));
  assert.equal(added.before,undefined);
  assert.deepEqual(JSON.parse(added.after).workspaces,[first]);
  const clear=proposal(first,{morning:null,focus:null});
  assert.equal(planSettings(origin,team,added.after,clear).after,undefined);
  assert.deepEqual(JSON.parse(planSettings(origin,team,config(first,neighbour),clear).after).workspaces,[neighbour]);
  assert.deepEqual(JSON.parse(planSettings(origin,team,config(neighbour),proposal(undefined)).after).workspaces,[neighbour,first]);
});

test('ambiguous JSON, stale decisions, wrong origin or tenant never produce a candidate',()=>{
  const raw=config(before,neighbour),change=proposal(before);
  for(const args of [
    [origin,other,raw,change],['https://other.test',team,raw,change],
    [origin,team,raw.replace('"workspaces":','"workspaces":[],"workspaces":'),change],
    [origin,team,raw,change.replace('"focus":','"fo\\u0063us":{},"focus":')],
    [origin,team,raw,change.replace('"order":','"order":[],"order":')],
    [origin,team,raw,proposal(undefined)], [origin,team,config(before,before),change],
    [origin,team,'null',change],[origin,team,raw,'private-name'],
  ])assert.throws(()=>planSettings(...args),err=>!err.message.includes('private-name'));
});

test('private operator files pin the whole configuration in both directions and never overwrite',t=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-profile-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const active=join(dir,'active.json'),draft=join(dir,'draft.json'),out=join(dir,'private');
  const raw=config(before,neighbour);
  writeFileSync(active,raw);
  writeFileSync(draft,proposal(before));
  function run(mode,input,ok,...receipt){
    const result=spawnSync(process.execPath,['scripts/prepare-team-settings.mjs',mode,origin,team,input,draft,out,...receipt],
      {encoding:'utf8',env:{}});
    assert.equal(result.status,ok?0:1,result.stderr);
    assert.doesNotMatch(result.stdout+result.stderr,/Other team|first\.test|North|private-name/);
    if(!ok)assert.equal(result.stdout,'');
    return result.stdout.trim();
  }
  const pin=run('prepare',active,true);
  assert.match(pin,/^[a-f0-9]{64}$/);
  assert.equal(statSync(out).mode&0o777,0o700);
  for(const file of readdirSync(out))assert.equal(statSync(join(out,file)).mode&0o777,0o600);
  const after=join(out,'after.json');
  assert.equal(readFileSync(join(out,'before.json'),'utf8'),raw);
  assert.equal(readFileSync(active,'utf8'),raw);
  run('prepare',active,false);
  run('verify-forward',active,true,pin);
  run('verify-rollback',after,true,pin);
  run('verify-rollback',active,false,pin);
  run('verify-forward',active,false,'0'.repeat(64));
  writeFileSync(active,raw.replace('Other team','Another team'));
  run('verify-forward',active,false,pin);
  writeFileSync(active,raw);
  writeFileSync(after,readFileSync(after,'utf8').replace('Other team','private-name'));
  run('verify-forward',active,false,pin);
  run('verify-rollback',after,false,pin);
});

test('admin proposal, fresh viewer and agent see the selected team change and independent rollback',()=>{
  function read(raw){
    const result=spawnSync(process.execPath,['scripts/security/hosted/local-team-settings.mjs'],
      {input:raw,env:{},encoding:'utf8',timeout:20000});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  }
  const raw=config(before,neighbour);
  const first=read(raw);
  const plan=planSettings(origin,team,raw,JSON.stringify(first[0].proposal));
  const next=read(plan.after);
  assert.deepEqual(next[0].profile,{...before,morning,focus:{
    locations:['Southwark'],project_types:[],contractor_ids:[],time_zone:'Europe/London',
    crm:'not_configured',mail:'not_configured',packages:[{trade:'Painting',roles:['Estimator']}]}});
  assert.notEqual(first[0].version,next[0].version);
  assert.notEqual(first[0].digest,next[0].digest);
  assert.deepEqual(first[1],next[1]);
  assert.deepEqual(next[1].profile,neighbour);
  assert.deepEqual(read(plan.before),first);
});

test('private packages distinguish an unset variable before setup or after final removal',t=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-profile-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const active=join(dir,'active.json'),draft=join(dir,'draft.json');
  const single={workspace_id:team,views:[],morning};
  writeFileSync(active,config(single));
  for(const setup of [true,false]){
    const out=join(dir,setup?'new':'clear');
    const input=setup?'--empty':active;
    writeFileSync(draft,setup?proposal(undefined):proposal(single,{morning:null,focus:null}));
    function run(mode,file,...pin){
      const result=spawnSync(process.execPath,['scripts/prepare-team-settings.mjs',mode,origin,team,file,draft,out,...pin],
        {encoding:'utf8',env:{}});
      assert.equal(result.status,0,result.stderr);
      return result.stdout.trim();
    }
    const pin=run('prepare',input);
    assert.equal(readFileSync(join(out,setup?'before.unset':'after.unset'),'utf8'),'');
    run('verify-forward',input,pin);
    run('verify-rollback',setup?join(out,'after.json'):'--empty',pin);
  }
});
