// Only used by the disposable --view-rollback runner. The earlier server,
// validators and loopback adapter come from a pinned Git tree.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {inboxRange,londonDay} from '../../../src/projectInbox.js';
import {validViewRevision} from '../../../src/registerPreferences.js';

const reader='9db6a53d02b4f8013f0f81b7d16f4a46c20d5c69';
export function installViewReader(root,node,files) {
  assert.match(node,/^sfexpiry[0-9a-f]{16}-node$/);
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'pipe',maxBuffer:4000000});
  git('merge-base','--is-ancestor',reader,'HEAD');
  git('diff','--exit-code',reader,'--','package.json','package-lock.json');
  const paths=files.filter(file=>!['node_modules','scripts/security/hosted'].includes(file));
  paths.push('scripts/security/hosted/local-api.mjs','scripts/security/hosted/prepare.mjs');
  const input=git('archive','--format=tar','--prefix=old-reader/',reader,'--',...paths);
  execFileSync('docker',['cp','-',node+':/fixture/'],{input,stdio:'pipe'});
  console.log('Installed private view reader',reader);
}

// Keep immutable bytes from the independently recovered 9db6a53 build.
// Never serve files supplied at runtime without verifying the entire set.
function oldAssets(dir) {
  const assets=new Map();
  const hash=data=>createHash('sha256').update(data).digest('hex');
  const files=[...readdirSync(join(dir,'assets')).map(name=>'assets/'+name),'index.html'].sort();
  assert.equal(files.length,8);
  const manifest=files.map(name=>{
    const body=readFileSync(join(dir,name));
    assets.set(name,body);
    return [name,body.length,hash(body)];
  });
  assert.equal(hash(JSON.stringify(manifest)),'caa0e1aa5aeb9f46d9eccb11243f8b3cc3facc68666000875aa79744d928ca74');
  return assets;
}

export async function checkViewFallback(sql,script,visit,previous,receipt,source,node,accounts) {
  const assets=process.env.SF_TEST_VIEW_DIST && oldAssets(process.env.SF_TEST_VIEW_DIST);
  assert.match(receipt,/^[0-9a-f]{64}$/);
  const change=(legacy,hash)=>sql(script.replace('{legacy}',String(legacy)).replace('{receipt}',hash));
  const intact=()=>sql(source+"select encode(sha256(convert_to(body,'UTF8')),'hex') from batch;")===receipt;
  assert.ok(intact());
  console.log(visit('unadapted',previous));
  assert.ok(intact());
  const stale=(receipt.startsWith('0')?'1':'0')+receipt.slice(1);
  assert.throws(()=>change(true,stale),/View fallback source changed/);
  assert.ok(intact());
  change(true,receipt);
  assert.throws(()=>change(false,stale),/View fallback source changed/);
  console.log('PASS changed snapshot refused on entry and exit without switching readers');
  const revisions=JSON.parse(visit('fallback',previous));
  assert.ok(Array.isArray(revisions) && revisions.length===3 && new Set(revisions).size===3 &&
    revisions.every(r=>validViewRevision(r) && !previous.includes(r)));
  console.log('PASS old reader, two teams, three owners, five UK periods, fixed dates and write refusal');
  if(assets) {
    const {walkWorkspace}=await import('./workspace-walkthrough.mjs');
    await walkWorkspace(node,accounts,false,false,false,assets);
  }
  change(false,receipt);
  assert.ok(intact());
  console.log(visit('returned',revisions));
  assert.ok(intact());
  console.log('PASS current reader, original entries and revisions intact, fallback edits refused');
}

export async function openOldViews(context,accounts,app,teams,names,mark) {
  for(const [i,t,width] of [[0,0,1366],[1,1,390],[2,0,390]]) {
    mark('fallback login '+i);
    const page=await context.newPage();
    await page.setViewportSize({width,height:940});
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(app+'/workspace/');
    await page.getByLabel('Email').fill(accounts[i].email);
    await page.getByLabel('Password').fill(accounts[i].password);
    await button('Sign in').click();
    await button(teams[t]).click();
    await button(names[t]).waitFor();
    const today=londonDay(Date.now());
    const expected=i===1?[['Private 1','last_week'],['Updates yesterday','yesterday'],['Fixed 1',null]]:
      [['Fixed '+i,null]];
    for(const [name,period] of expected) {
      mark('fallback filters '+i+' '+(period||'fixed'));
      await button('My views').click();
      const open=button('Open private view '+name);
      await open.waitFor();
      assert.equal(await page.getByRole('button',{name:/^Open private view /}).count(),i===1?6:2);
      await open.click();
      const dates=period?inboxRange({period},today):['2026-01-01','2026-01-31'];
      const inputs=page.locator('input[type=date]');
      await inputs.first().waitFor();
      assert.deepEqual(await inputs.evaluateAll(nodes=>nodes.map(n=>n.value)),dates);
      assert.equal(londonDay(Date.now()),today);
    }
    mark('fallback logout '+i);
    if(width<768)await button('Toggle navigation').click();
    await button('Sign out').click();
    await page.getByText('Signed out.').waitFor();
    await page.close();
    console.log('PASS earlier browser and server reopened private filters',i,width);
  }
}
