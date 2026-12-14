// Run from the checkout root. Bundle only the fictional preview, in memory.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'vite';

const {chromium}=createRequire(import.meta.url)('playwright');
const entry=resolve('mini-crm/src/preview.tsx');
process.env.SF_STANDARD_UI='1';
const {output}=await build({
  root:resolve('mini-crm'),logLevel:'error',
  plugins:[{name:'simulate-invalidation',enforce:'pre',transform(code,id){
    if(id!==entry)return;
    assert.ok(code.includes('<Register'));
    return code.replace('<Register','<Register subscribe={simulateUpdate}')+`
      function simulateUpdate(team, invalidate) {
        window.addEventListener('fixture-change',invalidate);
        return ()=>window.removeEventListener('fixture-change',invalidate);
      }`;
  }}],
  build:{write:false,rollupOptions:{input:entry}},
});
const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM});
try {
  const p=await browser.newPage({serviceWorkers:'block'});
  p.setDefaultTimeout(5000);
  await p.route('**/*',r=>r.abort());
  await p.setContent('<div id="root"></div>');
  await p.addStyleTag({content:output.find(f=>f.fileName.endsWith('.css')).source});
  await p.addScriptTag({type:'module',content:output.find(f=>f.isEntry).code});
  const button=name=>p.getByRole('button',{name,exact:true});
  for(const [team,name] of [['Alder Finishes','Greenbank Build'],['Birch Roofing','Northern Structures']]){
    await button(team).click();
    await button('Companies').click();
    const row=p.locator('tbody').getByRole('button',{name:new RegExp(name)});
    await row.click();
    const drawer=p.getByRole('dialog');
    const activity=drawer.getByRole('region',{name:'Project activity'});
    await activity.waitFor();
    await p.evaluate(()=>window.dispatchEvent(new Event('fixture-change')));
    await drawer.getByText(/Company activity may have changed/).waitFor();
    assert.equal(await activity.count(),0);
    assert.equal(await drawer.getByRole('button',{name:/Check project buyers/}).count(),0);
    await button('Close and refresh').click();
    await drawer.waitFor({state:'hidden'});
    await row.click();
    await activity.waitFor();
    await button('Show in project table').click();
    await drawer.waitFor({state:'hidden'});
    await button('Switch workspace').click();
    console.log('PASS deferred company refresh',team);
  }
} finally { await browser.close(); }
