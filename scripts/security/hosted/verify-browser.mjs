// Disposable Chromium profile; all page traffic intercepted, no HTTP port on host.
// The browser cannot supply an arbitrary path, token, SQL or Docker command.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {build} from 'vite';
import assert from 'node:assert/strict';

const origin='http://127.0.0.1:57981';
const names=['Alder Mill','Birch Hall'];
const teams=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const users=['Alder admin','Birch admin','Shared viewer'];
const header='x-fixture-session';

export function bridge(node,accounts,mode='--browser',oldReader=false){
  assert.ok(['--browser','--workspace','--stage-browser','--first-morning'].includes(mode));
  assert.match(node,/^sfexpiry[a-f0-9]{16}-node$/);
  assert.ok(!oldReader || mode==='--workspace');
  const child=spawn('docker',['exec','-i',node,'node','scripts/security/hosted/expiry-runner.mjs',mode,
    ...(oldReader?['old-reader']:[])],{
    env:{PATH:process.env.PATH,HOME:process.env.HOME},stdio:['pipe','pipe','ignore']
  });
  const exited=once(child,'close');
  child.stdin.on('error',()=>{});
  child.stdin.write(JSON.stringify(accounts)+'\n');
  const pending=new Map();
  let seq=0;
  createInterface({input:child.stdout}).on('line',line=>{
    if(!line.startsWith('{'))return;
    const {id,status,body}=JSON.parse(line);
    pending.get(id)?.({status,body});
  });
  return {
    async send(args){
      const id=++seq;
      let timer;
      try{
        return await new Promise((resolve,reject)=>{
          timer=setTimeout(()=>reject(Error('Fixture timeout')),12000);
          pending.set(id,resolve);
          child.stdin.write(JSON.stringify({id,...args})+'\n');
        });
      }finally{pending.delete(id);clearTimeout(timer)}
    },
    async close(){
      child.stdin.end();
      const deadline=setTimeout(()=>child.kill(),15000);
      try{assert.equal((await exited)[0],0)}finally{clearTimeout(deadline)}
    }
  };
}

export async function verifyBrowser(node,accounts){
  const {chromium}=createRequire(import.meta.url)('playwright');
  const {output}=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',
    build:{write:false,rollupOptions:{input:'scripts/security/hosted/register.jsx'}}});
  const js=output.find(f=>f.isEntry).code;
  const css=output.find(f=>f.fileName.endsWith('.css')).source;
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME},headless:true});
  const pipe=bridge(node,accounts);
  let step='setup';
  const errors=[];
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(10000);
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(url.origin!==origin){
        console.error('Blocked',url.hostname==='fonts.googleapis.com'?'external font':'external request');
        errors.push('external request');
        return route.abort();
      }
      if(path==='/')return route.fulfill({contentType:'text/html',body:
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/register.js"></script>'});
      if(path==='/register.js')return route.fulfill({contentType:'text/javascript',body:js});
      if(path==='/style.css')return route.fulfill({contentType:'text/css',body:css});
      const login=path.match(/^\/session\/(alder|birch|viewer|logout)$/);
      const read=path.match(/^\/workspace\/([a-f0-9-]+)\/(projects(?:\/42)?|access)$/);
      if(!(login&&req.method()==='POST'||read&&req.method()==='GET'))return route.abort();
      try{
        const revision=req.headers()[header];
        const {status,body}=await pipe.send(login?{mode:login[1],revision}:{team:read[1],kind:read[2],revision});
        if(/access_token|refresh_token|password|@example\.test/.test(JSON.stringify(body)))throw Error();
        await route.fulfill({status,json:body??{},headers:{'Cache-Control':'private, no-store'}});
      }catch{errors.push('bridge');await route.abort()}
    });
    const pages=await Promise.all([context.newPage(),context.newPage()]);
    for(const p of pages){
      p.on('pageerror',()=>errors.push('page error'));
      await p.goto(origin+'/');
      assert.deepEqual(errors,[]);
    }
    const [first,second]=pages;
    async function signIn(p,i){
      const waiting=p.waitForResponse(r=>r.url().includes('/session/'));
      await p.getByRole('button',{name:users[i],exact:true}).click();
      const session=await (await waiting).json();
      await p.locator('header select').waitFor();
      assert.equal(await p.locator('header select').inputValue(),'');
      assert.equal(await p.locator('header option').count(),i===2?3:2);
      return session;
    }
    async function open(p,i){
      await p.locator('header select').selectOption(teams[i]);
      await p.getByRole('searchbox').fill(['London','Leeds'][i]);
      await p.getByRole('button',{name:names[i],exact:true}).click();
      await p.getByRole('dialog').locator('section.facts').waitFor();
      assert.equal(await p.getByText(names[1-i],{exact:true}).count(),0);
    }
    async function empty(p){
      assert.equal(await p.locator('header,table,input,[role=dialog]').count(),0);
      assert.doesNotMatch(await p.locator('body').innerText(),/Mill|Hall|Finishes|Roofing|London|Leeds/);
    }
    for(const i of [0,1]){
      step='stale tab '+i;
      await signIn(first,2);
      await open(first,i);
      await signIn(second,i);
      await first.getByRole('button',{name:'Close project details'}).click();
      await first.getByRole('button',{name:'Refresh projects'}).click();
      await first.getByText('Session ended. Sign in again.').waitFor();
      await empty(first);
      console.log('PASS stale viewer tab denied',i);
      step='expiry '+i;
      const {expiresAt,revision}=await signIn(second,i);
      await open(second,i);
      assert.ok(expiresAt*1000>Date.now());
      console.log('CHECK waiting for open drawer expiry',i);
      await second.getByText('Session expired. Sign in again.').waitFor({timeout:35000});
      await empty(second);
      const delta=Date.now()-expiresAt*1000;
      assert.ok(delta>=-100&&delta<3000);
      const stale=await pipe.send({team:teams[i],kind:'projects/42',revision});
      assert.ok([401,403].includes(stale.status));
      assert.equal(stale.body,undefined);
      await second.getByRole('button',{name:'Sign out',exact:true}).click();
      await second.getByText('Signed out',{exact:true}).waitFor();
      console.log('PASS cleared drawer, search, project and selector; denied expired read',i,delta,'ms');
    }
    assert.deepEqual(errors,[]);
  }catch(error){
    console.error('Browser check failed at',step,error.stack?.match(/verify-browser.mjs:\d+/)?.[0]);
    throw error;
  }finally{
    try{await browser.close()}finally{await pipe.close()}
  }
}
