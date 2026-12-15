// Only inside the disposable, network-disabled test pod. No API gateway or service key.
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {createClient} from '@supabase/supabase-js';
import {startExpiryApi} from './local-api.mjs';
import {verifyExpiry} from './verify-expiry.mjs';
import {verifyRecovery} from './verify-recovery.mjs';
import {browserSession} from './browser-session.mjs';
import {createInterface} from 'node:readline';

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
  const lines=createInterface({input:process.stdin})[Symbol.asyncIterator]();
  const accounts=JSON.parse((await lines.next()).value);
  const key='local-test-only';
  const client=(accessToken,realtime)=>createClient('http://127.0.0.1:57981',key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},accessToken,realtime
  });
  if(['--shared-buyers','--reply-evidence'].includes(process.argv[2])){
    const version=process.argv[3];
    const routes=version==='previous'||version==='restored' ? await import('../../../previous/scripts/security/hosted/local-api.mjs')
      : version==='candidate' ? await import('../../../candidate/scripts/security/hosted/local-api.mjs') : null;
    if(version && !routes)throw Error('Unknown rollback slot');
    api=await (routes?.startExpiryApi??startExpiryApi)(key,true);
    const {localBuyers}=await import('./shared-buyers.mjs');
    await localBuyers({base:api.base,client,accounts,version,replyEvidence:process.argv[2]==='--reply-evidence'});
  }else if(process.argv[2]==='--workspace'){
    api=await startExpiryApi(key,true);
    for await(const line of lines){
      const {id,path,token,team,login,edit}=JSON.parse(line);
      if(edit&&path!=='/api/workspace/notes/42')throw Error();
      const auth=path==='/auth/v1/token?grant_type=password'||path==='/auth/v1/logout?scope=local';
      const rest=path==='/rest/v1/tenants?select=id%2Cname&order=name.asc';
      const app=/^\/api\/(?:projects(?:\/4[234])?|workspace\/(?:notes\/4[234]|research|access|connections))$/.test(path);
      if(!app&&!auth&&!rest)throw Error();
      const headers={'Content-Type':'application/json'};
      if(token)headers.Authorization=token;
      if(team&&app)headers['X-SiteFinder-Workspace']=team;
      if(edit)headers.Origin=api.base;
      if(login&&!accounts.some(a=>a.email===login.email&&a.password===login.password))throw Error();
      const res=await fetch((app?api.base:'http://127.0.0.1:57981')+path,{
        method:edit?'PUT':auth?'POST':'GET',headers,body:JSON.stringify(login??edit),redirect:'error'
      });
      console.log(JSON.stringify({id,status:res.status,body:await res.text()}));
    }
  }else if(process.argv[2]==='--browser'){
    api=await startExpiryApi(key);
    const session=browserSession({origin:api.base,client,accounts});
    try{
      for await(const line of lines){
        const {id,mode,revision,team,kind}=JSON.parse(line);
        const reply=mode?await session.login(mode,revision):await session.read(revision,team,kind);
        console.log(JSON.stringify({id,...reply}));
      }
    }finally{await session.close()}
  }else if(process.argv[2]==='--realtime'){
    api=await startExpiryApi(key,true);
    const removedIndex=Number(process.argv[3]);
    if(![0,1].includes(removedIndex))throw Error('Expected a contractor index');
    await verifyRecovery({gateway,accounts,client,base:api.base,removedIndex,concurrent:process.argv[4]==='concurrent'});
  }else{
    api=await startExpiryApi(key,true);
    await verifyExpiry({base:api.base,accounts,client,mark:label=>console.log('CHECK',label)});
  }
} catch(error) {
  const location=error.stack?.match(/(?:shared-buyers|surfaces|verify-private-file|verify-expiry|verify-recovery|expiry-runner)\.mjs:\d+/)?.[0];
  const missing=error.code==='ERR_MODULE_NOT_FOUND'
    ? error.message.match(/Cannot find module '\/fixture\/([a-z0-9_./-]+)'/i)?.[1] : null;
  console.error('Stopped at',missing ? 'missing fixture module '+missing : location||'local runner');
  process.exitCode=1;
} finally {
  api?.server.close();
  gateway.close();
}
