// Local Docker only. Drop individual TCP connections, not the laptop's network.
// Keep channel objects alive: reconnect must be performed by the real SDK.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {connect} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import {marker,expectMarkers,watchMarkers,subscriptions} from './surfaces.mjs';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];

async function until(check){
  for(let i=0;i<150;i++){
    if(check())return;
    await wait(100);
  }
  throw Error('Timed out');
}

export async function verifyRecovery({gateway,accounts,client,removedIndex,concurrent}){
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
    for(const account of accounts.slice(0,3)){
      const id=randomUUID();
      const db=client(undefined,{params:{fixture:id}});
      const {data,error}=await db.auth.signInWithPassword(account);
      assert.ok(!error&&data.session);
      const state={db,token:data.session.access_token,user:data.user.id,joins:0,ready:0,errors:0,seen:[],expected:[]};
      connections.push(state);
      paths.set(id,state);
      await db.realtime.setAuth(state.token);
    }
    console.log('CHECK initial subscriptions',concurrent?'simultaneous':'serial');
    for(const state of connections){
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
    if(concurrent)await until(()=>connections.every(c=>c.joins===1&&c.ready===1&&c.db.realtime.isConnected()));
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
      for(const c of connections){
        try{await expectMarkers(c.seen,c.expected)}
        finally{console.log('CHECK markers',connections.indexOf(c),c.seen.length,c.expected.length)}
      }
    }
    assert.ok(connections.every(c=>c.joins===1&&c.ready===1&&c.errors===0));
    await check();
    console.log('CHECK initial markers');
    for(const c of connections){
      c.blocked=true;
      c.socket.destroy();
    }
    await until(()=>connections.every(c=>c.errors>0&&c.socket.destroyed&&!c.db.realtime.isConnected()));
    const removed=await connections[removedIndex].db.from('tenant_members').delete()
      .eq('tenant_id',teams[removedIndex]).eq('user_id',viewer.user).select('tenant_id');
    assert.deepEqual(removed.data,[{tenant_id:teams[removedIndex]}]);
    revoked=true;
    console.log('CHECK viewer removed during outage');
    for(const c of connections)c.blocked=false;
    await until(()=>connections.every(c=>c.joins===2&&c.ready>=2&&c.db.realtime.isConnected()));
    await check();
    for(const [i,c] of connections.entries()){
      const rows=await c.db.from('ccs_projects').select('tenant_id');
      assert.deepEqual(rows.data,[{tenant_id:teams[i===2?remaining:i]}]);
      assert.equal(c.joins,2);
      assert.equal(c.db.getChannels().length,1);
    }
    for(const c of connections)await c.db.removeAllChannels();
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
