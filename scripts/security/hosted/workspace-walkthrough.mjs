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

export async function walkWorkspace(node,accounts,buyers=false,imported=false,sameNames=false,fallbackAssets=null){
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  const pipe=bridge(node,accounts,'--workspace',!!fallbackAssets);
  let phase='start',outage=false;
  const reviewTime=Date.now();
  const pinned='a'.repeat(40);
  let switchMode='', badPin=false, switched=0;
  try{
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(8000);
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      const path=url.pathname;
      if(url.origin===app){
        if(fallbackAssets && (path==='/workspace/' || path.startsWith('/workspace/assets/'))) {
          const file=path==='/workspace/'?'index.html':path.slice(11);
          if(!fallbackAssets.has(file))return route.abort();
          const contentType=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':
            file.endsWith('.woff2')?'font/woff2':'text/html';
          return route.fulfill({body:fallbackAssets.get(file),contentType});
        }
        if(path==='/workspace/')return route.fulfill({path:dist+'index.html'});
        if(/^\/workspace\/assets\/[\w.-]+\.(js|css|woff2)$/.test(path))
          return route.fulfill({path:dist+path.slice(11)});
        if(path==='/workspace/config')return route.fulfill({json:{
          url:authOrigin(),key:'sb_publishable_fixture',stagingRevision:switchMode?pinned:undefined}});
        if(!path.startsWith('/api/'))return route.abort();
        if(outage===true&&path==='/api/projects')return route.fulfill({status:503,json:{}});
      }else if(url.origin!==authOrigin())return route.abort();
      const headers={'access-control-allow-origin':app,'access-control-allow-headers':'*',
        'access-control-allow-methods':'POST, GET, OPTIONS','content-type':'application/json'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,
        'access-control-allow-headers':req.headers()['access-control-request-headers']||'*'}});
      const started=performance.now();
      try{
        const login=path==='/auth/v1/token'?req.postDataJSON():undefined;
        const edit=['/api/workspace/notes/42','/api/workspace/my-views'].includes(path)&&req.method()==='PUT'?req.postDataJSON():undefined;
        const result=await pipe.send({path:path+url.search,login,edit,
          token:req.headers().authorization,team:req.headers()['x-sitefinder-workspace']});
        const elapsed=Math.round(performance.now()-started);
        if(elapsed>=2000 || path==='/api/workspace/notes/42')
          console.log('CHECK fixture',req.method(),path,result.status,elapsed,'ms');
        if(imported)return route.fulfill({...result,headers});
        if(outage==='partial-list' && path==='/api/projects' && result.status===200){
          const feed=JSON.parse(result.body);
          assert.ok(feed.projects.length>0);
          feed.projects.pop();
          result.body=JSON.stringify(feed);
        }
        const yardDetails={MainContractor:'Example Build',MainContractorId:27,LaId:'Camden',
          Client:'Example Client',ClientId:10,SiteStartDate:'2020-01-01',SiteEndDate:'2099-01-01'};
        if(buyers && path==='/api/projects' && result.status===200){
          const feed=JSON.parse(result.body);
          // Local browser-only controls: give the two yards a usable programme.
          for(const project of feed.projects)if(['43','44'].includes(project.Id))
            Object.assign(project,yardDetails);
          result.body=JSON.stringify(feed);
        }
        if(buyers && /^\/api\/projects\/4[34]$/.test(path) && result.status===200){
          const detail=JSON.parse(result.body);
          Object.assign(detail,yardDetails);
          if(outage==='contractor')detail.MainContractor='New Contractor';
          if(outage==='client')detail.ClientId=11;
          if(outage==='programme')detail.SiteEndDate='2098-12-31';
          if(outage==='opt-out')detail.Contact={group:'review',label:'Do not contact'};
          if(outage==='award'||outage==='quote'){
            const quote=outage==='quote';
            detail.Package={stage:'Live',trade:'Fit out',stage_source:'Award notice',
              awarded_to:quote?'Example Build':'New Contractor',check_contractor:!quote,
              ...(quote?{quote_status:'Pricing',priced_for:'Example Build',quote_source:'Tender board'}:{})};
            if(quote)detail.Contact.quoteReview={at:null,source:'package'};
          }
          result.body=JSON.stringify(detail);
        }
        if((outage==='packages' || outage==='viewer-role') && path==='/api/projects' && result.status===200){
          const feed=JSON.parse(result.body);
          if(outage==='packages') for(const project of feed.projects)delete project.Package;
          else feed.role='viewer';
          result.body=JSON.stringify(feed);
        }
        if(outage==='history' && path==='/api/projects' && result.status===200){
          const feed=JSON.parse(result.body);
          for(const project of feed.projects)delete project.Contact;
          result.body=JSON.stringify(feed);
        }
        if(outage==='bounce' && (path==='/api/projects' || path==='/api/projects/42') && result.status===200){
          const data=JSON.parse(result.body);
          for(const row of data.projects ?? [data])row.Contact={
            group:'review',label:'Do not contact',bounceReview:true,contacted:true,
            last:{label:'Email sent',at:new Date(reviewTime-2*86400000).toISOString()},
          };
          result.body=JSON.stringify(data);
        }
        if(outage==='actions' && (path==='/api/projects' || path==='/api/projects/42') && result.status===200){
          const resultData=JSON.parse(result.body);
          for(const job of resultData.projects ?? [resultData])job.Contact={
            group:'contacted',label:'Email sent',
            next:{label:'Review follow-up',at:new Date(reviewTime-2*86400000).toISOString()},
            additionalAction:{label:'Team action',at:new Date(reviewTime-86400000).toISOString()},
          };
          result.body=JSON.stringify(resultData);
        }
        if(outage==='bad-arrival' && (path==='/api/projects'||path==='/api/projects/42') && result.status===200){
          const data=JSON.parse(result.body);
          for(const row of data.projects ?? [data]){
            row.FirstSeenAt='2026-02-29';
            delete row.DiscoveredAfterBaseline;
          }
          result.body=JSON.stringify(data);
        }
        if((outage==='older-job'||outage==='unknown-update') &&
            (path==='/api/projects' || path==='/api/projects/42') && result.status===200){
          const feed=JSON.parse(result.body);
          for(const row of feed.projects ?? [feed]){
            row.FirstSeenAt=new Date(reviewTime-40*86400000).toISOString();
            row.DiscoveredAfterBaseline=false;
            if(outage==='unknown-update') delete row.LastChangedAt;
            else {
              row.LastChangedAt=new Date(reviewTime-2*86400000).toISOString();
              row.LastChangeEvidence={at:row.LastChangedAt,kinds:row.Name===names[0]?['contractor']:['programme']};
            }
          }
          result.body=JSON.stringify(feed);
        }
        if(result.status>=400)console.log('Workspace fixture HTTP',path,result.status);
        if(switchMode && url.origin===app){
          if(req.headers()['x-sitefinder-revision']!==pinned)badPin=true;
          if(path==='/api/workspace/notes/42' && result.status===200){
            switched++;
            if(switchMode==='deploy')return route.fulfill({status:409,json:{},
              headers:{...headers,'x-sitefinder-revision':'b'.repeat(40)}});
            // A previous server returns a successful note but no header.
          }else headers['x-sitefinder-revision']=pinned;
        }
        return route.fulfill({...result,headers});
      }catch(error){
        console.error('Bridge failed',path,Math.round(performance.now()-started),'ms',
          error?.message==='Fixture timeout'?'fixture timeout':'request failed');
        await route.abort();
      }
    });
    if(sameNames)return await verifyChoices(context,accounts,v=>{phase=v});
    if(fallbackAssets) {
      const {openOldViews}=await import('./local-view-rollback.mjs');
      return await openOldViews(context,accounts,app,teams,names,v=>{phase=v});
    }
    if(imported)return await verifyImports(context,accounts,v=>{phase=v});
    if(!buyers)await verifyPrivateViews(context,accounts,v=>{phase=v});
    await visit(context,accounts,{buyers,interrupt:v=>{outage=v},mark:v=>{phase=v}});
    if(!buyers){
      outage=false;
      for(const [user,team] of [[0,0],[1,1],[2,0],[2,1]]){
        switchMode=user===2?'rollback':'deploy';
        phase=switchMode+' during note read '+user+':'+team;
        const page=await context.newPage();
        const click=name=>page.getByRole('button',{name,exact:true}).click();
        await page.goto(app+'/workspace/');
        await page.getByLabel('Email').fill(accounts[user].email);
        await page.getByLabel('Password').fill(accounts[user].password);
        await click('Sign in');
        await page.getByText('Choose a workspace').waitFor({timeout:26000});
        await click(teams[team]);
        await click(names[team]);
        await page.getByRole('alert').filter({hasText:'SiteFinder changed version'}).waitFor();
        assert.equal(await page.locator('table,[role=dialog],input').count(),0);
        assert.doesNotMatch(await page.locator('body').innerText(),/Alder|Birch|could not be confirmed/);
        await click('Reload SiteFinder');
        await page.getByLabel('Email').waitFor();
        await page.close();
        console.log('PASS',phase);
      }
      assert.equal(switched,4);
      assert.equal(badPin,false);
    }
  }catch(error){
    console.error('Stopped in workspace',phase,error?.name==='TimeoutError'?'timeout':'check failed');
    throw Error('Workspace walkthrough failed');
  }finally{
    await browser.close();
    await pipe.close();
  }
  // Browser routes above intercept all requests; Auth only runs inside Docker.
  function authOrigin(){return switchMode?'https://ezkqrrufvstfvbtrdjao.supabase.co':project}
}

async function verifyImports(context,accounts,mark){
  const titles=['Baseline','Birch House'],labels=['Project type','Project name'];
  const types=['Education','Health & care'],published=['29 Feb 2024','5 Mar 2024'];
  for(const [i,t] of [[0,0],[1,1],[2,0],[2,1]]){
    const p=await context.newPage();
    const button=name=>p.getByRole('button',{name,exact:true});
    const step=name=>mark('import '+i+':'+t+' '+name);
    step('login');
    await p.goto(app+'/workspace/');
    await p.getByLabel('Email').fill(accounts[i].email);
    await p.getByLabel('Password').fill(accounts[i].password);
    await button('Sign in').click();
    await p.getByText('Choose a workspace').waitFor({timeout:26000});
    await button(teams[t]).click();
    step('project');
    await button(titles[t]).waitFor();
    assert.equal(await button(titles[1-t]).count(),0);
    step('project type');
    const type=p.getByRole('combobox',{name:'Project type',exact:true});
    assert.ok(!(await type.innerText()).includes(types[1-t]));
    await type.selectOption(types[t]);
    assert.equal(await p.locator('tbody tr').count(),1);
    await button(titles[t]).waitFor();
    await button('Reset').click();
    step('contractor check');
    await p.getByLabel('Main contract',{exact:true}).selectOption('check');
    assert.equal(await button(titles[t]).count(),t?0:1);
    assert.equal((await p.locator('tbody').innerText()).includes('Contractor listing changed'),!t);
    await button('Reset').click();
    step('brief');
    await button('Morning brief').click();
    const backlog=p.getByRole('region',{name:'Register catch-up'});
    await backlog.locator('summary').click();
    const changes=await backlog.locator('details').innerText();
    const reason=(t?'Project name · ':'')+'Project type · Publication date';
    assert.ok(changes.includes(titles[t]) && changes.includes(reason));
    assert.equal(changes.includes('Contractor listing changed'),!t);
    assert.ok(!changes.includes(titles[1-t]) && !changes.includes('Main contractor listing'));
    step('filter');
    await button('Updated in 30 days · 1').click();
    await p.locator('tbody').getByText(reason,{exact:true}).waitFor();
    assert.equal(await p.locator('tbody tr').count(),1);
    step('drawer');
    await button(titles[t]).click();
    const panel=p.getByRole('dialog');
    await panel.getByText('Latest listing change',{exact:true}).waitFor();
    const detail=await panel.innerText();
    const field=label=>panel.locator('dt').getByText(label,{exact:true}).locator('..').locator('dd').innerText();
    assert.equal(await field('Source publication'),published[t]);
    assert.equal(await field('Project type'),types[t]);
    assert.notEqual(await field('First seen'),published[t]);
    assert.ok(detail.includes(labels[t]) && !detail.includes(titles[1-t]));
    if(!t){
      const pkg=await panel.getByRole('region',{name:'Package review'}).innerText();
      assert.match(pkg,/Contractor listing changed.*No main award is recorded/s);
      assert.match(pkg,/Alder Build.*No award recorded.*Sent to Alder Build/s);
      assert.match(await field('Contractor listing last changed'),/Observed at import/);
      assert.doesNotMatch(pkg,/winning contractor|award differs/i);
    } else assert.doesNotMatch(detail,/Contractor listing (?:last )?changed|Casey Example|Alder Build/);
    assert.match(detail,/target sectors and shortlist criteria/);
    await p.keyboard.press('Escape');
    step('logout');
    await button('Sign out').click();
    await p.getByText('Signed out.').waitFor();
    await p.close();
    console.log('PASS same-name contractor change retained across later update in brief, register and detail',i,t);
  }
}

// The disconnected local API is the only fixture with personal view writes.
async function verifyPrivateViews(context,accounts,mark){
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const draft=p=>p.getByLabel('View name',{exact:true});
  const save=p=>button(p,'Save for next sign-in');
  const login=async (i,t,width=1366)=>{
    const p=await context.newPage();
    await p.setViewportSize({width,height:940});
    await p.goto(app+'/workspace/');
    await p.getByLabel('Email').fill(accounts[i].email);
    await p.getByLabel('Password').fill(accounts[i].password);
    await button(p,'Sign in').click();
    await p.getByText('Choose a workspace').waitFor({timeout:26000});
    await button(p,teams[t]).click();
    await button(p,names[t]).waitFor();
    await button(p,'My views').click();
    await draft(p).waitFor();
    return p;
  };
  const logout=async p=>{
    if(p.viewportSize().width<768)await button(p,'Toggle navigation').click();
    await button(p,'Sign out').click();
    await p.getByText('Signed out.').waitFor();
    assert.equal(await p.getByRole('region',{name:'Private views'}).count(),0);
    await p.close();
  };
  for(const t of [0,1]){
    const name='Priority '+t;
    const kept=p=>button(p,'Open private view '+name);
    mark('private view selection '+t);
    const first=await login(t,t);
    const second=await login(t,t);
    await draft(second).fill('Older selection');
    await save(second).click({trial:true});
    assert.equal(await first.getByRole('button',{name:/Open private view/}).count(),0);
    await first.getByLabel('Main contract',{exact:true}).selectOption(t?'check':'Tender');
    await button(first,'Trade start').click();
    await button(first,'First seen').first().click();
    await button(first,'Yesterday').click();
    const order=p=>p.locator('th').filter({has:button(p,'Trade start')}).getAttribute('aria-sort');
    const direction=await order(first);
    assert.ok(['ascending','descending'].includes(direction));
    await draft(first).fill(name);
    mark('keep private filters '+t);
    await save(first).click();
    await kept(first).waitFor();
    mark('reject concurrent private views '+t);
    await save(second).click();
    await second.getByText(/Another session changed/).waitFor();
    mark('reload private views '+t);
    await button(second,'Reload private views').click();
    await kept(second).waitFor();
    assert.equal(await button(second,'Open private view Older selection').count(),0);
    mark('exit first private views session '+t);
    await logout(first);
    mark('exit second private views session '+t);
    await logout(second);
    mark('viewer cannot read private filters '+t);
    const viewer=await login(2,t);
    assert.equal(await save(viewer).count(),0);
    assert.equal(await kept(viewer).count(),0);
    await logout(viewer);
    mark('reopen private filters after sign-in '+t);
    const fresh=await login(t,t,390);
    mark('reapply private filters '+t);
    await kept(fresh).click();
    assert.equal(await button(fresh,'Yesterday').getAttribute('aria-pressed'),'true');
    await fresh.getByText(/Updates each UK day/).waitFor();
    assert.equal(await fresh.getByLabel('Main contract',{exact:true}).inputValue(),t?'check':'Tender');
    assert.equal(await order(fresh),direction);
    await button(fresh,'My views').click();
    mark('remove private view '+t);
    await button(fresh,'Remove private view '+name).click();
    await button(fresh,'Cancel').click();
    await button(fresh,'Remove private view '+name).click();
    await button(fresh,'Confirm removal').click();
    await kept(fresh).waitFor({state:'hidden'});
    assert.equal(await button(fresh,'Reload private views').count(),0);
    mark('exit mobile session '+t);
    await logout(fresh);
    console.log('PASS private view across sessions, stale tab, role boundary, phone restore and removal',t);
  }
}

// Only the isolated local database has this pair of identical company names.
async function verifyChoices(context,accounts,mark){
  const codes=['alder-test','birch-test'];
  for(const [i,width] of [[0,1366],[1,390],[2,390],[2,1366]]){
    const p=await context.newPage();
    await p.setViewportSize({width,height:880});
    const button=name=>p.getByRole('button',{name,exact:true});
    mark('identical names sign-in '+i+' '+width);
    await p.goto(app+'/workspace/');
    await p.getByLabel('Email').fill(accounts[i].email);
    await p.getByLabel('Password').fill(accounts[i].password);
    await button('Sign in').click();
    for(const t of i===2?[1,0]:[i]){
      mark('identical names picker '+i+' '+t);
      await p.getByText('Choose a workspace').waitFor({timeout:26000});
      const viewer=i===2;
      const text=await p.locator('body').innerText();
      assert.equal(text.includes('Some workspaces share a name'),viewer);
      assert.equal(text.includes(codes[1-t]),viewer);
      assert.doesNotMatch(text,/Alder Mill|Birch Hall|Alder review|Birch review/);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await button(viewer?'Example Build Workspace code · '+codes[t]:'Example Build').click();
      mark('identical names project '+i+' '+t);
      await button(names[t]).waitFor({timeout:26000});
      assert.equal(await button(names[1-t]).count(),0);
      assert.equal((await p.locator('main').innerText()).includes(codes[t]),viewer);
      assert.ok(!(await p.locator('body').innerText()).includes(codes[1-t]));
      await button(names[t]).click();
      mark('identical names note '+i+' '+t);
      await p.getByText(notes[t],{exact:true}).waitFor({timeout:16000});
      assert.equal(await p.getByText(notes[1-t]).count(),0);
      assert.equal(await button('Edit note').count(),viewer?0:1);
      await p.keyboard.press('Escape');
      if(width<768)await button('Toggle navigation').click();
      await button('Switch workspace').click();
      console.log('PASS distinct selection and private note',i,t,width);
    }
    await button('Sign out').click({timeout:26000});
    await p.getByText('Signed out.').waitFor();
    await p.close();
  }
}

export async function visit(context,accounts,{interrupt,mark,origin=app,files=false,history=true,renderRevision,profiles=false,catchup=false,buyers=false,updates=false}){
    const p=await context.newPage();
    let failed=false;
    p.on('pageerror',()=>{failed=true;});
    if (origin===app) p.on('request',request=>{
      if (/Private(?:Tender|Buyer|Supply)Fixture/.test(request.url()+(request.postData() ?? ''))) failed=true;
    });
    await p.goto(origin+'/workspace/');
    const button=name=>p.getByRole('button',{name,exact:true});
    for(const [i,account] of accounts.entries()){
      mark('login '+i);
      if(renderRevision){
        assert.equal(p.url(),origin+'/workspace/');
        await p.getByText('Staging · Read-only · '+renderRevision.slice(0,7),{exact:true}).waitFor();
      }
      await p.getByLabel('Email').fill(account.email);
      await p.getByLabel('Password').fill(account.password);
      mark('submit login '+i);
      await button('Sign in').click();
      mark('workspace selection after login '+i);
      // Local sign-in can require multiple 12s bridge requests on cold Docker.
      await p.getByText('Choose a workspace').waitFor(origin===app ? {timeout:26000} : {});
      if(i<2)assert.equal(await button(teams[1-i]).count(),0);
      for(const t of i===2?[0,1]:[i]){
        mark('load '+i+':'+t);
        await button(teams[t]).click();
        if(profiles){
          mark('staging team profile '+i+':'+t);
          await button('Morning brief').click();
          assert.equal(await p.getByLabel('Morning order',{exact:true}).inputValue(),
            t?'discovery,tenders,tasks':'tasks,tenders,discovery');
          await p.getByText('Team focus',{exact:true}).click();
          const focus=await p.locator('details').filter({hasText:'Team focus'}).innerText();
          assert.match(focus,t?/Roofing · Buyer, Project manager/:/Decorating · Commercial manager, Estimator/);
          assert.match(focus,t?/CRM · Not configured.*Mail · Not configured/:/CRM · External.*Mail · External/);
          assert.match(focus,t?/Reviewer · Account owner/:/Reviewer · Commercial team/);
          assert.doesNotMatch(focus,t?/Decorating|private minimum/:/Roofing|Watch only/);
          assert.equal(await button('Team settings').count(),i===2?0:1);
          await p.locator('nav').getByRole('button',{name:'Shortlist',exact:true}).click();
          const picker=p.getByLabel('Use team shortlist');
          assert.match(await picker.innerText(),t?/Roof packages/:/Finishing work/);
          assert.doesNotMatch(await picker.innerText(),t?/Finishing work/:/Roof packages/);
          await button('Projects').click();
          console.log('PASS isolated team preferences',i,t);
        }
        if(buyers){
          mark('shared buyer drawer '+i+':'+t);
          const yard = id => ['Alder','Birch'][t]+' Yard '+id;
          const held=yard(43+t), fresh=yard(44-t);
          const table=p.locator('tbody');
          await table.getByText('Check other job',{exact:true}).waitFor();
          assert.doesNotMatch(await table.innerText(), t ? /Alder|Yard 45/ : /Birch|Yard 45/);
          mark('shared buyer review filters '+i+':'+t);
          await p.getByRole('button',{name:/^Needs review/}).click();
          const holds=p.getByRole('group',{name:'Contact holds'});
          await holds.getByRole('button',{name:'Do not contact · 0'}).click();
          await p.getByText(/No matching projects/).waitFor();
          await holds.getByRole('button',{name:'Check other job · 1'}).click();
          await button(held).waitFor();
          assert.equal(await button(fresh).count(),0);
          const drawer=p.getByRole('dialog');
          const prep=drawer.getByRole('region',{name:'Call preparation'});
          const checked=drawer.getByText(/Site details checked/);
          const stale=drawer.getByText(/Workspace updates available/);
          const unavailable=drawer.getByText(/Additional site details unavailable|Site details not checked|Site details changed|import didn’t confirm|Site contact hidden/);
          for(let attempt=0;attempt<2;attempt++){
            mark('held project detail '+i+':'+t);
            await button(held).click();
            await checked.or(stale).or(unavailable).first().waitFor();
            if(!await stale.isVisible())break;
            console.log('CHECK refresh notification while opening shared buyer',i,t);
            assert.equal(await button('Preview package enquiry').count(),0);
            assert.equal(await drawer.getByRole('region',{name:'Find correspondence'}).count(),0);
            await p.keyboard.press('Escape');
            await drawer.waitFor({state:'hidden'});
            await button(held).waitFor();
            assert.equal(await button(fresh).count(),0);
          }
          mark('held project evidence '+i+':'+t);
          assert.ok(await checked.isVisible());
          await drawer.getByText(/The same address appears on another job/).waitFor();
          await drawer.getByText(/any promised callback before following up/).waitFor();
          await prep.getByText(/other job with its owner/).waitFor();
          await prep.getByText('Questions for your team').click();
          await prep.getByText(/Who owns the other conversation/).waitFor();
          assert.equal(await prep.locator('details li').count(),1);
          const lookup=drawer.getByRole('region',{name:'Find correspondence'});
          await lookup.getByText('CCS '+(43+t),{exact:true}).waitFor();
          if(origin===app){
            await lookup.getByText(/No verified email link/).waitFor();
            assert.equal(await lookup.getByRole('button').count(),1);
            assert.ok(await lookup.getByRole('button',{name:'Copy project reference'}).isVisible());
            assert.doesNotMatch(await lookup.innerText(),/Offline example|Estimating inbox/);
            mark('other jobs on a held site '+i+':'+t);
            const summary=drawer.getByText('Other contractor projects · 1',{exact:true});
            await summary.click();
            const jobs=await summary.locator('..').innerText();
            assert.ok(jobs.includes(fresh) && jobs.includes('CCS '+(44-t)) && !jobs.includes(held));
            assert.match(jobs,/First seen/);
            assert.doesNotMatch(jobs,/Yard 45|[A-Za-z]+@/);
          }
          assert.equal(await lookup.getByRole('link').count(),0);
          assert.equal(await button('Preview package enquiry').count(),0);
          assert.doesNotMatch(await drawer.innerText(),/joint-buyer-v1|@example\.test|Yard 45/);
          await p.keyboard.press('Escape');
          await drawer.waitFor({state:'hidden'});
          await button('Reset').click();
          if(origin===app){
            mark('new opt-out on open '+i+':'+t);
            await button(fresh).click();
            if(t) {
              await drawer.getByText('Personal email is disabled for this team.',{exact:true}).waitFor();
              assert.equal(await button('Preview package enquiry').count(),0);
            } else {
              await button('Preview package enquiry').click();
              const enquiry=drawer.getByRole('region',{name:'Package enquiry'});
              await enquiry.getByText(/No recipient selected/).waitFor();
              await enquiry.getByLabel('Trade or package').fill('Decorating');
              await enquiry.getByText(/Could you point me/).waitFor();
              assert.equal(await enquiry.getByRole('button').count(),1);
              await button('Hide preview').click();
            }
            for(const action of ['Check new email','Copy address','Copy draft'])
              assert.equal(await button(action).count(),0);
            assert.equal(await drawer.locator('a[href^="mailto:"]').count(),0);
            assert.doesNotMatch(await drawer.innerText(),/greenbank\.example\.test|alder\.example\.test/);
            console.log('PASS no private mail handoff in signed-in fixture',i,t);
            assert.doesNotMatch(await prep.innerText(),/other job with its owner/);
            const summary=drawer.getByText('Other contractor projects · 1',{exact:true});
            await summary.click();
            const jobs=await summary.locator('..').innerText();
            assert.ok(jobs.includes(held) && !jobs.includes(fresh));
            assert.match(jobs,/Needs review/);
            assert.match(jobs,/Check other job/);
            console.log('PASS scoped contractor projects and contact holds',i,t);
            if(!t){
              mark('opt-out between initial detail and enquiry preview '+i+':'+t);
              interrupt('opt-out');
              await button('Preview package enquiry').click();
              await drawer.getByText('Do not contact',{exact:true}).waitFor();
              assert.equal(await drawer.getByRole('region',{name:'Package enquiry'}).count(),0);
              assert.doesNotMatch(await drawer.innerText(),/Could you point me|Check new email|Copy draft|Copy address/);
              interrupt(false);
              console.log('PASS intervening opt-out withdraws draft before display',i,t);
            }
            await p.keyboard.press('Escape');
            await drawer.waitFor({state:'hidden'});
            for(const change of ['opt-out','award','quote','contractor','client','programme']){
              mark('changed '+change+' on open '+i+':'+t);
              interrupt(change);
              await button(fresh).click();
              const warning=change==='opt-out'?/Contact history changed/:
                ['client','programme'].includes(change)?/Client, site or programme changed/:/Contractor or package details changed/;
              await drawer.getByText(warning).waitFor();
              assert.equal(await prep.count(),0);
              assert.equal(await button('Compare callback dates').count(),0);
              assert.equal(await drawer.getByRole('button',{name:'Copy project reference'}).count(),0);
              if(change==='client'||change==='programme'){
                await drawer.getByText(/Site contact hidden/).waitFor();
                assert.doesNotMatch(await drawer.innerText(),change==='client'?/Example Client/:/2099/);
              }
              if(change==='opt-out') await drawer.getByText('Do not contact',{exact:true}).waitFor();
              if(change==='award') {
                await drawer.getByText('Buyer research · Recheck buyer').waitFor();
                assert.equal(await drawer.getByRole('region',{name:'Main award research'}).count(),0);
                console.log('PASS award change requires refresh before company research',i,t);
              }
              if(change==='quote') await drawer.getByText(/Pricing for Example Build/).waitFor();
              if(change==='contractor'){
                await drawer.getByText(/Site contact hidden/).waitFor();
                await drawer.getByText('Changed · refresh to confirm').waitFor();
                assert.doesNotMatch(await drawer.innerText(),/Example Build|New Contractor/);
              }
              assert.equal(await button('Preview package enquiry').count(),0);
              assert.equal(await drawer.getByText(/Other contractor projects/).count(),0);
              interrupt(false);
              await p.keyboard.press('Escape');
              await drawer.waitFor({state:'hidden'});
            }
          }
          mark('shared buyer shortlist '+i+':'+t);
          await button('Shortlist').click();
          await p.getByLabel('Shortlist period').selectOption('7');
          await button(fresh).waitFor();
          assert.equal(await button(held).count(),0);
          assert.equal(await button('Remove priority 1').count(),0);
          if(origin===app){
            const settings=p.getByLabel('Agent shortlist settings');
            assert.equal(await settings.count(),0);
            await p.getByLabel('Priority Location').selectOption('Camden');
            await button('Add priority').click();
            await table.getByText('Priority #1',{exact:true}).waitFor();
            await p.getByText('Use these priorities with my agent',{exact:true}).click();
            assert.deepEqual(JSON.parse(await settings.inputValue()),{
              expected_workspace_id:'20000000-0000-4000-8000-00000000000'+(t+1),
              new_since:'7',priorities:[{location:'Camden'}],
            });
            mark('shared buyer scored view '+i+':'+t);
            const picker=p.getByLabel('Use team shortlist');
            assert.doesNotMatch(await picker.innerText(),t?/West locations/:/East locations/);
            await picker.selectOption(t?'East locations':'West locations');
            await table.getByText(t?'11 pts · #1 +8 · #2 +3':'7 pts · #1 +2 · #2 +5',{exact:true}).waitFor();
            await p.getByText('Use these priorities with my agent',{exact:true}).click();
            assert.deepEqual(JSON.parse(await settings.inputValue()),{
              expected_workspace_id:'20000000-0000-4000-8000-00000000000'+(t+1),
              new_since:'7',priorities:[{location:'Camden',points:t?8:2},{client_id:'10',points:t?3:5}],
            });
            mark('shared shortlist proposal '+i+':'+t);
            const propose=p.getByText('Propose a team shortlist',{exact:true});
            const output=p.getByLabel('Team shortlist proposal',{exact:true});
            if(i!==2){
              await propose.click();
              const existing=t?'East locations':'West locations';
              const change=p.getByRole('combobox',{name:'Proposed change',exact:true});
              await change.selectOption(existing);
              await p.getByText('This shortlist already has these settings.',{exact:true}).waitFor();
              const prepare=button('Prepare shortlist proposal');
              assert.equal(await prepare.count(),0);
              const points=p.getByLabel('Points for priority 1',{exact:true});
              await points.fill('12');
              mark('verify replacement shortlist '+i+':'+t);
              await prepare.click();
              await output.waitFor();
              const check=async(action,name)=>{
                const proposal=JSON.parse(await output.inputValue());
                assert.match(proposal.base_version,/^[a-f0-9]{64}$/);
                assert.deepEqual(proposal,{
                  base_version:proposal.base_version,workspace_id:'20000000-0000-4000-8000-00000000000'+(t+1),
                  shortlist:{action,view:{name,new_since:'7',
                    priorities:[{location:'Camden',points:12},{client_id:'10',points:t?3:5}]}},
                });
              };
              await check('replace',existing);
              await change.selectOption('');
              assert.equal(await output.count(),0);
              await p.getByLabel('New shortlist name').fill('Local leads');
              mark('verify new shortlist '+i+':'+t);
              await prepare.click();
              await output.waitFor();
              await check('add','Local leads');
              assert.doesNotMatch(await picker.innerText(),/Local leads/);
              await picker.selectOption(existing);
              assert.equal(await output.count(),0);
              assert.equal(await points.inputValue(),t?'8':'2');
            } else {
              assert.equal(await propose.count(),0);
              assert.equal(await output.count(),0);
            }
            console.log('PASS team shortlist proposal access and original settings',i,t);
            await button('Save view').click();
            await button('Morning brief').click();
            const work=p.getByRole('region',{name:'New work',exact:true});
            await work.getByText(t?/11 pts · \+8 location Camden/:/7 pts · \+2 location Camden/).waitFor();
            assert.ok(!(await work.innerText()).includes(held));
            await work.getByRole('button',{name:'Shortlist',exact:true}).click();
            assert.equal(await p.getByLabel('Rank by',{exact:true}).inputValue(),'points');
            console.log('PASS points, held buyer and agent settings',i,t);
            assert.equal(await button(held).count(),0);
            assert.equal(await button(names[t]).count(),0);
            await button(fresh).waitFor();
          }
          await p.getByRole('button',{name:/^Buyer research/}).click();
          await p.getByRole('checkbox',{name:'New jobs with no contact logged'}).check();
          await button(fresh).waitFor();
          assert.equal(await button(held).count(),0);
          assert.equal(await button(names[t]).count(),1-t);
          await button('Switch workspace').click();
          console.log('PASS shared buyer drawer and shortlist',i,t);
          continue;
        }
        if(history){
          const labels=['No contact logged','Call logged'];
          await p.locator('tbody').getByText(labels[t],{exact:true}).waitFor();
          assert.equal(await p.locator('tbody').getByText(labels[1-t],{exact:true}).count(),0);
        }
        if(origin===app){
          mark('site contact '+i+':'+t);
          const people=['Alder Fixture','Birch Fixture'];
          const table=await p.locator('tbody').innerText();
          assert.ok(table.includes(people[t]) && table.includes('Surveyor'));
          assert.ok(!table.includes(people[1-t]));
          mark('morning brief '+i+':'+t);
          await button('Morning brief').click();
          const order=p.getByRole('combobox',{name:'Morning order'});
          assert.equal(await order.inputValue(),t?'discovery,tenders,tasks':'tasks,tenders,discovery');
          await p.getByText('Team focus',{exact:true}).click();
          const focus=await p.locator('details').filter({hasText:'Team focus'}).innerText();
          assert.match(focus,t?/Groundworks · Project manager/:/Flooring · Estimator/);
          assert.ok(focus.includes('Fictional Firm '+t));
          assert.ok(!focus.includes('Fictional Firm '+(1-t)));
          assert.match(focus,t?/CRM · Not configured.*Mail · Not configured/:/CRM · External.*Mail · External/);
          assert.match(focus,t?/Reviewer · Account owner/:/Reviewer · Manager/);
          assert.doesNotMatch(focus,t?/Check private minimum/:/Watch only/);
          assert.doesNotMatch(focus,t?/Flooring|Europe\/London/:/Groundworks|Europe\/Dublin/);
          console.log('PASS team focus and declared tools',i,t);
          const rules=p.getByRole('region',{name:'Contact rules',exact:true});
          const values=await rules.locator('dd').allTextContents();
          assert.deepEqual(values,t?['Manager review','Do not use','Check team policy']:['Owner review','Manager review','Do not use']);
          const tasks=p.getByRole('region',{name:'Tasks',exact:true});
          assert.match(await tasks.innerText(),t?/No CRM task source configured/:/external task list/);
          mark('private missed calls '+i+':'+t);
          await button('Review unanswered calls').click();
          const lastAttempt=tasks.getByLabel('Last attempt · Europe/'+(t?'Dublin':'London'),{exact:true});
          assert.equal(await lastAttempt.inputValue(),'');
          await lastAttempt.fill('2026-01-31');
          await tasks.getByLabel('Unanswered calls',{exact:true}).fill('2');
          await tasks.getByLabel('Retry review in days').fill('2');
          await tasks.getByLabel('Switch after this many calls').fill('2');
          await tasks.getByLabel('Team review in days').fill(t?'7':'21');
          const permission=tasks.getByRole('checkbox',{name:/email approval/});
          assert.equal(await permission.count(),t?0:1);
          if (!t) await permission.check();
          const commitments=tasks.getByRole('combobox',{name:'Owner, replies and commitments'});
          await commitments.selectOption('clear');
          const timing=tasks.getByRole('status');
          assert.match(await timing.innerText(),t?/Team review · 7 Feb 2026/:/Team review · 21 Feb 2026/);
          assert.equal((await timing.innerText()).includes('email'),!t);
          for (const [state,expected] of [['compare_follow_ups',/one next step/],
            ['coordinate_buyer_callback',/other task with its owner/],['check_callback',/latest promised date/],
            ['coordinate_buyers',/Agree who will follow up/],['verify_invitation_contacts',/Confirm the buyers and owners/],
            ['parallel_sequence',/second approach/],['check_campaign_stops',/all linked accounts/],
            ['check_intervening_send',/Delivery and reply remain unconfirmed/],
            ['suppression',/contact block/],['send_after_stop',/investigate with the sender/],
            ['reconcile_callbacks',/original promises/],['verify_follow_up_scope',/separate bids/]]) {
            await commitments.selectOption(state);
            assert.match(await timing.innerText(),expected);
            assert.doesNotMatch(await timing.innerText(),/Feb|email/);
          }
          console.log('PASS overlapping tasks and conflicting callbacks suppress retry advice',i,t);
          await commitments.selectOption('hold');
          assert.doesNotMatch(await timing.innerText(),/Feb|email/);
          await button('Close missed call check').click();
          console.log('PASS missed calls, team time zone, mail and restrictions',i,t);
          mark('private tender intake '+i+':'+t);
          const tenders=p.getByRole('region',{name:'Tenders',exact:true});
          await button('Check tender intake').click();
          const pickIntake=(name,value)=>tenders.getByRole('combobox',{name,exact:true}).selectOption(value);
          assert.match(await tenders.innerText(),t?/No CRM deal is required/:/linked CRM deal/);
          const intakeStatus=tenders.getByRole('status');
          await pickIntake('Intake route',t?'portal':'shared');
          await pickIntake('Intake owner','confirmed');
          await pickIntake('Pack kind','revision');
          await pickIntake('Pack version','confirmed');
          await pickIntake('Project, bidder, trade and invitation round','matched');
          await pickIntake('Tender board','absent');
          await pickIntake('Record links','confirmed');
          await pickIntake('Pack history','seen');
          assert.match(await intakeStatus.innerText(),/Do not forward it again/);
          await pickIntake('Pack history','none');
          assert.match(await intakeStatus.innerText(),/Review the revision on the existing tender/);
          await pickIntake('Pack version','earlier');
          assert.match(await intakeStatus.innerText(),/earlier packs.*Do not forward another copy/s);
          assert.equal(await tenders.getByLabel('Tender board',{exact:true}).inputValue(),'unknown');
          await pickIntake('Intake owner','changed');
          assert.equal(await tenders.getByLabel('Pack history',{exact:true}).inputValue(),'unknown');
          assert.match(await intakeStatus.innerText(),/Confirm the current intake owner/);
          await button('Close intake check').click();
          console.log('PASS shared intake, copy, revision and owner change',i,t);
          mark('direct client invitation '+i+':'+t);
          await button('Review client invitation').click();
          const direct=tenders.getByRole('region',{name:'Client bid review'});
          await direct.getByLabel('Return date').fill('2099-01-05');
          await pickIntake('Direct client invitation','current');
          await pickIntake('Tender decision','pending');
          await pickIntake('Assigned estimator','mine');
          await pickIntake('My recommendation','decline');
          assert.equal(await button('Copy recommendation').count(),0);
          await pickIntake('Reason for declining','capacity');
          assert.match(await intakeStatus.innerText(),/Estimating or delivery capacity.*approval pending/s);
          await pickIntake('Assigned estimator','other');
          assert.match(await intakeStatus.innerText(),/Another estimator/);
          assert.equal(await button('Copy recommendation').count(),0);
          await pickIntake('Direct client invitation','changed');
          assert.equal(await direct.getByLabel('Return date').inputValue(),'');
          assert.match(await intakeStatus.innerText(),/earlier packs/);
          assert.equal(await button('Copy recommendation').count(),0);
          await button('Close bid review').click();
          console.log('PASS client deadline, estimator and private decline reason',i,t);
          if(t){
            assert.match(await tasks.innerText(),/Birch Hall.*Quote review date missing/s);
            assert.match(await tasks.innerText(),/Different award name/);
            assert.doesNotMatch(await p.getByRole('region',{name:'Tenders',exact:true}).innerText(),/Birch Hall/);
          }
          assert.doesNotMatch(await p.locator('main').innerText(),t?/Alder/:/Birch/);
          await order.selectOption('tenders,tasks,discovery');
          const numbered=p.getByRole('heading',{level:2,name:/^[1-3]\. /});
          assert.deepEqual(await numbered.allInnerTexts(),['1. Tenders','2. Tasks','3. New work']);
          mark('team settings '+i+':'+t);
          if (i===2) assert.equal(await button('Team settings').count(),0);
          else {
            await button('Team settings').click();
            assert.ok(await button('Preview team brief').isDisabled());
            const choice=name=>p.getByRole('combobox',{name,exact:true});
            const before=choice('Before invitation');
            assert.equal(await before.inputValue(),t?'watch':'existing_lead');
            if (!t) {
              await choice('CRM').selectOption('not_configured');
              assert.equal(await before.inputValue(),'');
              await choice('CRM').selectOption('external');
              assert.equal(await before.inputValue(),'');
            } else assert.doesNotMatch(await before.innerText(),/existing CRM lead/);
            await button('Remove qualification checks').click();
            await button('Add qualification checks').click();
            for (const label of ['Before invitation','Value rule','Reviewer']) assert.equal(await choice(label).inputValue(),'');
            await before.selectOption('linked_task');
            await choice('Value rule').selectOption(t?'none':'private_minimum');
            assert.ok(await button('Preview team brief').isDisabled());
            await choice('Reviewer').selectOption('commercial');
            assert.equal(await button('Remove team focus').count(),0);
            assert.equal(await choice('Personal email').inputValue(),t?'disabled':'manager_review');
            await choice('Phone calls').selectOption('disabled');
            await choice('Add research company').selectOption('__manual__');
            const proposedCompany=p.getByRole('textbox',{name:'Research company 2',exact:true});
            await proposedCompany.fill('fictional firm '+t);
            assert.ok(await button('Preview team brief').isDisabled());
            await proposedCompany.fill('New Company '+t);
            await p.getByLabel('Team morning order',{exact:true}).selectOption('tasks,discovery,tenders');
            await button('Preview team brief').click();
            assert.deepEqual(await numbered.allInnerTexts(),['1. Tasks','2. New work','3. Tenders']);
            assert.equal(await button('Check tender intake').count(),0);
            await button('Prepare proposal').click();
            const proposal=JSON.parse(await p.getByLabel('Settings proposal').inputValue());
            assert.deepEqual(Object.keys(proposal).sort(),['base_version','focus','morning','workspace_id']);
            assert.equal(proposal.workspace_id,'20000000-0000-4000-8000-00000000000'+(t+1));
            assert.match(proposal.base_version,/^[0-9a-f]{64}$/);
            assert.deepEqual(proposal.morning,{order:['tasks','discovery','tenders'],task_source:t?'not_configured':'external'});
            assert.deepEqual(proposal.focus.locations,[t?'East':'North']);
            assert.deepEqual(proposal.focus.research_companies,['Fictional Firm '+t,'New Company '+t]);
            console.log('PASS team company proposal and duplicate guard',i,t);
            assert.deepEqual(proposal.focus.channels,{phone:'disabled',
              personal_email:t?'disabled':'manager_review',campaign:t?'unknown':'disabled'});
            console.log('PASS contact rules and isolated team proposal',i,t);
            assert.deepEqual(proposal.focus.qualification,{before_invitation:'linked_task',
              value_rule:t?'none':'private_minimum',reviewer:'commercial'});
            await button('Discard changes').click();
            assert.equal(await order.inputValue(),'tenders,tasks,discovery');
            await button('Team settings').click();
            assert.equal(await before.inputValue(),t?'watch':'existing_lead');
            assert.equal(await p.getByLabel('Team morning order',{exact:true}).inputValue(),
              t?'discovery,tenders,tasks':'tasks,tenders,discovery');
            await button('Close settings').click();
          }
          console.log('PASS administrator proposal boundary',i,t);
          await button('Projects').click();
          await button(names[t]).waitFor();
          console.log('PASS morning brief',i,t);
        }
        if(origin===app || (renderRevision && catchup)){
          mark('daily review '+i+':'+t);
          await p.getByRole('button',{name:/^Daily review/}).click();
          await p.getByText(/One row per project/).waitFor();
          if(t) {
            await button(names[t]).waitFor();
            assert.match(await p.locator('tbody').innerText(),/Team action.*Overdue/s);
          } else await p.getByText(/No dated actions due/).waitFor();
          assert.equal(await button(names[1-t]).count(),0);
          await p.getByRole('button',{name:/^All projects/}).click();
          await button(names[t]).waitFor();
          console.log('PASS daily review',i,t);
          mark('main contract and package '+i+':'+t);
          const stage=p.getByRole('combobox',{name:'Main contract',exact:true});
          const start=p.getByLabel('Trade start quarter');
          const table=p.locator('tbody');
          assert.equal(await stage.inputValue(),'');
          assert.equal(await start.inputValue(),'');
          mark('quote recipient and award '+i+':'+t);
          await p.getByRole('button',{name:/^Quotes to review/}).click();
          const dates=p.getByRole('group',{name:'Quote review dates'});
          const award=p.getByRole('combobox',{name:'Quote recipient and award'});
          assert.equal(await award.inputValue(),'');
          await award.selectOption('same');
          await p.getByText(/No matching quotes/).waitFor();
          await award.selectOption('different');
          if(t)await table.getByText('Different award name',{exact:true}).waitFor();
          else await p.getByText(/No matching quotes/).waitFor();
          await dates.getByRole('button',{name:'No date '+t,exact:true}).waitFor();
          if(t){
            await dates.getByRole('button',{name:'Overdue 0'}).click();
            await p.getByText(/No matching quotes/).waitFor();
            await dates.getByRole('button',{name:'No date 1'}).click();
            await table.getByText('Returned to Hillmere Projects').waitFor();
            await dates.getByRole('button',{name:'No date 1',pressed:true}).click();
            assert.equal(await dates.getByRole('button',{pressed:true}).count(),0);
            assert.match(await table.innerText(),/Fenbrook Build · Check contractor.*Returned to Hillmere Projects.*No date/s);
          }else{
            await p.getByText(/No matching quotes/).waitFor();
          }
          assert.equal(await button(names[1-t]).count(),0);
          await button('Reset').click();
          assert.match(await table.innerText(),t===0?/Tender.*No award recorded/s:/Live.*Fenbrook Build · Check contractor.*Q2 2027/s);
          await stage.selectOption(t===0?'Live':'Tender');
          await button(names[t]).waitFor({state:'hidden'});
          await stage.selectOption(t===0?'Tender':'check');
          await start.selectOption(t===0?'unknown':'2027-Q2');
          await button(names[t]).waitFor();
          if(origin===app){
            mark('saved project filters '+i+':'+t);
            const open=button('Open view Package check');
            const tradeHeader=p.locator('th').filter({has:button('Trade start')});
            await button('Trade start').click();
            const direction=await tradeHeader.getAttribute('aria-sort');
            assert.ok(['ascending','descending'].includes(direction));
            await button('My views').click();
            assert.equal(await open.count(),0);
            await p.getByLabel('View name',{exact:true}).fill('Package check');
            await button('Save filters').click();
            await open.waitFor();
            await stage.selectOption('');
            await start.selectOption('');
            await p.getByLabel('View name',{exact:true}).fill('Trade order');
            await button('Save filters').click();
            await button('Projects').click();
            interrupt('packages');
            await button('Refresh').click();
            await button('My views').click();
            await button('Open view Trade order').click();
            await p.getByText(/Project filters paused/).waitFor();
            assert.equal(await p.locator('table').count(),0);
            await button('Reset').click();
            await button(names[t]).waitFor();
            await button('My views').click();
            await open.click();
            await p.getByText(/Project filters paused/).waitFor();
            assert.equal(await p.locator('table').count(),0);
            interrupt(false);
            await button('Refresh').click();
            await button(names[t]).waitFor();
            assert.equal(await stage.inputValue(),t===0?'Tender':'check');
            assert.equal(await start.inputValue(),t===0?'unknown':'2027-Q2');
            assert.equal(await tradeHeader.getAttribute('aria-sort'),direction);
            if(i<2){
              interrupt('viewer-role');
              await button('Refresh').click();
              await p.getByText(/changed to viewer/).waitFor();
              await button('My views').click();
              assert.equal(await open.count(),0);
              assert.equal(await stage.inputValue(),'');
              assert.equal(await start.inputValue(),'');
              assert.equal(await tradeHeader.getAttribute('aria-sort'),null);
              interrupt(false);
              await button('Refresh').click();
              await p.getByText(/changed to admin/).waitFor();
              await button('Dismiss').click();
              await stage.selectOption(t===0?'Tender':'check');
            }
            console.log('PASS saved filters and sort, sort alone, package interruption and access boundary',i,t);
          }
          await button('Reset').click();
          assert.equal(await stage.inputValue(),'');
          assert.equal(await start.inputValue(),'');
          if(origin===app && !buyers){
            mark('bounce and block '+i+':'+t);
            interrupt('bounce');
            await button('Refresh').click();
            await button(names[t]).waitFor();
            await p.getByRole('button',{name:/^Needs review/}).click();
            await button('Bounce checks · 1').click();
            await p.locator('tbody').getByText('Bounce warning').waitFor();
            assert.equal(await p.locator('tbody tr').count(),1);
            assert.equal(await button(names[1-t]).count(),0);
            await button(names[t]).click();
            const warning=p.getByRole('dialog');
            await warning.getByRole('status').filter({hasText:/Check the bounce with the mailbox owner/}).waitFor();
            assert.match(await warning.innerText(),/Keep the contact block in place.*do not try another channel/is);
            assert.equal(await button('Preview package enquiry').count(),0);
            await p.keyboard.press('Escape');
            await p.getByRole('button',{name:/^All projects/}).click();
            console.log('PASS bounce and contact block',i,t);
            mark('overlapping actions '+i+':'+t);
            interrupt('actions');
            await button('Refresh').click();
            await button(names[t]).waitFor();
            await p.getByRole('button',{name:/^Daily review/}).click();
            await p.locator('tbody').getByText('Review follow-up').first().waitFor();
            assert.equal(await p.locator('tbody tr').count(),1);
            assert.match(await p.locator('tbody').innerText(),/Review follow-up.*Overdue.*Team action.*Overdue/s);
            assert.equal(await button(names[1-t]).count(),0);
            await button(names[t]).click();
            await p.getByRole('dialog').getByText('Also scheduled',{exact:true}).waitFor();
            assert.match(await p.getByRole('dialog').innerText(),/Next action.*Review follow-up.*Also scheduled.*Team action/is);
            assert.equal(await button('Preview package enquiry').count(),0);
            await p.keyboard.press('Escape');
            await p.getByRole('button',{name:/^All projects/}).click();
            console.log('PASS two internal actions, one project',i,t);
            mark('change window '+i+':'+t);
            interrupt('older-job');
            await button('Refresh').click();
            await button(names[t]).waitFor();
            await p.getByRole('button',{name:/^Updated in last 30 days/}).click();
            await button('Last updated').waitFor();
            await button(names[t]).waitFor();
            const label=t?'Site dates':'Main contractor listing';
            await p.locator('tbody').getByText(label,{exact:true}).waitFor();
            await button(names[t]).click();
            const panel=p.getByRole('dialog');
            await panel.getByText('Latest listing change',{exact:true}).waitFor();
            assert.match(await panel.innerText(),t?/Confirm the package dates separately/:/listing cannot confirm an award/);
            await p.keyboard.press('Escape');
            await panel.waitFor({state:'hidden'});
            console.log('PASS latest change category and project check',i,t);
            assert.equal(await button(names[1-t]).count(),0);
            assert.equal(await button('Mark reviewed').count(),0);
            interrupt('unknown-update');
            await button('Refresh').click();
            await p.getByText(/Update history is incomplete/).waitFor();
            assert.equal(await p.locator('table').count(),0);
            await button('Reset').click();
            await button('Morning brief').click();
            const backlog=p.getByRole('region',{name:'Register catch-up'});
            await backlog.getByText('Change history incomplete',{exact:true}).waitFor();
            assert.equal(await backlog.getByRole('button',{name:/^New /}).count(),1);
            assert.equal(await backlog.getByRole('button',{name:/^(Changed|Updated) /}).count(),0);
            mark('locate import gaps '+i+':'+t);
            await backlog.getByRole('button',{name:/Check import history · 1/}).click();
            await p.locator('tbody').getByText('Check last update',{exact:true}).waitFor();
            assert.equal(await button('Mark reviewed').count(),0);
            interrupt('bad-arrival');
            await button('Refresh').click();
            await p.locator('tbody').getByText('Check first seen',{exact:true}).waitFor();
            await p.locator('tbody').getByText('Check initial import status',{exact:true}).waitFor();
            assert.equal(await p.locator('tbody tr').count(),1);
            assert.equal(await button(names[1-t]).count(),0);
            await button(names[t]).click();
            const problem=p.getByRole('dialog');
            await problem.getByText(/Check first seen · Check initial import status/).waitFor();
            assert.equal(await problem.getByRole('button',{name:'Preview package enquiry'}).count(),0);
            await p.keyboard.press('Escape');
            await button('Morning brief').click();
            await backlog.getByText(/Check discovery history/).waitFor();
            assert.equal(await backlog.getByRole('button',{name:/^New /}).count(),0);
            console.log('PASS locate missing update, invalid arrival and unknown baseline',i,t);
            interrupt(false);
            await button('Refresh').click();
            await backlog.getByRole('button',{name:/^(Changed|Updated) /}).waitFor();
            assert.equal(await backlog.getByText('Change history incomplete').count(),0);
            await button('Projects').click();
            await button(names[t]).waitFor();
            console.log('PASS changed projects, separate arrival count during missing update history and recovery',i,t);
            interrupt('partial-list');
            await button('Refresh').click();
            await p.getByText(/couldn’t verify the full project list/).waitFor();
            assert.equal(await p.locator('table').count(),0);
            assert.equal(await button('Mark reviewed').count(),0);
            assert.equal(await button(names[t]).count(),0);
            interrupt(false);
            await button('Retry').click();
            await button(names[t]).waitFor();
            assert.equal(await p.getByText(/couldn’t verify the full project list/).count(),0);
            console.log('PASS missing project clears the register until a complete read',i,t);
          }
        }
        if(catchup){
          mark('review history '+i+':'+t);
          assert.equal(await button('Mark reviewed').count(),0);
          const since=p.getByRole('button',{name:/^Since my review/});
          const changed=p.getByRole('button',{name:/^Updated since my review/});
          if(i===2){
            assert.equal(await changed.count(),0);
            assert.equal(await since.count(),0);
            assert.equal(await p.getByText(/My review through/).count(),0);
          }else{
            await p.getByText(/My review through/).waitFor();
            await since.click();
            if(t===0)await button(names[t]).waitFor();
            else await p.getByText(/No new projects since your review/).waitFor();
            if(updates){
              await changed.click();
              await button('Last updated').waitFor();
              if(t===1)await button(names[t]).waitFor();
              else await p.getByText(/No matching projects/).waitFor();
              assert.equal(await button(names[0]).count(),0);
              assert.equal(await button('Mark reviewed').count(),0);
            }
            await button('Reset').click();
          }
          if(renderRevision){
            mark('unknown site finish '+i+':'+t);
            const quarter=p.getByLabel('Site finish quarter');
            await quarter.selectOption('unknown');
            await p.getByText(/Site finish missing or unverified/).waitFor();
            await button(names[t]).waitFor();
            assert.equal(await button(names[1-t]).count(),0);
            await button('Reset').click();
            assert.equal(await quarter.inputValue(),'');
            mark('buyer research '+i+':'+t);
            await p.getByRole('button',{name:/^Buyer research/}).click();
            const fresh=p.getByRole('checkbox',{name:'New jobs with no contact logged'});
            await fresh.waitFor();
            assert.equal(await fresh.isChecked(),false);
            mark('buyer recheck '+i+':'+t);
            const filters=p.getByRole('group',{name:'Buyer research filters'});
            const recheck=filters.getByRole('button',{name:/^Recheck buyer/});
            await recheck.click();
            assert.equal(await recheck.getAttribute('aria-pressed'),'true');
            if (t===1) {
              await p.locator('tbody').getByText('Robin Vale · Project QS',{exact:true}).waitFor();
              await button(names[t]).waitFor();
            } else {
              await p.getByText(/No matching projects/).waitFor();
              assert.equal(await button(names[t]).count(),0);
              assert.equal(await p.getByText(/Robin Vale/).count(),0);
            }
            mark('buyer reset category '+i+':'+t);
            await filters.getByRole('button',{name:/^All research/}).click();
            const reviewed=p.getByRole('checkbox',{name:'Since my review'});
            await button(names[t]).waitFor();
            assert.equal(await button(names[1-t]).count(),0);
            if(i===2)assert.equal(await reviewed.count(),0);
            else{
              mark('buyer since review '+i+':'+t);
              await reviewed.check();
              if(t===0)await button(names[t]).waitFor();
              else await p.getByText(/No new projects since your review/).waitFor();
              mark('buyer combined filters '+i+':'+t);
              await fresh.check();
              if(t===0)await button(names[t]).waitFor();
              else await p.getByText(/No new projects since your review/).waitFor();
              await reviewed.uncheck();
            }
            mark('buyer no contact '+i+':'+t);
            await fresh.check();
            if(t===0)await button(names[t]).waitFor();
            else await p.getByText(/No matching projects/).waitFor();
            assert.equal(await button(names[1-t]).count(),0);
            await button('Reset').click();
          }
        }
        if(origin===app || (renderRevision && catchup)){
          mark('company directory '+i+':'+t);
          await button('Companies').click();
          const company=['Alder Finishes','Birch Roofing'][t];
          mark('company name match '+i+':'+t);
          const companyRow=p.locator('tbody').getByRole('button',{name:company+' Name match only',exact:true});
          const portfolio=p.getByRole('region',{name:'Project activity'});
          const buyerAction=button('Check project buyers · 1');
          const refreshCompany=p.getByRole('dialog').getByText(/Company activity may have changed/);
          async function closeStaleCompany(){
            assert.equal(await portfolio.count(),0);
            assert.equal(await buyerAction.count(),0);
            await button('Close and refresh').click();
            await p.getByRole('dialog').waitFor({state:'hidden'});
          }
          for(let attempt=0;attempt<2;attempt++){
            await companyRow.click();
            await portfolio.or(refreshCompany).first().waitFor();
            if (await refreshCompany.isVisible()){
              assert.equal(attempt,0);
              await closeStaleCompany();
              continue;
            }
            assert.match(await portfolio.innerText(),t?/Price returned\s*1/:/Price returned\s*0/);
            const overview=await p.getByRole('dialog').innerText();
            if(t)assert.match(overview,/Price returned to Hillmere Projects.*Main award: Fenbrook Build · Check contractor/s);
            else assert.doesNotMatch(overview,/Hillmere|Fenbrook/);
            mark('company drawer buyer action '+i+':'+t);
            try {
              // The button can be stable relative to the sheet while its
              // parent is still sliding. Wait for the actual open animation.
              await p.getByRole('dialog').evaluate(async sheet=>{
                const opening=sheet.getAnimations().filter(a=>a.effect?.getTiming().iterations===1);
                await Promise.allSettled(opening.map(a=>a.finished));
              },undefined,{timeout:5000});
              await buyerAction.click({timeout:5000});
              break;
            } catch(error) {
              if(attempt || error.name!=='TimeoutError') throw error;
              if(await refreshCompany.isVisible()){
                await closeStaleCompany();
              } else if(await p.getByRole('dialog').count()) throw error;
              await companyRow.waitFor();
              console.log('CHECK company drawer closed before action',i,t);
            }
          }
          mark('company buyer filters '+i+':'+t);
          const filters=p.getByRole('group',{name:'Buyer research filters'});
          try {
            await filters.getByRole('button',{name:/^All checks/}).waitFor();
          } catch(error) {
            console.error('Buyer transition flags: action, stale, directory, filters, page error',
              await buyerAction.isVisible(),await refreshCompany.isVisible(),
              await companyRow.isVisible(),await filters.isVisible(),failed);
            throw error;
          }
          assert.equal(await filters.getByRole('button',{name:/^Buyer recorded/}).count(),0);
          mark('company buyer project '+i+':'+t);
          await button(names[t]).waitFor();
          assert.equal(await button(names[1-t]).count(),0);
          await button('Reset').click();
        }
        mark('open project drawer '+i+':'+t);
        await button(names[t]).click();
        // Local bridge serializes project and note requests and stops at 12s.
        // Let it report its own failure before Playwright closes the page.
        const noteWait=origin===app?{timeout:13000}:{};
        await p.getByText(notes[t]).waitFor(noteWait);
        if(origin===app || (renderRevision && catchup)){
          const drawer=p.getByRole('dialog');
          const stale=drawer.getByText(/Workspace updates available/);
          const panelRegion=drawer.getByRole('region',{name:'Package review'});
          const failedDetail=drawer.getByText(/Additional site details unavailable|changed\. Refresh the register/);
          await panelRegion.or(stale).or(failedDetail).first().waitFor();
          if(await stale.isVisible()){
            mark('deferred register refresh '+i+':'+t);
            assert.equal(await drawer.getByRole('region',{name:'Call preparation'}).count(),0);
            assert.equal(await drawer.getByRole('region',{name:'Find correspondence'}).count(),0);
            assert.equal(await button('Check opportunity fit').count(),0);
            console.log('CHECK refresh notification while opening project',i,t);
            await p.keyboard.press('Escape');
            await drawer.waitFor({state:'hidden'});
            await button(names[t]).waitFor();
            assert.equal(await button(names[1-t]).count(),0);
            await button(names[t]).click();
            await drawer.getByText(notes[t]).waitFor(noteWait);
            await panelRegion.or(stale).or(failedDetail).first().waitFor();
          }
          mark('fresh project package '+i+':'+t);
          assert.ok(await panelRegion.isVisible());
          assert.equal(await stale.isVisible(),false);
          const panel=await p.getByRole('region',{name:'Package review'}).innerText();
          assert.match(panel,t===0?/Decorating.*Tender bulletin.*Trade start.*Unknown/s:
            /Roofing.*Fenbrook Build.*Sent to Hillmere Projects.*Q2 2027.*Robin Vale/s);
          if(t)assert.match(panel,/who buys the roofing package at Fenbrook Build.*price sent to Hillmere Projects/i);
          assert.doesNotMatch(panel,t===0?/Fenbrook|Hillmere|Robin Vale|Roofing/:/Tender bulletin|Decorating/);
          assert.equal(await p.getByText('Package quote · internal review').count(),t);
          if(t)await p.getByText('No review date recorded.').waitFor();
          const prep=p.getByRole('region',{name:'Call preparation'});
          await prep.getByText(/Team history not checked/).waitFor();
          await prep.getByText('Questions for your team').click();
          await prep.getByText(t ? /different bidder/ : /another tender round/).waitFor();
          assert.doesNotMatch(await prep.locator('details').innerText(),/Alder|Birch|Fenbrook|Hillmere|@/);
          assert.equal((await prep.innerText()).includes('bidder'),t===1);
          if (origin===app || profiles) {
            mark('private opportunity fit '+i+':'+t);
            const nav=drawer.getByRole('navigation',{name:'Project sections'});
            const jump=async part=>{
              await nav.getByLabel('Jump to section').selectOption(part);
              await nav.getByRole('button',{name:'Go',exact:true}).click();
              assert.equal(await drawer.locator('[data-part="'+part+'"]').evaluate(el=>el===document.activeElement),true);
            };
            if(origin===app){
              mark('private specification enquiry '+i+':'+t);
              await jump('supply');
              await button('Review supply enquiry').click();
              const supply=drawer.getByRole('region',{name:'Supply enquiry'});
              const material=supply.getByLabel('Supply package',{exact:true});
              assert.equal(await material.inputValue(),'');
              await material.fill('PrivateSupplyFixture'+t);
              await supply.getByLabel('Designer or referrer').fill('Design studio');
              await supply.getByLabel('Records checked').fill('2026-01-02');
              await supply.getByLabel('Evidence valid through').fill('2099-03-03');
              await button('Review supply plan').click();
              assert.match(await supply.getByRole('status').innerText(),/who will install/);
              await button('Edit supply details').click();
              await supply.getByLabel('Appointed installer').fill('Trade partner');
              await supply.getByLabel('Who places the order?').selectOption('installer');
              await supply.getByLabel('Required delivery').selectOption('day');
              await supply.getByLabel('Delivery date').fill('2099-03-03');
              await supply.getByLabel('Delivery evidence').selectOption('written');
              await supply.getByLabel('Order to delivery').fill('3');
              await button('Review supply plan').click();
              assert.match(await supply.getByRole('status').innerText(),/buying authority.*28 Feb 2099/s);
              await button('Close supply review').click();
              console.log('PASS private specification, installer and delivery dates',i,t);
              assert.equal(await button('Compare callback dates').count(),1);
              {
                await jump('dates');
                await button('Compare callback dates').click();
                const compare=drawer.getByRole('region',{name:'Compare callback dates'});
                await compare.getByText(t?/Team time · Europe\/Dublin/:/Team time · Europe\/London/).waitFor();
                const source=compare.getByRole('checkbox');
                const type=compare.getByLabel('Buyer commitment');
                assert.equal(await type.count(),0);
                await source.check();
                await type.selectOption('date');
                await compare.getByLabel('Agreed callback',{exact:true}).fill('2099-01-02');
                await compare.getByLabel('Existing task date, if known').fill('2098-12-30');
                const comparison=await compare.innerText();
                assert.match(comparison,/Team task .*before the callback.*internal checks only/s);
                if(t)assert.match(comparison,/SiteFinder review · Date unknown/);
                else assert.doesNotMatch(comparison,/SiteFinder review|quote revision/);
                await type.selectOption('window');
                assert.match(await compare.innerText(),/Keep the agreed window/);
                assert.doesNotMatch(await compare.innerText(),/2098|2099/);
                await button('Close date check').click();
                await button('Compare callback dates').click();
                assert.equal(await source.isChecked(),false);
                await button('Close date check').click();
              }
              console.log('PASS callback check and reset',t?'undated quote':'project without quote',i,t);
            }
            await jump('fit');
            await button('Check opportunity fit').click();
            const review=drawer.getByRole('region',{name:'Opportunity fit'});
            assert.equal(await review.getByLabel('Package estimate').count(),1-t);
            assert.equal(await review.getByLabel('Current CRM match').count(),1-t);
            assert.equal(await review.getByLabel('Team register and board').count(),t);
            await review.getByLabel('What did you receive?').selectOption('listing');
            await jump('outreach');
            const where=await drawer.getByRole('region',{name:'Find correspondence'}).innerText();
            assert.match(where,t?/your team records/:/your CRM and your authorised mailbox/);
            assert.match(where,t?/CRM not configured/:/CRM access not checked/);
            assert.match(where,t?/Mailbox not configured/:/Mailbox access not checked/);
            assert.match(where,/bidder and package/);
            if(t) assert.doesNotMatch(where,/your CRM|authorised mailbox|linked project/);
            else assert.match(where,/Match the CCS reference to the linked project/);
            assert.equal(await drawer.getByRole('button',{name:/^CRM (deal|project|company|person)$/}).count(),0);
            console.log('PASS manual CRM lookup excludes fictional links',i,t);
            await jump('fit');
            assert.equal(await review.getByLabel('What did you receive?').inputValue(),'listing');
            if(t) assert.match(await review.getByRole('status').innerText(),/earlier quote/);
            await button('Close fit check').click();
            await button('Check opportunity fit').click();
            assert.equal(await review.getByLabel('What did you receive?').inputValue(),'unknown');
            await button('Close fit check').click();
            console.log('PASS workspace qualification choices and reset',i,t);
          }
          if (origin===app) {
            mark('private tender comparison '+i+':'+t);
            await button('Compare tenders').click();
            const comparison=drawer.getByRole('region',{name:'Tender comparison'});
            const bidder=comparison.getByLabel('Bidder',{exact:true});
            assert.equal(await bidder.inputValue(),'');
            await bidder.fill('PrivateTenderFixture'+t);
            await comparison.getByLabel('Invitation reference').fill('ITT Local');
            await comparison.getByLabel('Quote ref and revision').fill('Q12 R1');
            await comparison.getByLabel('Quote status').selectOption('received');
            await comparison.getByLabel('Record checked').fill('2026-01-02');
            await comparison.getByText('Invitation, dates and revisions').click();
            await comparison.getByLabel('Submitted on').fill('2025-12-30');
            await comparison.getByLabel('Receipt confirmed on').fill('2026-01-02');
            await button('Add bidder or revision').click();
            const replacement=comparison.getByRole('group',{name:'Entry 2',exact:true});
            await replacement.getByLabel('Bidder').fill('PrivateTenderFixture'+t);
            await replacement.getByLabel('Invitation reference').fill('ITT Local');
            await replacement.getByLabel('Quote ref and revision').fill('Q12 R2');
            await replacement.getByLabel('Quote status').selectOption('submitted');
            await replacement.getByLabel('Record checked').fill('2026-01-02');
            await replacement.getByText('Invitation, dates and revisions').click();
            await replacement.getByLabel('Submitted on').fill('2026-01-01');
            await replacement.getByLabel('Replaces quote').selectOption('Q12 R1');
            mark('return and buying dates '+i+':'+t);
            await replacement.getByText('Return deadline and buying window').click();
            await replacement.getByLabel('Documented return date').fill('2025-12-31');
            await replacement.getByRole('combobox',{name:'Buying window',exact:true}).selectOption('quarter');
            await replacement.getByLabel('Buying quarter').fill('2027-Q2');
            await replacement.getByRole('combobox',{name:'Buying source',exact:true}).selectOption('team_estimate');
            await replacement.getByLabel('Trade start quarter',{exact:true}).fill('2027-Q1');
            await replacement.getByRole('combobox',{name:'Trade start source',exact:true}).selectOption('programme');
            mark('replacement programme review '+i+':'+t);
            await button('Check awards').click();
            await comparison.getByText('Award checks',{exact:true}).waitFor();
            assert.match(await comparison.innerText(),t?/Different award name/:/Main award unconfirmed/);
            assert.match(await comparison.innerText(),/Our package · Unknown/);
            const issues=comparison.getByRole('article');
            assert.match(await issues.nth(0).innerText(),/Superseded by Q12 R2.*Receipt came after replacement/s);
            assert.match(await issues.nth(1).innerText(),/Replaces Q12 R1/);
            assert.doesNotMatch(await issues.first().innerText(),/Buying decision|Trade start|Return by/);
            assert.match(await issues.nth(1).innerText(),/Check for an extension.*Q2 2027 · Team estimate.*Q1 2027 · Trade programme.*Buying decision falls after the trade start quarter/s);
            console.log('PASS bidder return and decision checks stay on the replacement',i,t);
            assert.doesNotMatch(await issues.nth(1).innerText(),/Receipt confirmed|Superseded by/);
            console.log('PASS superseded quote and late receipt',i,t);
            const follow=comparison.getByRole('region',{name:'Award follow-up'});
            assert.equal(await follow.count(),t);
            if(t)assert.match(await follow.innerText(),/Check for an existing invitation/);
            await button('Edit comparison').click();
            await replacement.getByLabel('Our package').selectOption('confirmed_won');
            await replacement.getByLabel('Bidder').fill('SecondFixture'+t);
            for (const field of ['Invitation reference','Quote ref and revision','Quote status','Record checked'])
              assert.equal(await replacement.getByLabel(field).inputValue(),'');
            assert.equal(await replacement.getByLabel('Our package').inputValue(),'unknown');
            await replacement.getByText(/Entry changed/).waitFor();
            await replacement.getByLabel('Quote ref and revision').fill('Q15');
            await replacement.getByLabel('Quote status').selectOption('submitted');
            await replacement.getByLabel('Record checked').fill('2026-01-02');
            await replacement.getByText('Invitation, dates and revisions').click();
            assert.equal(await replacement.getByLabel('Submitted on').inputValue(),'');
            assert.equal(await replacement.getByLabel('Replaces quote').inputValue(),'');
            await replacement.getByText('Return deadline and buying window').click();
            assert.equal(await replacement.getByLabel('Documented return date').inputValue(),'');
            await comparison.getByLabel('Main contract evidence').selectOption('client_notice');
            await comparison.getByLabel('Company named').fill('Earlier Fixture');
            await comparison.getByLabel('Evidence date').fill('2026-01-01');
            await comparison.getByLabel('Company named').fill(t?'Fenbrook Build':'SecondFixture0');
            assert.equal(await comparison.getByLabel('Evidence date').inputValue(),'');
            await comparison.getByLabel('Evidence date').fill('2026-01-02');
            if(t) {
              await replacement.getByLabel('Bidder').fill('Fenbrook Build');
              await replacement.getByLabel('Quote ref and revision').fill('Q15');
              await replacement.getByLabel('Quote status').selectOption('submitted');
              await replacement.getByLabel('Record checked').fill('2026-01-02');
            }
            await button('Check awards').click();
            await follow.getByText(/Quote already submitted/).waitFor();
            assert.equal(await follow.getByRole('listitem').count(),1);
            assert.doesNotMatch(await follow.innerText(),/PrivateTenderFixture|Q12|Q15/);
            assert.doesNotMatch(await comparison.innerText(),/Documented win|Superseded by/);
            console.log('PASS award follow-up, separate bids and cleared prior evidence',i,t);
            await button('Clear and close').click();
            assert.equal(await comparison.count(),0);
            console.log('PASS private tender comparison',i,t);
            mark('buyer domain separation '+i+':'+t);
            // Local only. No uploads, research runs or decisions on real candidates.
            await p.route(app+'/api/workspace/research',async route=>{
              const request=route.request();
              if(request.method()!=='GET' || request.headers()['x-sitefinder-workspace']!==
                '20000000-0000-4000-8000-00000000000'+(t+1))return route.abort();
              const results=['first.test','second.test',null].map((domain,n)=>({
                id:'candidate'+n,name:'Local Reviewer '+t+'-'+n,title:'Buyer',domain,
                company:t?'Birch Roofing':'Alder Finishes',source:'https://example.test',
                decision:n===2?'rejected':'pending',kind:'website',confidence:0.75,
                comparison:'missing_from_both',emailStatus:'public_email_found',foundAt:'2026-01-02',
              }));
              if(t) results.push({...results[0],id:'award1',name:'Award Reviewer',company:'Fenbrook Build',domain:'winner.test'});
              await route.fulfill({json:{canReview:false,results}});
            },{times:t?2:1});
            const winner=drawer.getByRole('region',{name:'Main award research'});
            assert.equal(await winner.count(),t);
            if (t) {
              await winner.getByRole('button',{name:'Check buyers at award company'}).click();
              await winner.getByText('Award Reviewer · Buyer',{exact:true}).waitFor();
              assert.doesNotMatch(await winner.innerText(),/Local Reviewer/);
              assert.match(await winner.innerText(),/Keep the original quote with Hillmere Projects/);
              await winner.getByRole('button',{name:'Hide award research'}).click();
            }
            await button('Review potential buyers').click();
            const chooseDomain=drawer.getByRole('combobox',{name:'Company domain'});
            await chooseDomain.waitFor();
            assert.doesNotMatch(await drawer.innerText(),/Award Reviewer/);
            console.log('PASS award company and listed company kept separate',i,t);
            assert.doesNotMatch(await drawer.innerText(),/Local Reviewer/);
            await chooseDomain.selectOption('first.test');
            await drawer.getByText('Local Reviewer '+t+'-0 · Buyer',{exact:true}).click();
            assert.ok(!(await drawer.innerText()).includes('Local Reviewer '+t+'-1'));
            await button('Check buyer evidence').click();
            const packageName=drawer.getByRole('textbox',{name:'Trade package',exact:true});
            await packageName.fill('PrivateBuyerFixture'+t);
            assert.equal(await drawer.getByRole('combobox',{name:'Project for this check'}).count(),0);
            const check=drawer.getByRole('combobox',{name:'What did you check?'});
            await check.selectOption('authority');
            const source=drawer.getByRole('combobox',{name:'Evidence source'});
            assert.doesNotMatch(await source.innerText(),/Company directory|Employer confirmation/);
            assert.equal((await source.innerText()).includes('Verified CRM record'),t===0);
            await source.selectOption('tender');
            await drawer.getByRole('combobox',{name:'Finding',exact:true}).selectOption('yes');
            await drawer.getByLabel('Evidence date',{exact:true}).fill('2026-01-02');
            await drawer.getByLabel('Valid through',{exact:true}).fill('2026-01-01');
            assert.ok(await button('Add evidence to review').isDisabled());
            await drawer.getByLabel('Valid through',{exact:true}).fill('2026-01-03');
            await button('Add evidence to review').click();
            await drawer.getByText('Check freshness',{exact:true}).waitFor();
            await chooseDomain.selectOption('second.test');
            assert.ok(!(await drawer.innerText()).includes('Local Reviewer '+t+'-0'));
            assert.equal(await button('Close buyer check').count(),0);
            await drawer.getByText('Local Reviewer '+t+'-1 · Buyer',{exact:true}).click();
            await button('Check buyer evidence').click();
            assert.equal(await packageName.inputValue(),'');
            assert.equal(await button('Undo last entry').count(),0);
            await button('Hide company research').click();
            console.log('PASS private project buyer evidence and domain change',i,t);
          }
        }
        if(origin===app){
          const drawer=await p.getByRole('dialog').innerText();
          assert.ok(drawer.includes(t===0?'Alder Fixture':'Birch Fixture'));
        }
        assert.equal(await p.getByText(notes[1-t]).count(),0);
        if(origin===app && i<2){
          for(const value of ['Team '+t+' edited',notes[t]]){
            const action=(value===notes[t]?'restore':'edit')+' note '+t;
            mark(action+' draft');
            await button('Edit note').click();
            await p.getByLabel('Your draft').fill(value);
            mark(action+' save');
            await button('Save note').click();
            await p.getByText('Note saved.').waitFor();
            mark(action+' reopen');
            await p.keyboard.press('Escape');
            await button(names[t]).click();
            mark(action+' readback');
            await p.getByText(value,{exact:true}).waitFor(noteWait);
            console.log('PASS',action,'readback');
          }
        } else assert.equal(await button('Edit note').count(),0);
        await p.keyboard.press('Escape');
        mark('outage '+i+':'+t);
        await p.getByRole('searchbox').fill(names[t]);
        interrupt(true);
        await button('Refresh').click();
        await p.getByText(/Reconnecting to this workspace/).waitFor();
        assert.equal(await p.locator('table,[role=dialog]').count(),0);
        interrupt(false);
        await button(names[t]).waitFor();
        assert.equal(await p.getByRole('searchbox').inputValue(),names[t]);
        assert.equal(await button(names[1-t]).count(),0);
        if(origin===app){
          mark('partial feed '+i+':'+t);
          interrupt('history');
          await button('Refresh').click();
          await p.getByText(/Contact history unknown for/).waitFor();
          await p.getByRole('button',{name:/^All projects/}).click();
          const contactHistory=p.getByRole('combobox',{name:'Project contact history',exact:true});
          await contactHistory.selectOption('unknown');
          await p.getByText(/Previous contact is uncertain/).waitFor();
          await button(names[t]).waitFor();
          assert.equal(await button(names[1-t]).count(),0);
          const shown=p.locator('.metrics').getByText('Projects shown',{exact:true}).locator('..').locator('p').last();
          assert.equal(await shown.innerText(),String(await p.locator('tbody tr').count()));
          await p.getByRole('searchbox').fill(names[1-t]);
          await button(names[t]).waitFor({state:'hidden'});
          assert.equal(await button(names[1-t]).count(),0);
          assert.equal(await shown.innerText(),'0');
          await p.getByRole('searchbox').fill(names[t]);
          await button(names[t]).waitFor();
          assert.equal(await shown.innerText(),'1');
          assert.ok(await contactHistory.locator('option[value="no_contact_logged"]').isDisabled());
          assert.ok(await contactHistory.locator('option[value="contacted"]').isDisabled());
          assert.equal(await button('Mark reviewed').count(),0);
          await button('Reset').click();
          console.log('PASS unknown history visible during interruption, clean and contacted lists paused',i,t);
          await button('Shortlist').click();
          await p.getByText(/Shortlist paused/).waitFor();
          assert.equal(await p.locator('table').count(),0);
          interrupt(false);
          await button('Refresh').click();
          await p.getByLabel('Shortlist period').waitFor();
          await p.locator('table').waitFor();
          assert.equal(await p.getByText(/Shortlist paused/).count(),0);
          interrupt('history');
          await button('Refresh').click();
          await p.getByText(/Shortlist paused/).waitFor();
          for(const view of ['Daily review','Due or overdue','New, no contact','Contacted','In queue','Buyer research','Quotes to review']){
            await p.getByRole('button',{name:new RegExp('^'+view)}).click();
            await p.getByText(view+' paused.',{exact:false}).waitFor();
            assert.equal(await p.getByText(/No dated actions due/).count(),0);
            assert.equal(await p.locator('table').count(),0);
            assert.equal(await p.getByText(/No matching/).count(),0);
          }
          interrupt(false);
          await button('Refresh').click();
          await p.getByRole('group',{name:'Quote review dates'}).waitFor();
          await p.getByRole('button',{name:/^All projects/}).click();
          await button(names[t]).waitFor();
          assert.equal(await button(names[1-t]).count(),0);
        }
        mark('research '+i+':'+t);
        await button('Research').click();
        if(files || renderRevision){
          const domains=['alder.test','birch.test'];
          await p.locator('tbody').getByText(domains[t],{exact:true}).first().waitFor();
          assert.equal(await p.locator('tbody').getByText(domains[1-t],{exact:true}).count(),0);
          if(renderRevision && catchup){
            mark('buying role '+i+':'+t);
            const role=p.getByRole('combobox',{name:'Buying role'});
            await role.selectOption('qs');
            await p.getByText('No matching results.',{exact:true}).waitFor();
            await role.selectOption('procurement');
            await p.locator('tbody').getByText('Buyer',{exact:true}).first().waitFor();
            assert.equal(await p.locator('tbody').getByText(domains[1-t],{exact:true}).count(),0);
          }
          await p.locator('tbody button.name').first().click();
          await p.getByRole('dialog').getByText('Approved',{exact:true}).waitFor();
          if(renderRevision) assert.equal(await p.getByRole('button',{name:/^(Approve( finding)?|Reject|Investigate)$/}).count(),0);
          await p.keyboard.press('Escape');
        }else await p.getByText('No research results recorded in this workspace.').waitFor();
        if(origin===app && !renderRevision && !files && !buyers){
          mark('unmatched lookup '+i+':'+t);
          const teamCompanies=p.getByRole('combobox',{name:'Companies to research'});
          assert.deepEqual(await teamCompanies.locator('option').allTextContents(),['Team companies…','Fictional Firm '+t]);
          const comparison=p.getByRole('region',{name:'Team buyer research'});
          await p.getByRole('button',{name:'Buyer research by company · 1'}).click();
          const overview=await comparison.innerText();
          assert.ok(overview.includes(t?'Groundworks':'Flooring'));
          assert.ok(overview.includes(t?'Project manager':'Estimator'));
          assert.ok(overview.includes('No findings for this company name'));
          assert.ok(!overview.includes('Fictional Firm '+(1-t)));
          await comparison.getByRole('button',{name:'Check research for Fictional Firm '+t}).click();
          assert.equal(await comparison.count(),0);
          assert.equal(await p.getByRole('region',{name:'Company check'}).getByLabel('Trade package').inputValue(),t?'Groundworks':'Flooring');
          await p.getByRole('button',{name:'Clear company check',exact:true}).click();
          console.log('PASS team buyer overview and trade handoff',i,t);
          await teamCompanies.selectOption('Fictional Firm '+t);
          const companyCheck=p.getByRole('region',{name:'Company check'});
          assert.equal(await companyCheck.getByLabel('Exact company name').inputValue(),'Fictional Firm '+t);
          console.log('PASS selected workspace research company',i,t);
          await companyCheck.getByText('Before a paid lookup').click();
          await companyCheck.getByLabel('Proposed provider').selectOption('lusha');
          await companyCheck.getByText(/Verify a person at this company/).waitFor();
          assert.equal(await companyCheck.getByLabel('Recorded finding').count(),0);
          assert.equal(await companyCheck.getByRole('link').count(),0);
          console.log('PASS no invented person or paid lookup',i,t);
          // The baseline above has no findings. Supply one local response
          // for this selected workspace only, without seeding the database.
          mark('manual field check '+i+':'+t);
          const companyName='Fictional Firm '+t;
          await p.route(app+'/api/workspace/research',async route=>{
            const request=route.request();
            if(request.method()!=='GET' || request.headers()['x-sitefinder-workspace']!==
              '20000000-0000-4000-8000-00000000000'+(t+1))return route.abort();
            return route.fulfill({json:{canReview:false,results:[{
              id:'fixture',company:companyName,name:'Fixture Buyer '+t,title:t?'Project manager':'Estimator',domain:'name.test',
              source:'https://name.test',kind:'website',decision:'pending',comparison:'missing_from_both',
              emailStatus:'public_email_found',confidence:0.7,foundAt:'2026-01-02',
            }]}});
          },{times:1});
          await button('Refresh').click();
          await button('Fixture Buyer '+t).waitFor();
          mark('private company-only evidence '+i+':'+t);
          const showOverview=p.getByRole('button',{name:'Buyer research by company · 1'});
          await showOverview.click();
          assert.ok((await comparison.innerText()).includes('To review · '+(t?'Project manager':'Estimator')));
          assert.ok(!(await comparison.innerText()).includes('Fixture Buyer'));
          const sinceInput=comparison.getByLabel('Compare findings since');
          await sinceInput.fill('2026-01-02');
          await comparison.getByText(/1 since · 0 earlier · 0 undated/).waitFor();
          await sinceInput.fill('2026-01-03');
          await comparison.getByText(/0 since · 1 earlier · 0 undated/).waitFor();
          await showOverview.click();
          await button('Fixture Buyer '+t).click();
          const candidate=p.getByRole('dialog');
          await button('Check buyer evidence').click();
          const question=candidate.getByRole('combobox',{name:'What did you check?'});
          assert.equal(await question.locator('option').count(),1);
          await candidate.getByRole('combobox',{name:'Project for this check'}).selectOption('42');
          assert.equal(await question.locator('option').count(),2);
          await candidate.getByRole('textbox',{name:'Trade package'}).fill('PrivateBuyerFixture');
          assert.equal(await question.locator('option').count(),3);
          assert.equal(await candidate.getByRole('button',{name:/^(Approve( finding)?|Reject|Investigate)$/}).count(),0);
          await p.keyboard.press('Escape');
          await candidate.waitFor({state:'hidden'});
          console.log('PASS company-only, project and package checks',i,t);
          await button('Check a company').click();
          await companyCheck.getByLabel('Exact company name').fill(companyName);
          await companyCheck.getByRole('button',{name:t?'Groundworks':'Flooring',exact:true}).click();
          const titles=companyCheck.getByRole('region',{name:'Company target titles'});
          assert.match(await titles.innerText(),t?/Project manager/:/Estimator/);
          assert.match(await titles.innerText(),/1 to review/);
          await titles.getByText(/Review findings/).click();
          await titles.getByText('Earlier · 2 Jan 2026',{exact:true}).waitFor();
          console.log('PASS dated company overview and earlier finding',i,t);
          await titles.getByRole('button',{name:'Review finding for Fixture Buyer '+t}).click();
          await candidate.waitFor();
          await p.keyboard.press('Escape');
          await candidate.waitFor({state:'hidden'});
          console.log('PASS configured title and finding drawer',i,t);
          await companyCheck.getByText('Before a paid lookup').click();
          const select=(name,value)=>companyCheck.getByRole('combobox',{name,exact:true}).selectOption(value);
          await select('Proposed provider','lusha');
          await select('Recorded finding','fixture');
          await select('Requested field','email');
          await select('Person and employer','confirmed');
          await select('Owner and exclusions','checked');
          await select('Lookup history for this field','clear');
          const recordField=t?'Field in team records':'Current CRM field';
          assert.equal(await companyCheck.getByRole('combobox',{name:t?'Current CRM field':'Field in team records'}).count(),0);
          await select(recordField,'verified');
          await companyCheck.getByText(t?/Keep the verified value in your team records/:/Keep the verified CRM value/).waitFor();
          await select(recordField,'conflict');
          await companyCheck.getByText(t?/Resolve conflicting team records/:/Reconcile the conflicting CRM/).waitFor();
          await select(recordField,'missing');
          console.log('PASS configured record source, protected field and conflict',i,t);
          await companyCheck.getByText(/finding alone cannot establish/).waitFor();
          await companyCheck.getByText(/Check dated evidence of current employment/).waitFor();
          await select('Evidence source','employer');
          await select('Finding','no');
          await companyCheck.getByLabel('Evidence date').fill('2025-01-01');
          await companyCheck.getByLabel('Valid through').fill('2099-01-01');
          await companyCheck.getByRole('button',{name:'Add evidence to review'}).click();
          await companyCheck.getByText('Pause this lookup',{exact:true}).waitFor();
          await companyCheck.getByText('Evidence against',{exact:true}).waitFor();
          await companyCheck.getByRole('button',{name:'Undo last entry'}).click();
          await select('Evidence source','employer');
          await select('Finding','no');
          await companyCheck.getByLabel('Evidence date').fill('2025-01-01');
          await companyCheck.getByLabel('Valid through').fill('2025-01-02');
          await companyCheck.getByRole('button',{name:'Add evidence to review'}).click();
          await companyCheck.getByText('Pause this lookup',{exact:true}).waitFor();
          await companyCheck.getByText(/Resolve the contrary evidence/).waitFor();
          console.log('PASS expired contrary evidence still pauses lookup',i,t);
          await select('Project for this check','42');
          assert.equal(await companyCheck.getByText('Evidence against',{exact:true}).count(),0);
          await companyCheck.getByText(/Check this person’s involvement/).waitFor();
          console.log('PASS disputed employment pauses lookup and project change clears entries',i,t);
          await select('Lookup history for this field','pending');
          await companyCheck.getByText(/unfinished lookup/).waitFor();
          assert.equal(await companyCheck.getByRole('link').count(),0);
          await p.route(app+'/api/workspace/research',async route=>{
            const request=route.request();
            if(request.method()!=='GET' || request.headers()['x-sitefinder-workspace']!==
              '20000000-0000-4000-8000-00000000000'+(t+1))return route.abort();
            return route.fulfill({json:{canReview:true,results:null}});
          },{times:1});
          await button('Refresh').click();
          await p.getByText(/Research unavailable/).waitFor();
          assert.equal(await companyCheck.count(),0);
          assert.equal(await button('Fixture Buyer '+t).count(),0);
          assert.equal(await teamCompanies.count(),0);
          await button('Try again').click();
          await p.getByText('No research results recorded in this workspace.').waitFor();
          await teamCompanies.waitFor();
          console.log('PASS research refresh discards old review through error and retry',i,t);
          assert.equal(await companyCheck.count(),0);
          console.log('PASS simulated recorded field and pending attempt cleared on refresh',i,t);
          mark('signed-in connections '+i+':'+t);
          await button('Connections').click();
          if(i===2) await p.getByText('Only workspace administrators can verify test accounts.').waitFor();
          else await p.getByText('Not configured',{exact:true}).first().waitFor();
          const systems=p.getByRole('region',{name:'Team systems'});
          assert.deepEqual(await systems.locator('dd').allTextContents(),
            Array(3).fill(t?'No system configured':'External system'));
          assert.match(await systems.innerText(),t?/your team records/:/your CRM/);
          assert.equal(await button('Refresh test accounts').count(),i===2?0:1);
          console.log('PASS team systems distinct from administrator test accounts',i,t);
          assert.equal(await p.getByRole('region',{name:'Campaign review'}).count(),0);
          assert.equal(await p.getByRole('combobox',{name:'Campaign example'}).count(),0);
          assert.equal(await p.getByRole('button',{name:/^(Verify |Connect test |Compare company)/}).count(),0);
          console.log('PASS signed-in connections exclude offline campaign controls',i,t);
        }
        if(renderRevision){
          mark('Render sandbox '+i+':'+t);
          await button('Connections').click();
          if(i===2) await p.getByText('Only workspace administrators can verify test accounts.').waitFor();
          else {
            await p.getByText('Not configured',{exact:true}).first().waitFor();
            assert.equal(await p.getByText('Not configured',{exact:true}).count(),2);
          }
          assert.equal(await button('Open test file').count(),files?1:0);
          assert.equal(await p.getByRole('button',{name:/^(Verify |Connect test |Compare company)/}).count(),0);
        }
        if(files){
          mark('private file '+i+':'+t);
          if(!renderRevision)await button('Connections').click();
          await button('Open test file').click();
          const labels=['Synthetic alpha','Synthetic beta'];
          await p.getByText(labels[t],{exact:true}).waitFor();
          assert.equal(await p.getByText(labels[1-t],{exact:true}).count(),0);
          await button('Close file').click();
          assert.equal(await p.getByText(labels[t],{exact:true}).count(),0);
          console.log('PASS private file:',i,t);
        }
        await button('Switch workspace').click();
        console.log('PASS workspace, note, recovery, research:',i,t);
      }
      mark('logout '+i);
      await button('Sign out').click();
      await p.getByText('Signed out.').waitFor();
      assert.equal(await p.locator('table,[role=dialog]').count(),0);
      assert.equal(failed,false);
    }
}
