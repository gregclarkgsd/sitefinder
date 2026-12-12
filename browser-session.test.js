import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {browserSession} from './scripts/security/hosted/browser-session.mjs';

const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
for(const [index,name] of ['alder','birch'].entries()){
  test(name+': old fixture cannot read, finish in flight or sign out a replacement login',async t=>{
    const requests=[];
    const server=createServer((req,res)=>{
      requests.push({path:req.url,team:req.headers['x-sitefinder-workspace']});
      res.setHeader('Content-Type','application/json');
      if(requests.length===1){
        res.write('{"text":');
        server.once('finish-file',()=>res.end('"synthetic"}'));
      }else res.end('{"text":"new"}');
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>{server.closeAllConnections();server.close()});
    let signedOut=0;
    const id=teams[index];
    const client=accessToken=>({
      auth:{
        signInWithPassword:async()=>({data:{session:{access_token:'private-fixture',expires_at:1234567890}}}),
        signOut:async()=>{signedOut++;return {error:null}}
      },
      from:()=>({select:()=>({order:async()=>{
        assert.equal(await accessToken(),'private-fixture');
        return {data:[{id,name}]};
      }})})
    });
    const session=browserSession({client,accounts:[{},{}],origin:'http://127.0.0.1:'+server.address().port,files:true});
    const before=await session.login(name);
    const original=before.body.revision;
    assert.doesNotMatch(JSON.stringify(before),/private-fixture/);
    const started=once(server,'request');
    const file=session.read(original,id,'file');
    await started;
    const after=await session.login(name);
    server.emit('finish-file');
    assert.deepEqual(await file,{status:401});
    assert.notEqual(after.body.revision,original);
    assert.deepEqual(await session.login('logout',original),{status:409});
    for(const kind of ['access','projects','projects/42','file']){
      assert.deepEqual(await session.read(original,id,kind),{status:401});
      assert.deepEqual(await session.read(undefined,id,kind),{status:401});
    }
    assert.equal(requests.length,1);
    assert.equal(signedOut,1);
    const current=after.body.revision;
    assert.equal((await session.read(current,id,'projects/42')).status,200);
    assert.deepEqual(requests,[{path:'/api/workspace/file',team:id},{path:'/api/projects/42',team:id}]);
    assert.equal((await session.login('logout',current)).status,200);
    assert.equal(signedOut,2);
    assert.deepEqual(await session.read(current,id,'file'),{status:401});
  });
}
