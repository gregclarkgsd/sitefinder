import test from 'node:test';
import assert from 'node:assert/strict';
import {watchMarkers} from './scripts/security/hosted/surfaces.mjs';

test('Realtime diagnostics distinguish database failures without leaking raw SDK errors',()=>{
  const handlers={},reports=[];
  const channel={
    on(name,_,callback){handlers[name]=callback;return this},
    subscribe(callback){handlers.status=callback;return this}
  };
  watchMarkers({channel:()=>channel},[],(...args)=>reports.push(args));
  handlers.status('CHANNEL_ERROR',new Error('InitializingProjectConnection: private diagnostic'));
  handlers.status('CHANNEL_ERROR',new Error('private request details'));
  handlers.system({extension:'postgres_changes',status:'error',message:'private replication details'});
  assert.deepEqual(reports,[
    ['CHANNEL_ERROR','InitializingProjectConnection'],
    ['CHANNEL_ERROR','channel or transport'],
    ['CHANNEL_ERROR','database subscription']
  ]);
});

for(const first of ['database','channel']){
  test('Realtime waits for both acknowledgements on every join: '+first+' first',()=>{
    const handlers={},events=[],seen=[];
    const channel={
      on(name,criteria,callback){
        if(name==='postgres_changes'){
          assert.deepEqual(criteria,{event:'INSERT',schema:'public',table:'workspace_refresh'});
        }
        handlers[name]=callback;
        return this;
      },
      subscribe(report){handlers.status=report;return this}
    };
    watchMarkers({channel:()=>channel},seen,event=>events.push(event));
    const count=()=>events.filter(s=>s==='READY').length;
    const acks={
      channel:()=>handlers.status('SUBSCRIBED'),
      database:()=>handlers.system({extension:'postgres_changes',status:'ok'})
    };
    const last=first==='database'?'channel':'database';
    for(let cycle=0;cycle<2;cycle++){
      acks[first]();
      handlers.system({extension:'system',status:'ok'});
      assert.equal(count(),cycle);
      acks[last]();
      acks.database();
      assert.equal(count(),cycle+1);
      handlers.postgres_changes({new:{id:cycle}});
      handlers.status('CHANNEL_ERROR');
    }
    assert.deepEqual(seen,[{id:0},{id:1}]);
    handlers.system({extension:'postgres_changes',status:'error'});
    assert.equal(events.at(-1),'CHANNEL_ERROR');
    assert.equal(count(),2);
  });
}
