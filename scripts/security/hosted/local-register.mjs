// Browser-only fault rehearsal. No Auth, database, secrets or provider client.
// Run from the repository root. This entry point is never served by the app.
import express from 'express';
import {build} from 'vite';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const {output}=await build({
  configFile:false,envDir:false,publicDir:false,logLevel:'error',
  build:{write:false,rollupOptions:{input:'scripts/security/hosted/register.jsx'}},
});
const js=output.find(file=>file.isEntry).code;
const css=output.find(file=>file.fileName.endsWith('.css')).source;
const teams=[
  {id:'alder',name:'Alder Finishes',project:'Alder Mill',city:'London'},
  {id:'birch',name:'Birch Roofing',project:'Birch Hall',city:'Leeds'},
];
const app=express();
let session=null;
let fault='none';
app.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
  if(req.get('host')!==new URL(origin).host || (req.method==='POST'&&req.get('origin')!==origin)){
    return res.sendStatus(403);
  }
  next();
});
app.get('/',(_,res)=>res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8">
  <title>Local isolation rehearsal</title><link rel="stylesheet" href="/register.css">
  <div class="testControls">Local fixtures only · <label>Server response <select id="fault">
    <option value="none">Normal</option><option value="slow">Slow detail</option>
    <option value="deny">Deny detail</option><option value="expire">Expire access</option>
  </select></label> <output id="result">Ready</output></div>
  <div id="root"></div><script type="module" src="/controls.js"></script>
  <script type="module" src="/register.js"></script></html>`));
app.get('/register.js',(_,res)=>res.type('js').send(js));
app.get('/register.css',(_,res)=>res.type('css').send(css+
  'body{display:flex;flex-direction:column}.testControls{padding:8px;display:flex;gap:12px}#root{min-height:0;flex:1;display:flex;flex-direction:column}.app{flex:1;min-height:0}.drawer{top:150px}'));
app.get('/controls.js',(_,res)=>res.type('js').send(`
  document.querySelector('#fault').onchange=async e=>{
    const response=await fetch('/fault/'+e.target.value,{method:'POST'});
    document.querySelector('#result').textContent=await response.text();
  };`));
app.post('/fault/:mode',(req,res)=>{
  if(!['none','slow','deny','expire'].includes(req.params.mode))return res.sendStatus(400);
  fault=req.params.mode;
  res.send('Mode: '+fault);
});
app.post('/session/:user',(req,res)=>{
  const user=req.params.user;
  const workspaces=teams.filter(t=>t.id===user||user==='viewer').map(({id,name})=>({id,name}));
  if(user==='logout'&&session&&req.get('X-Fixture-Session')!==session.revision)return res.sendStatus(409);
  session=workspaces.length?{user,workspaces,revision:randomUUID(),expiresAt:Math.floor(Date.now()/1000)+600}:null;
  res.json(session??{user:null});
});
app.get(['/workspace/:id/projects','/workspace/:id/projects/42','/workspace/:id/access'],async(req,res)=>{
  const active=session;
  if(!active||req.get('X-Fixture-Session')!==active.revision)return res.sendStatus(401);
  const team=teams.find(t=>t.id===req.params.id);
  if(!active||!team||!active.workspaces.some(t=>t.id===team.id))return res.sendStatus(403);
  if(fault==='expire')return res.sendStatus(401);
  if(req.path.endsWith('/access'))return res.json({workspace:team.id});
  const row={Id:'42',Name:team.project,LaId:team.city,MainContractor:team.name};
  if(req.path.endsWith('/projects'))return res.json({projects:[row]});
  if(fault==='deny')return res.sendStatus(403);
  if(fault==='slow')await delay(2000);
  if(active!==session)return res.sendStatus(403);
  res.json({...row,Summary:team.project+' synthetic detail only'});
});
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
console.log('Local synthetic register: '+origin+'/');
setTimeout(()=>server.close(),600000).unref();
