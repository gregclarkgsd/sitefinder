// One release per disposable expiry-runner process. Use its real local
// Auth/PostgREST gateway, the Render entry point and the Edge file handler.
import {once} from 'node:events';
import {createServer} from 'node:http';
import {networkInterfaces} from 'node:os';
import express from 'express';
import {privateFixture} from '../../../deploy/supabase/functions/staging-private-file/handler.js';
import {stageURL} from './prepare.mjs';
import {base,verifyTarget,visit} from './render.mjs';

const gateway='http://127.0.0.1:57981';
const url=stageURL('ezkqrrufvstfvbtrdjao');
const key='sb_publishable_fixture';
const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const edgeEnv=name=>({
  SUPABASE_URL:url,
  SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:key}),
  SUPABASE_SECRET_KEYS:'{"default":"sb_secret_fixture"}',
})[name];

// No general proxy. Only the two hard-coded loopback listeners can be
// destinations, even when the original URL comes from the server itself.
function transport(local,send,deny) {
  return async (input,init)=>{
    const req=new Request(input,init);
    const {origin,pathname,search}=new URL(req.url);
    const get=req.method==='GET',post=req.method==='POST';
    const forward=target=>send(target+pathname+search,{
      method:req.method,headers:req.headers,body:req.body,duplex:'half',
      signal:req.signal,redirect:'error',
    });
    if (origin===base || origin===local) {
      if (get && /^\/(?:health|workspace\/(?:config)?|api\/(?:projects(?:\/42)?|workspace\/(?:access|identity|file|notes\/42|research(?:\/coverage)?|connections)))$/.test(pathname))
        return forward(local);
      if (origin===base && (get || post) && pathname==='/mcp') return forward(local);
    }
    if (origin===url && req.headers.get('apikey')===key) {
      if (get && (pathname==='/auth/v1/user' || /^\/rest\/v1\/[a-z_]+$/.test(pathname)))
        return forward(gateway);
      if (post && (pathname+search==='/auth/v1/token?grant_type=password' ||
          pathname+search==='/auth/v1/logout?scope=local')) return forward(gateway);
      if (get && pathname==='/functions/v1/staging-private-file') {
        const tenant=req.headers.get('x-sitefinder-workspace');
        const index=teams.indexOf(tenant);
        return privateFixture(req,edgeEnv,async (path,options)=>{
          const file=new URL(path);
          if (index!==-1 && file.origin===url &&
              file.pathname==='/storage/v1/object/authenticated/sitefinder-phase-zero/'+tenant+'/fixture.txt' &&
              options.headers.apikey==='sb_secret_fixture' && !options.headers.Authorization)
            return new Response(['Synthetic alpha','Synthetic beta'][index]);
          if (file.origin===url && ['/auth/v1/user','/rest/v1/tenant_members'].includes(file.pathname) &&
              options.headers.Authorization===req.headers.get('authorization')) return fetch(path,options);
          return deny();
        });
      }
    }
    return deny();
  };
}

export async function isolatedRelease(accounts,revision,profiles,lines=null) {
  if (Object.values(networkInterfaces()).flat().some(n=>!n.internal) ||
      !/^[0-9a-f]{40}$/.test(revision) || typeof profiles!=='boolean' || !Array.isArray(accounts))
    throw Error('Expected an isolated release fixture');
  const humans=['alpha','beta','viewer'].map((role,i)=>{
    const {email,password}=accounts[i] ?? {};
    if (!new RegExp('^sf-'+role+'-[a-f0-9]{16}@example[.]test$').test(email) ||
        !/^[a-f0-9]{64}!6A$/.test(password)) throw Error('Expected disposable fixture accounts');
    return {email,password};
  });
  const env=process.env, send=globalThis.fetch, listen=express.application.listen;
  const server=createServer();
  let blocked=false;
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const port=String(server.address().port);
    globalThis.fetch=transport('http://127.0.0.1:'+port,send,()=>{
      blocked=true;
      throw Error('Unexpected isolated release request');
    });
    // Reuse our already-bound loopback socket instead of binding all interfaces.
    express.application.listen=function(requested) {
      if (requested!==port || server.listenerCount('request')) throw Error('Unexpected listener');
      return server.on('request',this);
    };
    process.env={
      RENDER:'true',RENDER_SERVICE_NAME:'sitefinder-workspace-staging',
      RENDER_EXTERNAL_URL:base,RENDER_GIT_REPO_SLUG:'gregclarkgsd/sitefinder',
      RENDER_GIT_BRANCH:'codex/project-register',RENDER_GIT_COMMIT:revision,PORT:port,
      SITEFINDER_STAGING_PUBLISHABLE_KEY:key,SITEFINDER_STAGING_FILES:'read-only',
      SITEFINDER_STAGING_CATCHUP:'read-only',
      ...(profiles && {SITEFINDER_STAGING_PROFILES:'synthetic-v1'}),
    };
    await import('../../../deploy/staging.mjs');
    express.application.listen=listen;
    if (server.listenerCount('request')!==1) throw Error('Expected a fresh deployment process');
    const target={url,key,revision,files:true,profiles};
    if (!await verifyTarget(target)) throw Error('Expected read-only catch-up');
    const options={...target,catchup:true,accounts:humans,teams};
    if(lines)await serveBrowser(lines,humans,revision);
    else {
      await visit(options);
      await visit({...options,sdk:true});
    }
    if (blocked) throw Error('Unexpected isolated release request');
  } finally {
    express.application.listen=listen;
    await new Promise(resolve=>{
      server.close(resolve);
      server.closeAllConnections();
    });
    globalThis.fetch=send;
    process.env=env;
  }
}

// Browser requests use the same restricted fetch transport as the SDK.
// No arbitrary URL, file path or database query is accepted over stdin.
async function serveBrowser(lines,humans,revision){
  for await(const line of lines){
    const {id,path,token,team,login,pin}=JSON.parse(line);
    const signIn=path==='/auth/v1/token?grant_type=password';
    const auth=signIn || path==='/auth/v1/logout?scope=local';
    const tenants=path==='/rest/v1/tenants?select=id%2Cname&order=name.asc' ||
        path==='/rest/v1/tenants?select=id%2Cname%2Cslug&order=name.asc%2Cslug.asc';
    const app=/^\/api\/(?:projects(?:\/42)?|workspace\/(?:access|notes\/42|research|connections|file))$/.test(path);
    if(!Number.isSafeInteger(id) || !(auth||tenants||app||path==='/workspace/config'))throw Error();
    if(signIn && !humans.some(a=>a.email===login?.email && a.password===login?.password))throw Error();
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization=token;
    if(auth||tenants)headers.apikey=key;
    if(app){
      if(pin!==revision)throw Error();
      headers['X-SiteFinder-Revision']=pin;
      if(team)headers['X-SiteFinder-Workspace']=team;
    }
    const res=await fetch((app||path==='/workspace/config'?base:url)+path,{
      method:auth?'POST':'GET',headers,body:signIn?JSON.stringify(login):undefined,redirect:'error',
    });
    if(app && res.headers.get('x-sitefinder-revision')!==revision)throw Error();
    console.log(JSON.stringify({id,status:res.status,body:await res.text()}));
  }
}
