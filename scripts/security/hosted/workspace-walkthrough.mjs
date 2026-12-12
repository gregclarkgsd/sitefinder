// Disposable network-disabled database only. No browser request goes to an external host.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {bridge} from './verify-browser.mjs';

const app='http://127.0.0.1:57981';
const project='https://fixture.supabase.co';
const dist=fileURLToPath(new URL('../../../mini-crm/dist/',import.meta.url));
const names=['Alder Mill','Birch Hall'];
const teams=['Alder Finishes (synthetic)','Birch Roofing (synthetic)'];
const notes=['Alder review','Birch review'];

export async function walkWorkspace(node,accounts){
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  const pipe=bridge(node,accounts,'--workspace');
  let phase='start',outage=false;
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(8000);
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      const path=url.pathname;
      if(url.origin===app){
        if(path==='/workspace/')return route.fulfill({path:dist+'index.html'});
        if(/^\/workspace\/assets\/[\w.-]+\.(js|css|woff2)$/.test(path))
          return route.fulfill({path:dist+path.slice(11)});
        if(path==='/workspace/config')return route.fulfill({json:{url:project,key:'sb_publishable_fixture'}});
        if(!path.startsWith('/api/'))return route.abort();
        if(outage&&path==='/api/projects')return route.fulfill({status:503,json:{}});
      }else if(url.origin!==project)return route.abort();
      const headers={'access-control-allow-origin':app,'access-control-allow-headers':'*',
        'access-control-allow-methods':'POST, GET, OPTIONS','content-type':'application/json'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,
        'access-control-allow-headers':req.headers()['access-control-request-headers']||'*'}});
      try{
        const login=path==='/auth/v1/token'?req.postDataJSON():undefined;
        const result=await pipe.send({path:path+url.search,login,
          token:req.headers().authorization,team:req.headers()['x-sitefinder-workspace']});
        if(result.status>=400)console.log('Workspace fixture HTTP',path,result.status);
        return route.fulfill({...result,headers});
      }catch{console.error('Bridge failed',path);await route.abort()}
    });
    const p=await context.newPage();
    p.on('pageerror',()=>console.error('Browser error during',phase));
    await p.goto(app+'/workspace/');
    const button=name=>p.getByRole('button',{name,exact:true});
    for(const [i,account] of accounts.entries()){
      phase='login '+i;
      await p.getByLabel('Email').fill(account.email);
      await p.getByLabel('Password').fill(account.password);
      await button('Sign in').click();
      await p.getByText('Choose a workspace').waitFor();
      if(i<2)assert.equal(await button(teams[1-i]).count(),0);
      for(const t of i===2?[0,1]:[i]){
        phase='load '+i+':'+t;
        await button(teams[t]).click();
        await button(names[t]).click();
        await p.getByText(notes[t]).waitFor();
        assert.equal(await p.getByText(notes[1-t]).count(),0);
        await p.keyboard.press('Escape');
        phase='outage '+i+':'+t;
        await p.getByRole('searchbox').fill(names[t]);
        outage=true;
        await button('Refresh').click();
        await p.getByText(/Reconnecting to this workspace/).waitFor();
        assert.equal(await p.locator('table,[role=dialog]').count(),0);
        outage=false;
        await button(names[t]).waitFor();
        assert.equal(await p.getByRole('searchbox').inputValue(),names[t]);
        assert.equal(await button(names[1-t]).count(),0);
        phase='research '+i+':'+t;
        await button('Research').click();
        await p.getByText('No research results recorded in this workspace.').waitFor();
        await button('Switch workspace').click();
        console.log('PASS workspace, note, recovery, research:',i,t);
      }
      phase='logout '+i;
      await button('Sign out').click();
      await p.getByText('Signed out.').waitFor();
      assert.equal(await p.locator('table,[role=dialog]').count(),0);
    }
  }catch{
    console.error('Stopped in workspace',phase);
    throw Error('Workspace walkthrough failed');
  }finally{
    await browser.close();
    await pipe.close();
  }
}
