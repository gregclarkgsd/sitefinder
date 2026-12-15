// Run on the test machine with five staged, auto-confirmed synthetic accounts.
// No production fallback, stored sessions, privileged keys or token output.
import {denyDirectFiles,subscriptions,research,viewerRevocation} from './surfaces.mjs';
import assert from 'node:assert/strict';
import {startApi} from './local-api.mjs';
import {createInterface} from 'node:readline';
import {createClient} from '@supabase/supabase-js';
import {stageURL} from './prepare.mjs';
import {revokeDuringFile} from './file-barrier.mjs';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const names=['Alder Mill','Birch Hall'];
const notes=['Alder review','Birch review'];
const redirectSafe=(url,init)=>fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(15000)});
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:redirectSafe}};
const clients=[];
let server;
let step='configuration';
async function verify({ref,key,accounts,reconnect=false,removedIndex=0,profiles=false,checkRevision}) {
  assert.ok(removedIndex===0 || (removedIndex===1 && reconnect));
  const url=stageURL(ref);
  assert.match(key,/^sb_publishable_[A-Za-z0-9_-]+$/);
  assert.equal(accounts.length,5);
  const settings=await redirectSafe(url+'/auth/v1/settings',{headers:{apikey:key}});
  assert.equal(settings.status,200);
  const auth=await settings.json();
  assert.equal(auth.disable_signup,true);
  assert.equal(auth.mailer_autoconfirm,false);
  step='GraphQL disabled';
  const gql=await redirectSafe(url+'/graphql/v1',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({query:'{ __typename }'})});
  const graph=await gql.json();
  assert.equal(graph.data == null,true);
  assert.match(graph.errors[0].message,/pg_graphql extension is not enabled/i);
  const api=await startApi(ref,key,undefined,reconnect&&!checkRevision,reconnect);
  server=api.server;
  const base=api.base;
  const tokens=[];
  const ids=[];
  const anon=createClient(url,key,options);
  step='anonymous data denial';
  const denied=await anon.from('ccs_projects').select('project_id');
  assert.equal(denied.error?.code,'42501');
  step='five real Auth logins';
  for(const [i,{email,password}] of accounts.entries()) {
    const role=['alpha','beta','viewer','botone','bottwo'][i];
    assert.match(email,new RegExp('^sf-'+role+'-[a-f0-9]+@example[.]test$'));
    const db=createClient(url,key,options);
    const {data,error}=await db.auth.signInWithPassword({email,password});
    if(error) throw new Error('Authentication failed');
    clients.push(db);
    tokens.push(data.session.access_token);
    ids.push(data.user.id);
  }
  assert.equal(new Set(ids).size,5);

  async function request(i,t,path,status,body) {
    const headers={};
    if(t) headers['X-SiteFinder-Workspace']=t;
    if(tokens[i]) headers.Authorization='Bearer '+tokens[i];
    if(body) Object.assign(headers,{'Content-Type':'application/json',Accept:'application/json, text/event-stream'});
    const res=await redirectSafe(base+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
    if(res.status!==status) console.error('CHECK HTTP '+res.status+' expected '+status+' '+path.split('/')[2]);
    assert.equal(res.status,status);
    if(status===200 && !body) assert.match(res.headers.get('cache-control'),/no-store/);
    if(status===403 && path==='/api/workspace/file'){
      assert.match(res.headers.get('cache-control'),/no-store/);
      assert.doesNotMatch(await res.text(),/Synthetic alpha|Synthetic beta/);
    }
    return status<400 ? res.json() : null;
  }

  const search={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_projects',arguments:{limit:5}}};
  await request(-1,null,'/api/projects',401);
  for(const i of [0,1]) {
    const db=clients[i], own=teams[i], other=teams[1-i];
    step='unfiltered project and note reads '+i;
    const projects=await db.from('ccs_projects').select('tenant_id,project_id,project_name');
    const tenants=await db.from('tenants').select('id');
    assert.deepEqual(tenants.data,[{id:own}]);
    assert.deepEqual(projects.data,[{tenant_id:own,project_id:'42',project_name:names[i]}]);
    const visible=await db.from('project_notes').select('tenant_id,note');
    assert.deepEqual(visible.data,[{tenant_id:own,note:notes[i]}]);
    step='forbidden edits and actor substitution '+i;
    const wrong=await db.from('project_notes').update({note:'invalid',updated_by:ids[i]})
      .eq('tenant_id',other).select('tenant_id');
    assert.deepEqual(wrong.data,[]);
    const spoof=await db.from('project_notes').update({updated_by:ids[1-i]}).eq('tenant_id',own);
    assert.equal(spoof.error?.code,'42501');
    step='own write and restore '+i;
    for(const note of ['Synthetic edit',notes[i]]) {
      const result=await db.from('project_notes').update({note,updated_by:ids[i]})
        .eq('tenant_id',own).select('tenant_id,note');
      assert.deepEqual(result.data,[{tenant_id:own,note}]);
    }
    step='project API and MCP isolation '+i;
    assert.deepEqual(await request(i,own,'/api/workspace/access',200),{workspace:own,role:'admin'});
    await request(i,other,'/api/workspace/access',403);
    await request(i,other,'/api/projects',403);
    await request(i,other,'/api/projects/42',403);
    await request(i,other,'/mcp',403,search);
    const feed=await request(i,own,'/api/projects',200);
    assert.deepEqual(feed.projects.map(p=>p.Name),[names[i]]);
    assert.equal((await request(i,own,'/api/projects/42',200)).Name,names[i]);
    const response=await request(i,own,'/mcp',200,search);
    const rows=JSON.parse(response.result.content[0].text);
    assert.deepEqual(rows.projects.map(p=>p.project_name),[names[i]]);
    console.log('PASS contractor '+(i+1)+': RLS, edits, list/detail, MCP');
  }
  step='concurrent company and location filters';
  await Promise.all([0,1].map(async i=>{
    const query=['Alder Finishes','Leeds'][i];
    const yes=await request(i,teams[i],'/api/projects?q='+encodeURIComponent(query),200);
    const no=await request(1-i,teams[1-i],'/api/projects?q='+encodeURIComponent(query),200);
    assert.deepEqual(yes.projects.map(p=>p.Name),[names[i]]);
    assert.deepEqual(no.projects,[]);
  }));
  console.log('PASS concurrent company and location filters');
  step='shared viewer ambiguity and restrictions';
  await request(2,null,'/api/projects',403);
  await request(2,null,'/mcp',403,search);
  const observer=clients[2];
  for(const i of [0,1]) {
    assert.equal((await request(2,teams[i],'/api/projects/42',200)).Name,names[i]);
  }
  const changed=await observer.from('project_notes').update({note:'forbidden',updated_by:ids[2]})
    .eq('project_id','42').select('tenant_id');
  assert.deepEqual(changed.data,[]);
  step='private storage';
  for(const i of [0,1]){
    await denyDirectFiles(clients[i],teams);
    for(const actor of [i,2]){
      const file=await request(actor,teams[i],'/api/workspace/file',200);
      assert.equal(file.text,'Synthetic '+['alpha','beta'][i]);
    }
    await request(1-i,teams[i],'/api/workspace/file',403);
    await request(3+i,teams[i],'/api/workspace/file',403);
  }
  await denyDirectFiles(clients[3],teams);
  await denyDirectFiles(clients[4],teams);
  console.log('PASS private files');
  step='Realtime delivery';
  try {
    await subscriptions(clients,teams);
    console.log('PASS Realtime');
  } catch {
    console.error('FAILED at Realtime delivery');
    process.exitCode=1;
  }
  await research(clients,teams,request,label=>{step=label;});
  console.log('PASS worker and human workflow');
  step='same-session revocation';
  const kept=1-removedIndex, removedTeam=teams[removedIndex], retainedTeam=teams[kept];
  const revoke=()=>revokeDuringFile(process,removedTeam,
    ()=>request(2,removedTeam,'/api/workspace/file',403),
    async()=>{
      const removed=await clients[removedIndex].from('tenant_members').delete()
        .eq('tenant_id',removedTeam).eq('user_id',ids[2]).select('tenant_id');
      assert.deepEqual(removed.data,[{tenant_id:removedTeam}]);
    });
  const exercise=()=>viewerRevocation([clients[removedIndex],clients[kept],observer],
    [removedTeam,retainedTeam],revoke);
  if(reconnect){
    const {duringOutage}=await import('./viewer-outage.mjs');
    await duringOutage({url,base,viewer:accounts[2],removedIndex,exercise,mark:label=>{step=label},
      checkRevision,profiles,key,viewerToken:tokens[2]});
  }else await exercise();
  console.log('PASS membership removed while a verified fixture was in flight');
  console.log('PASS active viewer subscription revocation and reconnection');
  await request(2,removedTeam,'/api/workspace/access',403);
  assert.deepEqual(await request(2,retainedTeam,'/api/workspace/access',200),{workspace:retainedTeam,role:'viewer'});
  assert.deepEqual((await observer.from('project_notes').select('tenant_id,note')).data,
    [{tenant_id:retainedTeam,note:notes[kept]}]);
  await request(2,removedTeam,'/api/projects',403);
  await request(2,removedTeam,'/mcp',403,search);
  assert.equal((await request(2,retainedTeam,'/api/projects/42',200)).Name,names[kept]);
  await request(2,removedTeam,'/api/workspace/file',403);
  assert.equal((await request(2,retainedTeam,'/api/workspace/file',200)).text,'Synthetic '+['alpha','beta'][kept]);
  await denyDirectFiles(observer,teams);
  console.log('PASS viewer restrictions and immediate revocation, second membership intact');
  step='logout';
  for(const i of [3,4]) {
    assert.equal((await clients[i].auth.signOut({scope:'local'})).error,null);
    const stale=createClient(url,key,{...options,accessToken:async()=>tokens[i]});
    const bindings=await stale.from('research_workers').select('tenant_id');
    assert.ok(bindings.data?.length===0 || bindings.status===401);
  }
  for(const i of [0,1]){
    assert.equal((await clients[i].auth.signOut({scope:'local'})).error,null);
    const stale=createClient(url,key,{...options,accessToken:async()=>tokens[i]});
    const rows=await stale.from('ccs_projects').select('tenant_id');
    assert.ok(rows.data?.length===0 || rows.status===401);
    const access=await redirectSafe(base+'/api/workspace/access',{headers:{Authorization:'Bearer '+tokens[i],'X-SiteFinder-Workspace':teams[i]}});
    assert.ok([401,403].includes(access.status));
    const response=await redirectSafe(base+'/api/projects',{headers:{Authorization:'Bearer '+tokens[i],'X-SiteFinder-Workspace':teams[i]}});
    assert.ok([401,403].includes(response.status));
    const gate=await redirectSafe(base+'/api/workspace/file',{headers:{Authorization:'Bearer '+tokens[i],'X-SiteFinder-Workspace':teams[i]}});
    assert.ok([401,403].includes(gate.status));
    const bucket=stale.storage.from('sitefinder-phase-zero');
    const entries=await bucket.list(teams[i]);
    const same=await bucket.download(teams[i]+'/fixture.txt');
    const fresh=await bucket.download(teams[i]+'/fixture.txt',{cacheNonce:crypto.randomUUID()},{cache:'no-store'});
    console.log('CHECK logout',i,'list',entries.data?.length,'same path',!!same.data,'fresh path',!!fresh.data);
    if(same.data || fresh.data || entries.data?.length || !same.error || !fresh.error){
      process.exitCode=1;
      console.error('FAILED storage after logout');
    }
  }
  if(!process.exitCode) console.log('PASS sign-out across REST, API and private files');
}

try {
  const lines=createInterface({input:process.stdin});
  for await(const line of lines) {
    await verify(JSON.parse(line));
    break;
  }
  assert.equal(step,'logout');
} catch (error) {
  const location=error.stack?.split('\n').filter(line=>line.includes('/hosted/')).map(line=>line.match(/[a-z-]+\.mjs:\d+:\d+/)?.[0]).slice(0,4);
  if(location) console.error('CHECK '+location);
  console.error('FAILED at '+step);
  process.exitCode=1;
} finally {
  server?.close();
  if(process.connected) process.disconnect();
  for(const client of clients) {
    const {error}=await client.auth.signOut({scope:'local'});
    if(error) { console.error('Sign-out needs review'); process.exitCode=1; }
  }
}
