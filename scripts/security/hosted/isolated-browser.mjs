// Serve only built files and a disposable local process. No browser route
// continues to a network service. No browser credentials go into reports.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {stageURL} from './prepare.mjs';
import {visit} from './workspace-walkthrough.mjs';
import {bridge} from './verify-browser.mjs';

const origin='http://127.0.0.1:10000';
const auth=stageURL('ezkqrrufvstfvbtrdjao');
const dist=fileURLToPath(new URL('../../../mini-crm/dist/',import.meta.url));

export async function isolatedBrowser(node,accounts){
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME},args:['--disable-background-networking']});
  const pipe=bridge(node,accounts,'--stage-browser');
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
    await visit(context,accounts,{origin,history:true,catchup:true,files:true,profiles:true,
      renderRevision:'a'.repeat(40),interrupt:value=>{offline=value},mark:name=>{phase=name}});
    if(failed)throw Error();
  }catch(error){
    const line=error.stack?.match(/workspace-walkthrough\.mjs:(\d+)/)?.[1];
    console.error('Isolated browser stopped during',phase,'at line',line??'unknown');
    throw Error('Isolated browser failed');
  }finally{
    try{await browser.close()}finally{await pipe.close()}
  }
}
