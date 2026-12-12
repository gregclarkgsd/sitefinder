import {createServer} from 'node:http';
import {once} from 'node:events';
import express from 'express';
import {stageURL} from './prepare.mjs';

import {createClient} from '@supabase/supabase-js';
import {resolveWorkspace} from '../../../workspace-access.js';

let next=0;
function readFixture(tenant){
  return new Promise(resolve=>{
    const id=++next;
    const finish=result=>{
      clearTimeout(timer);
      process.off('message',receive);
      resolve(result);
    };
    const timer=setTimeout(()=>finish(null),12000);
    const receive=msg=>{ if(msg.id===id) finish(msg.text); };
    process.on('message',receive);
    process.send({id,tenant});
  });
}

function mountFiles(app,url,key){
  const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
  app.get(['/fixture/file','/api/workspace/file'],async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const token=req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
    const requested=req.get('X-SiteFinder-Workspace');
    if(!token || !requested) return res.sendStatus(401);
    try{
      const {data,error}=await auth.getUser(token);
      if(error || !data.user) return res.sendStatus(401);
      const current=()=>resolveWorkspace({url,key,token,user:data.user,requested});
      const selected=await current();
      if(!selected) return res.sendStatus(403);
      const text=await readFixture(selected.id);
      const expected=new Map([
        ['20000000-0000-4000-8000-000000000001','Synthetic alpha'],
        ['20000000-0000-4000-8000-000000000002','Synthetic beta'],
      ]);
      if(!expected.has(selected.id)||text!==expected.get(selected.id)) return res.sendStatus(503);
      if((await current())?.id!==selected.id) return res.sendStatus(403);
      res.json({text});
    }catch{res.sendStatus(503)}
  });
}

export async function startApi(ref,key,setup,workspaceUI=false,history=false) {
  return listen(stageURL(ref),key,setup,true,workspaceUI,history);
}

// No hosted project selector, privileged credentials or file bridge.
export function startExpiryApi(key,history=false) {
  return listen('http://127.0.0.1:57981',key,undefined,false,false,history);
}

async function listen(url,key,setup,files,workspaceUI=false,history=false) {
  let server;
  // Use the same route stack as production, bound to loopback only.
  const original=express.application.listen;
  const env=process.env;
  let app;
  try {
    express.application.listen=function(){app=this;};
    server=createServer();
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const port=server.address().port;
    process.env={SITEFINDER_ACCESS_MODE:'workspace',VITE_SUPABASE_URL:url,
      VITE_SUPABASE_PUBLISHABLE_KEY:key,PORT:String(port)};
    if(workspaceUI) Object.assign(process.env, {
      SITEFINDER_WORKSPACE_UI:'enabled',SITEFINDER_LOOPBACK:'enabled',SITEFINDER_URL:'http://127.0.0.1:'+port
    });
    if(history)process.env.SITEFINDER_WORKSPACE_HISTORY='enabled';
    if(history&&!files)process.env.SITEFINDER_WORKSPACE_NOTES='enabled';
    await import('../../../server.js');
    const base='http://127.0.0.1:'+port;
    const wrapper=express();
    wrapper.disable('x-powered-by');
    if(workspaceUI) {
      wrapper.use((req,res,next)=>req.get('host')===new URL(base).host?next():res.sendStatus(403));
      wrapper.get('/workspace/config',(_req,res)=>res.set('Cache-Control','private, no-store')
        .json({url,key,syntheticFile:true}));
    }
    if(files) mountFiles(wrapper,url,key);
    if(setup) setup(wrapper,base);
    wrapper.use(app);
    server.on('request',wrapper);
    return {server,base};
  } catch (error) {
    server?.close();
    throw error;
  } finally {
    express.application.listen=original;
    process.env=env;
  }
}
