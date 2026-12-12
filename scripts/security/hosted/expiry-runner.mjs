// Only inside the disposable, network-disabled test pod. No API gateway or service key.
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {createClient} from '@supabase/supabase-js';
import {startExpiryApi} from './local-api.mjs';
import {verifyExpiry} from './verify-expiry.mjs';
import {verifyRecovery} from './verify-recovery.mjs';

if(Object.values(networkInterfaces()).flat().some(n=>!n.internal)) throw Error('Requires isolated loopback');
const gateway=createServer((req,res)=>{
  const prefix=req.url.match(/^\/(auth|rest)\/v1(?=\/)/);
  if(!prefix) return res.writeHead(404).end();
  const upstream=request({host:'127.0.0.1',port:prefix[1]==='auth'?9999:3000,
    path:req.url.slice(prefix[0].length),method:req.method,headers:req.headers},response=>{
    res.writeHead(response.statusCode,response.headers);
    response.pipe(res);
  });
  upstream.on('error',()=>res.writeHead(502).end());
  req.pipe(upstream);
});
let api;
try {
  gateway.listen(57981,'127.0.0.1');
  await once(gateway,'listening');
  let input='';
  for await(const chunk of process.stdin)input+=chunk;
  const accounts=JSON.parse(input);
  const key='local-test-only';
  const client=(accessToken,realtime)=>createClient('http://127.0.0.1:57981',key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},accessToken,realtime
  });
  if(process.argv[2]==='--realtime'){
    const removedIndex=Number(process.argv[3]);
    if(![0,1].includes(removedIndex))throw Error('Expected a contractor index');
    await verifyRecovery({gateway,accounts,client,removedIndex});
  }else{
    api=await startExpiryApi(key);
    await verifyExpiry({base:api.base,accounts,client,mark:label=>console.log('CHECK',label)});
  }
} catch(error) {
  const location=error.stack?.match(/(?:surfaces|verify-expiry|verify-recovery|expiry-runner)\.mjs:\d+/)?.[0];
  console.error('Stopped at',location||'local runner');
  process.exitCode=1;
} finally {
  api?.server.close();
  gateway.close();
}
