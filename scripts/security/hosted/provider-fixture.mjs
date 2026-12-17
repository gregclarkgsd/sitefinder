// Hosted synthetic Auth only. Provider consent and all provider HTTP are fixtures.
// The parent supplies the staging publishable key and three disposable logins via IPC.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {stageURL} from './prepare.mjs';
import {launch} from './provider-ui.mjs';
import {exerciseInbox} from './inbox-preview.mjs';

const origin='https://localhost:5243';
const teams=['Alder Finishes (synthetic)','Birch Roofing (synthetic)'];
const uuid=n=>'50000000-0000-4000-8000-00000000000'+n;
const address=n=>'team'+n+'@example.test';
const subject=n=>'123456'+n;
const fixtureClient='123456.apps.googleusercontent.com';

function localCertificate(){
  const pem=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes',
    '-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost',
    '-keyout','-','-out','-'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
  const cert=pem.match(/-----BEGIN CERTIFICATE-----[^]*?-----END CERTIFICATE-----/)[0];
  const key=pem.match(/-----BEGIN PRIVATE KEY-----[^]*?-----END PRIVATE KEY-----/)[0];
  const spki=new X509Certificate(cert).publicKey.export({format:'der',type:'spki'});
  return {cert,key,pin:createHash('sha256').update(spki).digest('base64')};
}

function comparison(target,opts,n) {
  const companies=target.pathname==='/v2/objects/companies/records/query';
  assert.equal(opts.method,'POST');
  assert.deepEqual(JSON.parse(opts.body),{
    filter:companies?{domains:{domain:{$eq:'example.test'}}}
      :{email_addresses:{email_address:{$eq:'same@example.test'}}},
    limit:2,offset:0,
  });
  const id={workspace_id:uuid(n),record_id:uuid(companies?4:5)};
  const values=companies?{domains:[{domain:'example.test',active_until:null}]}:{
    email_addresses:[{email_address:'same@example.test',active_until:null}],
    company:[{target_object:'companies',target_record_id:uuid(n==='1'?4:6),active_until:null}],
  };
  return Response.json({data:[{id,values}]});
}

function transport(stage,reads,deadline){
  const send=globalThis.fetch;
  return async (url,opts)=>{
    const target=new URL(url);
    if(target.origin===stage && ['/auth/v1/user','/rest/v1/tenant_members','/rest/v1/ccs_projects'].includes(target.pathname)
        && (opts.method||'GET')==='GET') return send(url,{...opts,redirect:'error'});
    const auth=new Headers(opts.headers).get('authorization');
    const form=opts.body instanceof URLSearchParams ? opts.body : null;
    const n=(form?.get('code')||form?.get('refresh_token')||auth||'').slice(-1);
    assert.ok(n==='1'||n==='2');
    switch(target.href){
      case 'https://app.attio.com/oauth/token':
        return Response.json({access_token:'synthetic-crm-token-'+n});
      case 'https://api.attio.com/v2/self':
        return Response.json({active:true,scope:'record_permission:read object_configuration:read',client_id:uuid(3),
          token_type:'Bearer',exp:deadline(),aud:uuid(3),iss:'attio.com',token_level:'workspace',workspace_id:uuid(n)});
      case 'https://api.attio.com/v2/objects/companies/records/query':
      case 'https://api.attio.com/v2/objects/people/records/query':
        assert.equal(auth,'Bearer synthetic-crm-token-'+n);
        reads.push(n+':'+target.pathname.split('/')[3]);
        return comparison(target,opts,n);
      case 'https://oauth2.googleapis.com/token':
        return Response.json({scope:'openid email https://www.googleapis.com/auth/gmail.metadata',
          token_type:'Bearer',expires_in:3600,access_token:'synthetic-mail-access-'+n,refresh_token:'synthetic-mail-refresh-'+n});
      case 'https://openidconnect.googleapis.com/v1/userinfo':
        return Response.json({email_verified:true,email:address(n),sub:subject(n)});
      case 'https://gmail.googleapis.com/gmail/v1/users/me/profile':
        return Response.json({emailAddress:address(n)});
      default: throw Error('Unexpected destination');
    }
  };
}

let phase='setup';
async function run({ref,key,accounts,provider}){
  assert.ok(['attio','gmail'].includes(provider) && accounts.length===3);
  const stage=stageURL(ref);
  const mail=provider==='gmail';
  const brand=mail?'Google':'Attio';
  const target=mail?'test mailbox':'test workspace';
  const identity=n=>mail?{address:address(n),subject:subject(n)}:{workspace:uuid(n)};
  const {chromium}=createRequire(import.meta.url)('playwright');
  const {cert,key:localKey,pin}=localCertificate();
  const reads=[];
  let shorten=false;
  globalThis.fetch=transport(stage,reads,()=>shorten ? Math.floor(Date.now()/1000)+9 : null);
  const server=await launch({cert,key:localKey,provider,publishableKey:key,
    client:{clientId:mail?fixtureClient:uuid(3),clientSecret:'synthetic-client-secret'},
    ...(!mail?{compareFixture:true}:{}),alder:identity(1),birch:identity(2)});
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM,
      args:['--ignore-certificate-errors-spki-list='+pin],
      env:{PATH:process.env.PATH,HOME:process.env.HOME}});
    const context=await browser.newContext({serviceWorkers:'block'});
    context.setDefaultTimeout(18000);
    let code,redirects=0;
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===origin)return route.continue();
      if(url.origin===stage && (
        (req.method()==='GET' && url.pathname==='/rest/v1/tenants') ||
        (req.method()==='POST' && ['/auth/v1/token','/auth/v1/logout'].includes(url.pathname))
      ))return route.continue();
      const consent=mail?'https://accounts.google.com/o/oauth2/v2/auth':'https://app.attio.com/authorize';
      if(req.method()==='GET' && url.origin+url.pathname===consent && code){
        const back=origin+'/workspace/'+brand.toLowerCase()+'/callback';
        if(url.searchParams.get('redirect_uri')!==back)return route.abort();
        const state=url.searchParams.get('state');
        if(!/^[\w-]{43}$/.test(state))return route.abort();
        const response=code==='denied'?'error=access_denied':'code=synthetic-'+code;
        code=null;
        return route.fulfill({status:302,headers:{location:back+'?state='+state+'&'+response}});
      }
      return route.abort();
    });
    const p=await context.newPage();
    context.on('response',res=>{
      if(res.status()===303 && res.url().startsWith(origin+'/workspace/'+brand.toLowerCase()+'/callback?')) redirects++;
    });
    const button=name=>p.getByRole('button',{name,exact:true});
    await p.goto(origin+'/workspace/');
    for(const [i,account] of accounts.entries()){
      phase='login '+i;
      await p.getByLabel('Email').fill(account.email);
      await p.getByLabel('Password').fill(account.password);
      await button('Sign in').click();
      try{
        await p.getByText('Choose a workspace').waitFor();
        for(const t of i===2?[0,1]:[i]){
          phase='connections '+i+':'+t;
          await button(teams[t]).click();
          await button('Connections').click();
          const compare=button('Compare company and person');
          const inbox=p.getByRole('region',{name:'Test inbox'});
          if(i===2){
            await p.getByText('Only workspace administrators can verify test accounts.').waitFor();
            assert.equal(await button('Connect '+target).count(),0);
            assert.equal(await compare.count(),0);
            assert.equal(await inbox.count(),0);
            await button('Switch workspace').click();
            console.log('PASS',brand,'viewer excluded',t);
            continue;
          }
          await button('Connect '+target).waitFor();
          assert.equal(await compare.count(),0);
          if(mail){
            phase='test inbox '+t;
            await exerciseInbox(inbox,t);
          }
          for(const attempt of ['denied',2-t,1+t,...(mail?[]:['expiry'])]){
            phase='consent '+t+':'+attempt;
            const expiry=attempt==='expiry';
            code=expiry?1+t:attempt;
            await button('Connect '+target).click();
            const opened=context.waitForEvent('page');
            await p.getByText('Continue to '+brand+' in a new tab').click();
            const popup=await opened;
            const denied=attempt==='denied';
            phase='callback '+t+':'+attempt;
            await popup.getByText(denied?/Account not connected/:/Return to the original/).waitFor();
            assert.equal(popup.url(),origin+'/workspace/'+brand.toLowerCase()+(denied?'/incomplete':'/returned'));
            await popup.close();
            await p.bringToFront();
            phase='return '+t+':'+attempt;
            await button('Reload status').click();
            if(denied){
              await p.getByText('Consent was not granted.').waitFor();
              await button('Cancel').click();
              continue;
            }
            await button('Finish connection').click();
            if(!expiry && attempt!==1+t){
              await p.getByText(/Could not confirm this account/).waitFor();
              await button('Reload status').click();
              continue;
            }
            phase='verify '+t;
            shorten=expiry && t===0;
            await button('Verify '+target).click();
            await p.getByText(/Identity matched at/).waitFor();
            if(!mail){
              phase='employer comparison '+t;
              shorten=expiry && t===1;
              await compare.click();
              const result=p.getByText(t?'Conflicting company link':'Linked to this company',{exact:true});
              await result.or(p.getByText(/Comparison unavailable/)).waitFor();
              assert.ok(await result.isVisible());
              assert.equal(await p.getByText('One exact match',{exact:true}).count(),2);
              console.log('PASS Attio fixed contact:',t?'conflict':'linked');
            }else assert.equal(await compare.count(),0);
            shorten=false;
            if(!expiry)await button('Disconnect from SiteFinder').click();
            else phase='shorter pairing deadline '+t;
            await button('Connect '+target).waitFor();
            assert.equal(await button('Verify '+target).count(),0);
            assert.equal(await compare.count(),0);
            assert.equal(await p.getByText('One exact match',{exact:true}).count(),0);
            console.log('PASS',brand,expiry?'shorter deadline cleared comparison':'denied, swapped, paired, verified, disconnected',t);
          }
        }
      }finally{
        const logout=button('Sign out');
        if(await logout.isVisible()){
          await logout.click();
          await p.getByText('Signed out.').waitFor();
        }
      }
    }
    assert.equal(redirects,mail?6:8);
    assert.deepEqual(reads,mail?[]:['1','1','2','2'].flatMap(n=>[n+':companies',n+':people']));
    console.log('PASS',brand,redirects,'HTTPS callback redirects; three logouts');
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}

try{
  assert.ok(process.connected);
  await run((await once(process,'message'))[0]);
}catch{
  console.error('Stopped at',phase,'— check staging sessions before retrying.');
  process.exitCode=1;
}finally{
  if(process.connected)process.disconnect();
}
