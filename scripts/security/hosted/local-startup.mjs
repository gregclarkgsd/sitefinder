// Local candidate only. Intercept every browser request, never sign in.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {loadRoutes} from './local-api.mjs';
import {stagingEnvironment} from '../../../deploy/staging-environment.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const host='https://sitefinder-workspace-staging.onrender.com';
const alternate='https://sitefinder-workspace-staging-fixture.onrender.com';
const app=await loadRoutes(stagingEnvironment({
  RENDER:'true',RENDER_SERVICE_NAME:'sitefinder-workspace-staging',RENDER_EXTERNAL_URL:host,
  RENDER_GIT_REPO_SLUG:'gregclarkgsd/sitefinder',RENDER_GIT_BRANCH:'codex/project-register',
  RENDER_GIT_COMMIT:'2'.repeat(40),SITEFINDER_STAGING_PUBLISHABLE_KEY:'sb_publishable_fixture',
  SITEFINDER_STAGING_FILES:'read-only',SITEFINDER_STAGING_CATCHUP:'read-only',
  SITEFINDER_STAGING_PROFILES:'synthetic-v1',
}));
const server=createServer(app).listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const send=globalThis.fetch;
globalThis.fetch=()=>{throw Error('External request blocked')};
let browser;
try {
  const local=async path=>{
    const res=await send(base+path,{redirect:'error'});
    assert.equal(res.status,200);
    return res;
  };
  const settings=await (await local('/workspace/config')).json();
  browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
    env:{PATH:process.env.PATH,HOME:process.env.HOME},args:['--disable-background-networking']});
  const checks=[
    ['original',{},true],['alias',{},true,alternate],['profiles off',{stagingProfiles:undefined},true],
    ['optional fixtures off',{stagingProfiles:undefined,stagingCatchup:false,syntheticFile:false},true],
    ['insecure origin',{},false,host.replace('https:','http:')],
    ['other port',{},false,host+':8443'],
    ['missing revision',{stagingRevision:undefined}],['invalid revision',{stagingRevision:'wrong'}],
    ['alias without pin',{stagingRevision:null},false,alternate],
    ['wrong project',{url:'https://other.supabase.co'}],['pairing',{temporaryConnections:true}],
    ['missing pairing state',{temporaryConnections:undefined}],['wrong file flag',{syntheticFile:'yes'}],
    ['unknown profiles',{stagingProfiles:'unknown'}],['missing script',{stagingEntry:undefined}],
    ['different script',{stagingEntry:'/workspace/assets/previous.js'}],['other script origin',{stagingEntry:alternate+settings.stagingEntry}],
    ['profiles without history',{stagingCatchup:false}],['profiles without files',{syntheticFile:false}],
    ['wrong key type',{key:['sb_publishable_fake']}],
    ['regular contractor',{stagingEntry:undefined,stagingRevision:undefined,stagingProfiles:undefined,
      url:'https://other.supabase.co',syntheticFile:false,stagingCatchup:false},true,'https://contractor.test'],
  ];
  const failures=[];
  for (const [name,patch,allowed=false,origin=host] of checks){
    const context=await browser.newContext({serviceWorkers:'block'});
    let unexpected=0;
    // Chromium can upgrade an HTTP navigation before the route sees it.
    // Intercept the HTTPS form locally too. Only HTTPS may show a form.
    const http=origin===host.replace('https:','http:');
    try{
      await context.routeWebSocket('**/*',socket=>{unexpected++;socket.close()});
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),path=url.pathname;
        if(req.method()==='GET' && (url.origin===origin || (http && url.origin===host)) && !url.search){
          if(path==='/workspace/config')return route.fulfill({json:{...settings,...patch}});
          if(path==='/workspace/' || /^\/workspace\/assets\/[\w.-]+\.(js|css|woff2)$/.test(path)){
            const res=await local(path);
            return route.fulfill({contentType:res.headers.get('content-type'),body:Buffer.from(await res.arrayBuffer())});
          }
        }
        unexpected++;
        await route.abort();
      });
      const page=await context.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(origin+'/workspace/');
      const login=page.locator('input[type=password]'),warning=page.getByRole('alert');
      await login.or(warning).waitFor();
      const visible=await login.isVisible();
      const upgraded=http && new URL(page.url()).origin===host;
      if (visible!==(allowed || upgraded)) failures.push(name);
      else if(!visible){
        assert.equal(await page.locator('input').count(),0);
        assert.match(await warning.innerText(),/Workspace unavailable/);
      } else if(origin===host || origin===alternate || upgraded){
        assert.match(await page.locator('form').innerText(),/Staging · Read-only · 2222222/);
      } else assert.match(await page.locator('form').innerText(),/contractor account/);
      assert.equal(unexpected,0);
      console.log(name,upgraded?'upgraded to HTTPS':visible?'form':'stopped');
    }finally{await context.close()}
  }
  assert.deepEqual(failures,[]);
  console.log('PASS startup checks with no sign-in or external requests');
}finally{
  await browser?.close();
  server.close();
  server.closeAllConnections();
  globalThis.fetch=send;
}
