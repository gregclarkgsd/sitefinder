// Operator-only handshake. Hold one validated synthetic download in the
// parent until the verifier has revoked the original viewer's membership.
import assert from 'node:assert/strict';
import {once} from 'node:events';

const event='fixture-held';
export function fileBarrier(child,tenant,role='alpha') {
  assert.ok(role==='alpha'||role==='beta');
  let armed=false;
  child.on('message',msg=>{
    if(msg?.type==='hold-fixture' && msg.tenant===tenant) armed=true;
  });
  return async (reply,send)=>{
    if(!armed || reply.tenant!==tenant) return send(reply);
    armed=false;
    if(reply.text!=='Synthetic '+role) return send({...reply,text:null});
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),8000);
    try{
      const released=once(child,'message',{signal:controller.signal});
      child.send({type:event,id:reply.id,tenant},error=>{if(error)controller.abort()});
      const [msg]=await released;
      assert.ok(msg?.type==='release-fixture' && msg.id===reply.id && msg.tenant===tenant);
    }catch{
      return send({...reply,text:null});
    }finally{clearTimeout(timer)}
    send(reply);
  };
}

export async function revokeDuringFile(channel,tenant,read,revoke) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{
    const held=once(channel,'message',{signal:controller.signal});
    channel.send({type:'hold-fixture',tenant},error=>{if(error)controller.abort()});
    const check=held.then(async ([msg])=>{
      assert.ok(msg?.type===event && msg.tenant===tenant && typeof msg.id==='string');
      await revoke();
      channel.send({type:'release-fixture',id:msg.id,tenant});
    });
    const results=await Promise.allSettled([check,read()]);
    for(const result of results)if(result.status==='rejected')throw result.reason;
  }finally{
    controller.abort();
    clearTimeout(timer);
  }
}
