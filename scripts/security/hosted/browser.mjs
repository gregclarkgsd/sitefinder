// Temporary loopback-only browser exercise. Never serve the legacy SPA or expose Auth tokens.
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {startApi} from './local-api.mjs';
import {stageURL} from './prepare.mjs';
import express from 'express';
import {build} from 'vite';

async function launch({ref,key,accounts}){
  const url=stageURL(ref);
  const built=await build({
    configFile:false,envDir:false,publicDir:false,logLevel:'error',
    build:{write:false,rollupOptions:{input:'scripts/security/hosted/register.jsx'}}
  });
  const js=built.output.find(f=>f.type==='chunk'&&f.isEntry).code;
  const css=built.output.find(f=>f.fileName.endsWith('.css')).source;
  const page=readFileSync(new URL('switch.html',import.meta.url),'utf8');
  const prefix='/'+randomBytes(20).toString('hex');
  const users=['Alder admin','Birch admin','Shared viewer'];
  const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
  let current,locked=false;
  const close=async()=>{
    const active=current;
    current=null;
    if(active && (await active.db.auth.signOut({scope:'local'})).error) throw Error('Logout failed');
  };
  const {server,base}=await startApi(ref,key,(app,origin)=>{
    const router=express.Router();
    app.use(prefix,router);
    router.use((req,res,next)=>{
      res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
      if(req.get('host')!==new URL(origin).host || (req.method==='POST' && req.get('origin')!==origin)) return res.sendStatus(403);
      next();
    });
    router.get('/',(_req,res)=>res.type('html').send(page));
    router.get('/switch.js',(_req,res)=>res.type('js').send(readFileSync(new URL('switch.js',import.meta.url),'utf8')));
    router.get('/register',(_req,res)=>res.type('html').send(`<!doctype html><html lang="en">
      <meta charset="utf-8"><title>SiteFinder · Staging register</title>
      <link rel="stylesheet" href="./register.css">
      <style>#root{display:flex;flex-direction:column}.app{flex:1;min-height:0}
        .testControls{padding:10px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
        .testControls button,header select{padding:6px 12px;background:#fff;border:1px solid #ccc;border-radius:5px;color:#172b4a}
        .drawer{top:124px}.wide .projects-table{min-width:830px}
      </style><div id="root"></div><script type="module" src="./register.js"></script></html>`));
    router.get('/register.js',(_req,res)=>res.type('js').send(js));
    router.get('/register.css',(_req,res)=>res.type('css').send(css));
    router.post('/session/:mode',async(req,res)=>{
      if(locked) return res.sendStatus(409);
      locked=true;
      try{
        await close();
        if(req.params.mode==='logout') return res.json({user:null});
        const i=['alder','birch','viewer'].indexOf(req.params.mode);
        if(i<0) return res.sendStatus(400);
        const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
        const {data,error}=await db.auth.signInWithPassword(accounts[i]);
        if(error) return res.sendStatus(401);
        current={db,token:data.session.access_token};
        const memberships=await db.from('tenants').select('id,name').order('name');
        if(memberships.error || !memberships.data.length) {
          await close();
          return res.sendStatus(403);
        }
        res.json({user:users[i],workspaces:memberships.data});
      }finally{locked=false}
    });
    router.get(['/workspace/:id/access','/workspace/:id/projects','/workspace/:id/projects/:project'],async(req,res)=>{
      const active=current;
      if(!active || locked) return res.sendStatus(401);
      if(!teams.includes(req.params.id) || (req.params.project && req.params.project!=='42')) return res.sendStatus(400);
      const path=req.path.endsWith('/access')?'/api/workspace/access':
        req.params.project?'/api/projects/42':'/api/projects';
      const response=await fetch(origin+path,{headers:{Authorization:'Bearer '+active.token,
        'X-SiteFinder-Workspace':req.params.id},redirect:'error'});
      if(!response.ok) return res.sendStatus(403);
      const body=await response.json();
      if(current!==active || locked) return res.sendStatus(403);
      res.json(body);
    });
    router.get('/read/:which/:kind',async(req,res)=>{
      const active=current;
      if(!active) return res.sendStatus(401);
      const team=teams[['alder','birch'].indexOf(req.params.which)];
      const path=new Map([['list','/api/projects'],['detail','/api/projects/42'],['file','/fixture/file']]).get(req.params.kind);
      if(!team||!path) return res.sendStatus(400);
      const response=await fetch(origin+path,{headers:{Authorization:'Bearer '+active.token,'X-SiteFinder-Workspace':team},redirect:'error'});
      if(!response.ok||current!==active) return res.sendStatus(403);
      res.json(await response.json());
    });
  });
  console.log('Browser fixture: '+base+prefix+'/');
  let stopping=false;
  const stop=async()=>{
    if(stopping)return;
    stopping=true;
    server.close();
    await close();
    console.log('Browser test signed out');
    process.disconnect();
    process.exit(0);
  };
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  setTimeout(stop,600000).unref();
}
for await(const line of createInterface({input:process.stdin})){
  await launch(JSON.parse(line));
  break;
}
