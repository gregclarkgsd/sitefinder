import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {research,agentAccess} from './surfaces.mjs';
import {fileCheck} from './verify-private-file.mjs';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const names=['Alder Mill','Birch Hall'];
const search={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_projects',arguments:{limit:5}}};

export async function verifyExpiry({base,accounts,client,mark}){
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const authClients=accounts.map(()=>client());
  const login=async(db,i)=>{
    const {data,error}=await db.auth.signInWithPassword(accounts[i]);
    assert.ok(!error&&data.session);
    assert.equal(data.session.expires_in,30);
    return data.session;
  };
  const tokens=await Promise.all(authClients.map(login));
  // Supabase may silently renew short sessions on getSession. Pin each test bearer.
  const clients=tokens.map((_,i)=>client(async()=>tokens[i].access_token));
  const original=tokens.slice();
  const request=async(i,team,path,status,body,sessions=tokens)=>{
    const headers={Authorization:'Bearer '+sessions[i].access_token,'X-SiteFinder-Workspace':team};
    if(body)Object.assign(headers,{'Content-Type':'application/json',Accept:'application/json, text/event-stream'});
    const res=await fetch(base+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body),
      redirect:'error',signal:AbortSignal.timeout(8000)});
    const data=await res.json();
    if(!(Array.isArray(status)?status:[status]).includes(res.status)){
      console.error('Unexpected response',i,path.split('/')[1],res.status,'expected',status);
      throw Error();
    }
    if(res.status>=400) {
      assert.ok(!names.some(name=>JSON.stringify(data).includes(name)));
      return null;
    }
    return data;
  };
  const direct=async (active,readers=clients)=>{
    for(const [i,db] of readers.entries()){
      const worker=i>=3;
      const result=await db.from(worker?'research_workers':'ccs_projects').select('tenant_id');
      if(active){
        assert.equal(result.status,200);
        const allowed=i===2?teams:[teams[worker?i-3:i]];
        assert.deepEqual(result.data.map(row=>row.tenant_id).sort(),allowed);
      }else{
        if(result.status===401)assert.equal(result.data,null);
        else {
          if(result.data?.length)console.error('Unexpected response',i,'direct rows',result.data.length);
          assert.equal(result.status,200);
          assert.deepEqual(result.data,[]);
        }
      }
    }
  };
  const check=async expected=>{
    await direct(expected===200);
    for(const i of [0,1]){
      const team=teams[i];
      for (const actor of [i,2,1-i,3+i]) {
        await fileCheck(tokens[actor].access_token,team,
          expected===200 && (actor===i || actor===2) ? 200 : 403);
      }
      const access=await request(i,team,'/api/workspace/access',expected);
      const list=await request(i,team,'/api/projects',expected);
      const detail=await request(i,team,'/api/projects/42',expected);
      const mcp=await request(i,team,'/mcp',expected,search);
      await agentAccess(request,i,team,expected);
      await agentAccess(request,2,team,expected);
      await agentAccess(request,3+i,team,expected===200 ? 403 : expected);
      if(expected===200) {
        assert.equal(access.workspace,team);
        assert.deepEqual(list.projects.map(p=>p.Name),[names[i]]);
        assert.equal(detail.Name,names[i]);
        assert.deepEqual(JSON.parse(mcp.result.content[0].text).projects.map(p=>p.project_name),[names[i]]);
        await request(i,teams[1-i],'/api/projects',403);
        await request(i+3,teams[1-i],'/api/research/worker/claim',403,{workerId:'fixture',availableSources:['website']});
        await request(2,team,'/api/projects/42',200);
      } else {
        await request(i+3,team,'/api/research/worker/claim',expected,{workerId:'fixture',availableSources:['website']});
        await request(2,team,'/api/projects/42',expected);
      }
    }
  };
  mark('active access for both contractors');
  await check(200);
  await research(clients,teams,request,mark);
  const wait=Math.max(...original.map(s=>s.expires_at))*1000+3500-Date.now();
  assert.ok(wait>0&&wait<36000);
  mark('waiting for five real 30-second JWTs to expire');
  await delay(wait);
  mark('expired original tokens');
  await check([401,403]);
  mark('renewal of five sessions');
  for(const [i,db] of authClients.entries()) {
    const {data,error}=await db.auth.refreshSession({refresh_token:original[i].refresh_token});
    assert.ok(!error&&data.session&&data.session.access_token!==original[i].access_token);
    assert.equal(data.session.user.id,original[i].user.id);
    tokens[i]=data.session;
  }
  await check(200);
  mark('expired bearers still denied after renewal');
  await direct(false,original.map(s=>client(async()=>s.access_token)));
  const expiredRequest=(...args)=>request(...args,original);
  for(const i of [0,1]){
    await agentAccess(expiredRequest,i,teams[i],[401,403]);
    await agentAccess(expiredRequest,2,teams[i],[401,403]);
  }
  for(const i of [0,1]) await fileCheck(original[i].access_token,teams[i],403);
  mark('sign out before renewed tokens expire');
  for(const [i,db] of authClients.entries()){
    const logout=async()=>assert.equal((await db.auth.signOut({scope:'local'})).error,null);
    if(i<2)await fileCheck(tokens[i].access_token,teams[i],403,logout);
    else await logout();
  }
  assert.ok(tokens.every(s=>s.expires_at*1000>Date.now()));
  await check([401,403]);
  assert.ok(tokens.every(s=>s.expires_at*1000>Date.now()));
  console.log('PASS both contractors: direct reads, API, MCP, research, expiry, renewal, private file and in-flight logout');
}
