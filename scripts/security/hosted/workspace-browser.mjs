// Authorised synthetic staging walkthrough only. Browser never sees a service key.
import {createRequire} from 'node:module';
import {stageURL} from './prepare.mjs';
import {startApi} from './local-api.mjs';
import {matchesProfileMode} from './profile-checks.mjs';
import {visit} from './workspace-walkthrough.mjs';
import {base as renderOrigin,verifyTarget} from './render.mjs';

let phase='initialisation';
async function run({ref,key,accounts,history,renderRevision,profiles=false,catchup=false,files=false,buyers=false,updates=false,candidate}){
  const url=stageURL(ref);
  if(!process.connected || accounts.length!==3 || !/^sb_publishable_[\w-]+$/.test(key))throw Error();
  const {chromium}=createRequire(import.meta.url)('playwright');
  const rendered=renderRevision!==undefined;
  if(rendered){
    phase='Render identity';
    if(await verifyTarget({url,key,revision:renderRevision,files,profiles})!==catchup)throw Error();
  }
  if(candidate && (rendered || !(buyers || updates) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(candidate.base)))throw Error();
  const {server,base}=candidate ?? (rendered?{base:renderOrigin}:await startApi(ref,key,undefined,true,history===true));
  let browser,outage=false;
  try{
    browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
      env:{PATH:process.env.PATH,HOME:process.env.HOME}});
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(24000);
    await context.routeWebSocket('**/*',socket=>{
      const target=new URL(socket.url());
      if(target.origin===url.replace('https:','wss:') && target.pathname==='/realtime/v1/websocket')
        socket.connectToServer();
      else socket.close();
    });
    await context.route('**/*',async route=>{
      const req=route.request();
      const {origin,pathname}=new URL(req.url());
      if(origin===base && req.method()==='GET'){
        if(outage && pathname==='/api/projects')return route.fulfill({status:503,json:{}});
        if(rendered || candidate){
          if(pathname==='/workspace/config'){
            const response=await route.fetch({maxRedirects:0}).catch(()=>null);
            if(!response?.ok())return route.abort();
            const config=await response.json().catch(()=>null);
            if(!matchesProfileMode(config,profiles) || config?.url!==url || config.key!==key || config.stagingRevision!==(candidate?.revision ?? renderRevision) ||
                (config.stagingCatchup===true)!==catchup ||
                config.syntheticFile!==files || config.temporaryConnections!==false)return route.abort();
            return route.fulfill({response});
          }
          if(files && pathname==='/api/workspace/file')return route.continue();
          if(buyers && /^\/api\/(?:projects|workspace\/notes)\/4[34]$/.test(pathname))
            return route.continue();
          if(pathname==='/workspace/' || /^\/workspace\/assets\/[\w.-]+\.(js|css|woff2)$/.test(pathname) ||
              /^\/api\/(?:projects(?:\/42)?|workspace\/(?:access|notes\/42|research|connections))$/.test(pathname))
            return route.continue();
          return route.abort();
        }
        if(pathname.startsWith('/workspace/') || /^\/api\/(?:projects(?:\/42)?|workspace\/(?:access|notes\/42|research|connections|file))$/.test(pathname))
          return route.continue();
      }
      if(origin===url && (
        (req.method()==='GET' && pathname==='/rest/v1/tenants') ||
        (req.method()==='POST' && ['/auth/v1/token','/auth/v1/logout'].includes(pathname))
      ))return route.continue();
      return route.abort();
    });
    try {
      await visit(context,accounts,{origin:base,files:!rendered||files,renderRevision:candidate?.revision ?? renderRevision,profiles,catchup,buyers,updates,history:rendered||!!candidate||history===true,
        interrupt:v=>{outage=v},mark:v=>{phase=v}});
    } catch (error) {
      // Only print test milestones and line numbers, never page contents or credentials.
      const line=error.stack?.match(/workspace-walkthrough\.mjs:(\d+):/)?.[1];
      if(line)console.error('Workspace walkthrough line',line);
      throw error;
    }
    if(rendered){
      phase='Render final revision';
      if(await verifyTarget({url,key,revision:renderRevision,files,profiles})!==catchup)throw Error();
    }
  }finally{
    try{
      const page=browser?.contexts()[0]?.pages()[0];
      if(page){
        outage=false;
        // A modal hides the sidebar from the accessibility tree. Close the
        // synthetic read-only drawer before looking for Sign out on failure.
        if(await page.getByRole('dialog').first().isVisible()){
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').first().waitFor({state:'hidden',timeout:4000});
        }
        const logout=page.getByRole('button',{name:'Sign out',exact:true});
        if(await logout.isVisible()){
          // The signed-out notice can render before Auth has revoked the session.
          const [response]=await Promise.all([
            page.waitForResponse(r=>r.request().method()==='POST' &&
              new URL(r.url()).origin===url && new URL(r.url()).pathname==='/auth/v1/logout',
              {timeout:12000}),
            logout.click({timeout:4000}),
          ]);
          if(!response.ok())throw Error('Fixture logout not confirmed');
          await page.getByText('Signed out.').waitFor({timeout:8000});
        }
      }
    }finally{
      await browser?.close();
      server?.close();
      server?.closeAllConnections();
    }
  }
}

export async function visitBrowser(input){
  try{
    await run(input);
  }catch(error){
    if(error?.name==='TimeoutError')console.error('Browser step timed out');
    if(error?.code==='ERR_ASSERTION')console.error('Browser assertion failed');
    console.error('Stopped during',phase,'— verify staging sessions before retrying.');
    throw Error('Workspace browser failed');
  }
}
