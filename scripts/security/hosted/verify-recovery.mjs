// Local Docker only. Drop individual TCP connections, not the laptop's network.
// Keep channel objects alive: reconnect must be performed by the real SDK.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {connect} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import {marker,expectMarkers,watchMarkers,subscriptions,research,agentAccess} from './surfaces.mjs';
import {fileCheck} from './verify-private-file.mjs';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];

async function until(check){
  for(let i=0;i<150;i++){
    if(check())return;
    await wait(100);
  }
  throw Error('Timed out');
}

export async function verifyRecovery({gateway,accounts,client,base,removedIndex,concurrent}){
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const paths=new Map();
  gateway.on('upgrade',(req,socket,head)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    const path=paths.get(url.searchParams.get('fixture'));
    if(url.pathname!=='/realtime/v1/websocket'||!path||path.blocked)return socket.destroy();
    const upstream=connect(4000,'127.0.0.1');
    path.socket=socket;
    socket.on('error',()=>upstream.destroy()).on('close',()=>upstream.destroy());
    upstream.on('error',error=>{
      console.log('CHECK upstream error',error.code);
      socket.destroy();
    }).on('close',()=>socket.destroy());
    upstream.once('connect',()=>{
      // Direct single-tenant Realtime has no gateway; use a real Auth session.
      upstream.write([
        'GET /socket/websocket?vsn='+encodeURIComponent(url.searchParams.get('vsn'))+' HTTP/1.1',
        'Host: realtime-dev.localhost','Connection: Upgrade','Upgrade: websocket',
        'Sec-WebSocket-Version: 13','Sec-WebSocket-Key: '+req.headers['sec-websocket-key'],
        'X-Api-Key: '+path.token,'',''
      ].join('\r\n'));
      if(head.length)upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
  });
  const connections=[];
  try{
    for(const account of accounts){
      const id=randomUUID();
      const db=client(undefined,{params:{fixture:id}});
      const {data,error}=await db.auth.signInWithPassword(account);
      assert.ok(!error&&data.session);
      const state={db,token:data.session.access_token,user:data.user.id,joins:0,ready:0,errors:0,seen:[],expected:[]};
      connections.push(state);
      paths.set(id,state);
      await db.realtime.setAuth(state.token);
    }
    const humans=connections.slice(0,3);
    async function request(actor,team,path,status,body){
      const headers={Authorization:'Bearer '+connections[actor].token,'X-SiteFinder-Workspace':team};
      if(body)Object.assign(headers,{'Content-Type':'application/json',Accept:'application/json, text/event-stream'});
      const res=await fetch(base+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body),
        redirect:'error',signal:AbortSignal.timeout(8000)});
      assert.equal(res.status,status);
      const data=await res.json();
      if(status<400)return data;
      assert.doesNotMatch(JSON.stringify(data),/Alder|Birch|Synthetic Buyer/i);
    }
    const search={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_projects',arguments:{limit:5}}};
    async function viewerAccess(i,allowed){
      const name=['Alder Mill','Birch Hall'][i],team=teams[i];
      const status=allowed?200:403;
      await fileCheck(connections[2].token,team,status);
      const result=await request(2,team,'/api/projects',status);
      const agent=await request(2,team,'/mcp',status,search);
      const buyers=await request(2,team,'/api/workspace/research',status);
      await agentAccess(request,2,team,status);
      if(allowed){
        assert.deepEqual(result.projects.map(p=>p.Name),[name]);
        assert.deepEqual(JSON.parse(agent.result.content[0].text).projects.map(p=>p.project_name),[name]);
        assert.ok(buyers.results.length>0 && buyers.results.every(row=>row.domain===['alder.test','birch.test'][i]));
        assert.equal(buyers.canReview,false);
      }
    }
    console.log('CHECK initial subscriptions',concurrent?'simultaneous':'serial');
    for(const state of humans){
      const {db}=state;
      watchMarkers(db,state.seen,(status,reason)=>{
        if(status==='READY')state.ready++;
        if(status==='SUBSCRIBED')state.joins++;
        if(status==='CHANNEL_ERROR')state.errors++;
        console.log('CHECK socket',connections.indexOf(state),status,reason||'');
      });
      if(concurrent)continue;
      // Initialise the cold replication connection before adding more clients.
      // Do not move to the outage stage on a channel acknowledgement alone.
      await until(()=>state.joins===1&&state.ready===1&&db.realtime.isConnected());
      if(state===connections[0]){
        state.expected.push(await marker(db,teams[0]));
        await expectMarkers(state.seen,state.expected);
        console.log('CHECK startup delivery');
        state.seen.length=state.expected.length=0;
      }
    }
    if(concurrent)await until(()=>humans.every(c=>c.joins===1&&c.ready===1&&c.db.realtime.isConnected()));
    const viewer=connections[2],remaining=1-removedIndex;
    const record=async i=>{
      const row=await marker(connections[i].db,teams[i]);
      connections[i].expected.push(row);
      if(!revoked||i===remaining)viewer.expected.push(row);
    };
    let revoked=false;
    async function check(){
      // Ordered positive controls follow every forbidden insertion.
      for(const i of [removedIndex,remaining,removedIndex,remaining])await record(i);
      for(const c of humans){
        try{await expectMarkers(c.seen,c.expected)}
        finally{console.log('CHECK markers',connections.indexOf(c),c.seen.length,c.expected.length)}
      }
    }
    assert.ok(humans.every(c=>c.joins===1&&c.ready===1&&c.errors===0));
    await research(connections.map(c=>c.db),teams,request,step=>console.log('CHECK',step));
    for(const i of [0,1])await viewerAccess(i,true);
    await check();
    console.log('CHECK initial markers');
    for(const c of humans){
      c.blocked=true;
      c.socket.destroy();
    }
    await until(()=>humans.every(c=>c.errors>0&&c.socket.destroyed&&!c.db.realtime.isConnected()));
    await fileCheck(viewer.token,teams[removedIndex],403,async()=>{
      const removed=await connections[removedIndex].db.from('tenant_members').delete()
        .eq('tenant_id',teams[removedIndex]).eq('user_id',viewer.user).select('tenant_id');
      assert.deepEqual(removed.data,[{tenant_id:teams[removedIndex]}]);
    });
    revoked=true;
    console.log('CHECK viewer removed during outage');
    for(const c of humans)c.blocked=false;
    await until(()=>humans.every(c=>c.joins===2&&c.ready>=2&&c.db.realtime.isConnected()));
    await viewerAccess(removedIndex,false);
    await viewerAccess(remaining,true);
    await agentAccess(request,2,teams[remaining],200,teams[removedIndex]);
    console.log('PASS stale contractor pin refused across all seven dependent tools');
    console.log('PASS workers, in-flight file revocation, API, MCP and research after reconnect');
    await check();
    for(const [i,c] of humans.entries()){
      const rows=await c.db.from('ccs_projects').select('tenant_id');
      assert.deepEqual(rows.data,[{tenant_id:teams[i===2?remaining:i]}]);
      assert.equal(c.joins,2);
      assert.equal(c.db.getChannels().length,1);
    }
    for(const c of humans)await c.db.removeAllChannels();
    await subscriptions(connections.map(c=>c.db),teams);
    console.log('PASS automatic Realtime recovery, scoped markers and viewer revocation');
  }finally{
    await Promise.all(connections.map(async c=>{
      try{await c.db.removeAllChannels()}
      finally{
        c.socket?.destroy();
        assert.equal((await c.db.auth.signOut({scope:'local'})).error,null);
      }
    }));
  }
}
