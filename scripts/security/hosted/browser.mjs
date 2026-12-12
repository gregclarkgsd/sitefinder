// Temporary loopback-only browser exercise. Never serve the legacy SPA or expose Auth tokens.
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {startApi} from './local-api.mjs';
import {stageURL} from './prepare.mjs';
import express from 'express';
import {browserSession} from './browser-session.mjs';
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
  let session;
  const {server,base}=await startApi(ref,key,(app,origin)=>{
    session=browserSession({origin,accounts,files:true,client:accessToken=>createClient(url,key,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},accessToken
    })});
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
    const reply=(res,{status,body})=>body?res.status(status).json(body):res.sendStatus(status);
    router.post('/session/:mode',async(req,res)=>{
      reply(res,await session.login(req.params.mode,req.get('X-Fixture-Session')));
    });
    router.get(['/workspace/:id/access','/workspace/:id/projects','/workspace/:id/projects/:project'],async(req,res)=>{
      const kind=req.path.split('/').slice(3).join('/');
      reply(res,await session.read(req.get('X-Fixture-Session'),req.params.id,kind));
    });
    router.get('/read/:which/:kind',async(req,res)=>{
      const team=new Map([['alder','20000000-0000-4000-8000-000000000001'],
        ['birch','20000000-0000-4000-8000-000000000002']]).get(req.params.which);
      const kind=new Map([['list','projects'],['detail','projects/42'],['file','file']]).get(req.params.kind);
      reply(res,await session.read(req.get('X-Fixture-Session'),team,kind));
    });
  });
  console.log('Browser fixture: '+base+prefix+'/');
  let stopping=false;
  const stop=async()=>{
    if(stopping)return;
    stopping=true;
    server.close();
    await session.close();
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
