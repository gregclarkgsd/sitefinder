// Serve only built files and a disposable local process. No browser route
// continues to a network service. No browser credentials go into reports.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {stageURL} from './prepare.mjs';
import {visit} from './workspace-walkthrough.mjs';
import {bridge} from './verify-browser.mjs';

const origin='http://127.0.0.1:10000';
const auth=stageURL('ezkqrrufvstfvbtrdjao');
const dist=fileURLToPath(new URL('../../../mini-crm/dist/',import.meta.url));

async function verifyFirstMorning(context,accounts,mark){
  const teams=['Alder Finishes (synthetic)','Birch Roofing (synthetic)'];
  const names=['Alder Mill','Birch Hall'];
  for(const [i,account] of accounts.entries()){
    const p=await context.newPage();
    const width=i===2?390:1366;
    await p.setViewportSize({width,height:900});
    const button=name=>p.getByRole('button',{name,exact:true});
    const nav=async name=>{
      if(width<768)await button('Toggle navigation').click();
      await button(name).click();
      if(width<768)await p.getByRole('dialog').waitFor({state:'hidden'});
    };
    mark('first login '+i);
    await p.goto(origin+'/workspace/');
    await p.getByLabel('Email').fill(account.email);
    await p.getByLabel('Password').fill(account.password);
    await button('Sign in').click();
    for(const t of i===2?[1,0]:[i]){
      mark('first morning '+i+' '+t);
      await button(teams[t]).click();
      await button(names[t]).waitFor();
      await nav('Morning brief');
      const order=p.getByLabel('Morning order',{exact:true});
      const area=name=>p.getByRole('region',{name,exact:true});
      const due=area('Due and overdue');
      await due.waitFor();
      assert.equal(await order.inputValue(),'date');
      assert.match(await due.innerText(),/Task source unknown/);
      assert.ok(!(await p.locator('body').innerText()).includes(names[1-t]));
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(t){
        assert.match(await due.innerText(),/Birch Hall/);
        assert.match(await due.innerText(),/Overdue/);
        assert.ok(!(await area('Quotes without a review date').innerText()).includes(names[t]));
      }else assert.match(await area('New work').innerText(),/Alder Mill/);
      mark('personal order '+i+' '+t);
      await order.selectOption('discovery,tenders,tasks');
      assert.equal(await due.count(),0);
      await area('Tasks').waitFor();
      assert.match(await area('New work').innerText(),/1\. New work/);
      await button('Clear order').click();
      await due.waitFor();
      assert.equal(await order.inputValue(),'date');
      mark('task references '+i+' '+t);
      const list=due.getByRole('list',{name:'Dates in task list order'});
      assert.equal(await list.count(),0);
      await button('Check task dates').click();
      const input=due.getByLabel('Deadline and callback dates',{exact:true});
      assert.equal(await input.inputValue(),'');
      await input.fill('1/1/2026,window,CCS 42\n-,1/2/2026,CCS 42\n-,,CCS 600');
      await button('Check dates').click();
      await list.waitFor();
      assert.equal(await list.getByRole('button',{name:names[t]+' · CCS 42',exact:true}).count(),2);
      assert.equal(await list.getByText(/Same site on another row/).count(),2);
      assert.match(await list.innerText(),/No verified match/);
      assert.ok(!(await list.innerText()).includes(names[1-t]));
      await button('Overdue · 1').click();
      assert.equal(await list.getByRole('listitem').count(),1);
      assert.match(await list.innerText(),/Row 2 lists a callback on 1 Feb 2026/);
      await button('Compare rows · 2').click();
      const compare=list.getByRole('region',{name:'Other tasks for CCS 42'});
      assert.match(await compare.innerText(),/Check outcome.*1 Feb 2026/s);
      assert.doesNotMatch(await compare.innerText(),/600/);
      await button('All rows · 3').click();
      assert.equal(await compare.count(),0);
      assert.match(await list.innerText(),/Row 1 lists a callback window/);
      await button('Check callback · Row 2').click();
      const callback=list.getByRole('region',{name:'Callback check for row 2'});
      const owner=callback.getByLabel('Conversation owner');
      const calls=callback.getByLabel(/Calls since/);
      assert.equal(await owner.inputValue(),'unknown');
      await owner.selectOption('colleague');
      await calls.selectOption('attempt');
      assert.match(await callback.getByRole('status').innerText(),/voicemail.*colleague/);
      await owner.selectOption('pending');
      assert.equal(await calls.inputValue(),'unavailable');
      assert.match(await callback.getByRole('status').innerText(),/handover to be accepted/);
      await button('Close callback check · Row 2').click();
      console.log('PASS callback owner, missed call and handover reset',i,t,width);
      await list.getByRole('button',{name:names[t]+' · CCS 42',exact:true}).first().click();
      const detail=p.getByRole('dialog');
      await detail.waitFor();
      await detail.getByRole('region',{name:'Call preparation'}).waitFor();
      assert.ok((await detail.innerText()).includes(names[t]));
      assert.ok(!(await detail.innerText()).includes(names[1-t]));
      await p.keyboard.press('Escape');
      await detail.waitFor({state:'hidden'});
      assert.equal(await list.getByRole('listitem').count(),3);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log('PASS task reference, repeated site, unknown project and drawer',i,t,width);
      await order.selectOption('tasks,tenders,discovery');
      await nav('Switch workspace');
      console.log('PASS date overview, personal order and reset',i,t,width);
    }
    await button('Sign out').click();
    await p.getByText('Signed out.').waitFor();
    await p.close();
  }
}

export async function isolatedBrowser(node,accounts,firstMorning=false){
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME},args:['--disable-background-networking']});
  const pipe=bridge(node,accounts,firstMorning?'--first-morning':'--stage-browser');
  let phase='startup',offline=false,failed=false;
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(16000);
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',async route=>{
      const req=route.request(),address=new URL(req.url()),path=address.pathname;
      if(address.origin===origin && req.method()==='GET'){
        if(path==='/workspace/')return route.fulfill({path:dist+'index.html'});
        if(/^\/workspace\/assets\/[\w.-]+\.(js|css|woff2)$/.test(path))
          return route.fulfill({path:dist+path.slice(11)});
        if(offline && path==='/api/projects')return route.fulfill({status:503,json:{}});
      }else if(address.origin!==auth)return route.abort();
      const headers={'access-control-allow-origin':origin,'access-control-allow-headers':req.headers()['access-control-request-headers']||'*',
        'access-control-allow-methods':'GET, POST, OPTIONS','content-type':'application/json'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      try{
        const result=await pipe.send({path:path+address.search,pin:req.headers()['x-sitefinder-revision'],
          login:path==='/auth/v1/token'?req.postDataJSON():undefined,
          token:req.headers().authorization,team:req.headers()['x-sitefinder-workspace']});
        if(path.startsWith('/api/'))headers['x-sitefinder-revision']='a'.repeat(40);
        return route.fulfill({...result,headers});
      }catch{
        failed=true;
        await route.abort();
      }
    });
    if(firstMorning)await verifyFirstMorning(context,accounts,name=>{phase=name});
    else await visit(context,accounts,{origin,history:true,catchup:true,files:true,profiles:true,
      renderRevision:'a'.repeat(40),interrupt:value=>{offline=value},mark:name=>{phase=name}});
    if(failed)throw Error();
  }catch(error){
    const line=error.stack?.match(/(?:workspace-walkthrough|isolated-browser)\.mjs:(\d+)/)?.[1];
    console.error('Isolated browser stopped during',phase,'at line',line??'unknown');
    throw Error('Isolated browser failed');
  }finally{
    try{await browser.close()}finally{await pipe.close()}
  }
}
