// One isolated browser connection; leave the operator's subscription running
// as a positive control while membership changes under an open drawer.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {matchesProfileMode} from './profile-checks.mjs';
import {base as renderOrigin,verifyTarget} from './render.mjs';

export async function duringOutage({url,base:local,viewer,removedIndex,exercise,mark,checkRevision,profiles=false,key,viewerToken}) {
  assert.match(local,/^http:\/\/127\.0\.0\.1:\d+$/);
  const base=checkRevision?renderOrigin:local;
  const pin=async()=>assert.equal(await verifyTarget({url,key,revision:checkRevision,files:true,profiles}),true);
  if(checkRevision)await pin();
  mark('viewer browser startup');
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  let page,blocked=false,active,ready=0,failed=false;
  const button=name=>page.getByRole('button',{name,exact:true});
  const teams=['Alder Finishes (synthetic)','Birch Roofing (synthetic)'];
  const jobs=['Alder Mill','Birch Hall'], notes=['Alder review','Birch review'];
  const kept=1-removedIndex;
  async function checkViewer(i,allowed){
    const team=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'][i];
    const rpc={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_projects',arguments:{limit:5}}};
    for(const path of ['/api/workspace/file','/api/projects/42','/mcp']){
      const mcp=path==='/mcp';
      const res=await fetch(renderOrigin+path,{
        redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+viewerToken,'X-SiteFinder-Workspace':team,
          ...(mcp?{'Content-Type':'application/json',Accept:'application/json, text/event-stream'}:{})},
        ...(mcp?{method:'POST',body:JSON.stringify(rpc)}:{})
      });
      assert.equal(res.status,allowed?200:403);
      const content=await res.text();
      if(!allowed){
        assert.doesNotMatch(content,/Alder|Birch|Synthetic (alpha|beta)/i);
        continue;
      }
      const data=JSON.parse(content);
      if(mcp)assert.deepEqual(JSON.parse(data.result.content[0].text).projects.map(p=>p.project_name),[jobs[i]]);
      else if(path.endsWith('/file'))assert.equal(data.text,'Synthetic '+['alpha','beta'][i]);
      else assert.equal(data.Name,jobs[i]);
    }
  }
  async function waitReady(previous){
    for(let i=0;i<200 && ready<=previous;i++)await delay(100);
    assert.ok(ready>previous);
  }
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(20000);
    await context.routeWebSocket('**/*',socket=>{
      const target=new URL(socket.url());
      if(blocked||target.origin!==url.replace('https:','wss:')||
          target.pathname!=='/realtime/v1/websocket')return socket.close();
      const upstream=socket.connectToServer();
      active={socket,upstream};
      upstream.onMessage(data=>{
        if(typeof data==='string'){
          const frame=JSON.parse(data);
          const event=Array.isArray(frame)?frame[3]:frame.event;
          const body=Array.isArray(frame)?frame[4]:frame.payload;
          if(event==='system' && body?.extension==='postgres_changes' && body.status==='ok')ready++;
        }
        socket.send(data);
      });
    });
    await context.route('**/*',route=>{
      const req=route.request(),{origin,pathname}=new URL(req.url());
      const get=req.method()==='GET';
      if(checkRevision && origin===base && get && pathname==='/workspace/config'){
        return route.fetch({maxRedirects:0}).then(async response=>{
          const c=await response.json();
          if(!response.ok() || !matchesProfileMode(c,profiles) || c.url!==url || c.key!==key || c.stagingRevision!==checkRevision ||
              !c.stagingCatchup || !c.syntheticFile || c.temporaryConnections!==false)return route.abort();
          return route.fulfill({response});
        }).catch(()=>route.abort());
      }
      if(origin===base && get && (pathname.startsWith('/workspace/') ||
          /^\/api\/(projects(\/42)?|workspace\/(access|notes\/42))$/.test(pathname)))return route.continue();
      if(origin===url && ((get && pathname==='/rest/v1/tenants') ||
          (req.method()==='POST' && ['/auth/v1/token','/auth/v1/logout'].includes(pathname))))return route.continue();
      return route.abort();
    });
    page=await context.newPage();
    page.on('pageerror',()=>{failed=true});
    await page.goto(base+'/workspace/');
    if(checkRevision){
      await page.getByText('Staging · Read-only · '+checkRevision.slice(0,7),{exact:true}).waitFor();
      mark('deployed viewer before removal');
      for(const i of [0,1])await checkViewer(i,true);
    }
    mark('viewer browser login');
    await page.getByLabel('Email').fill(viewer.email);
    await page.getByLabel('Password').fill(viewer.password);
    await button('Sign in').click();
    await button(teams[removedIndex]).click();
    mark('viewer initial changefeed');
    await waitReady(0);
    await button(jobs[removedIndex]).click();
    await page.getByText(notes[removedIndex],{exact:true}).waitFor();
    mark('viewer socket interrupted with drawer open');
    blocked=true;
    await Promise.all([active.socket.close({code:4001}),active.upstream.close({code:4001})]);
    assert.ok(await page.getByRole('dialog').isVisible());
    await exercise();
    mark('viewer changefeed recovery');
    const before=ready;
    const denied=page.waitForResponse(r=>r.url()===base+'/api/workspace/access' && r.status()===403);
    blocked=false;
    await Promise.all([waitReady(before),denied]);
    mark('viewer drawer cleared');
    await page.getByText(/Your previous workspace is no longer available/).waitFor();
    assert.equal(await button(teams[removedIndex]).count(),0);
    assert.equal(await page.locator('table,[role=dialog]').count(),0);
    await button(teams[kept]).click();
    await button(jobs[kept]).click();
    await page.getByText(notes[kept],{exact:true}).waitFor();
    const visible=await page.locator('body').innerText();
    assert.ok(!visible.includes(jobs[removedIndex]) && !visible.includes(notes[removedIndex]));
    assert.ok(!failed);
    console.log('PASS browser socket restored, revoked drawer closed, still accessible:',jobs[kept]);
    if(checkRevision){
      mark('deployed viewer after removal');
      await checkViewer(removedIndex,false);
      await checkViewer(kept,true);
      await pin();
      console.log('PASS pinned Render file, project and MCP after revocation:',jobs[kept]);
    }
  }finally{
    try{
      if(page){
        if(await page.getByRole('dialog').count())await page.keyboard.press('Escape');
        if(await button('Sign out').isVisible()){
          await button('Sign out').click();
          await page.getByText('Signed out.').waitFor();
        }
      }
    }finally{await browser.close()}
  }
}
