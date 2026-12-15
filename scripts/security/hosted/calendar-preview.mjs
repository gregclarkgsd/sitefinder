// Frozen fictional register only. Keep the browser outside the register zone.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';

const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL('../../../mini-crm/.local/SiteFinder.html',import.meta.url).href;
const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM});
try {
  for (const [time,previous,sunday,start,team,role,width,older] of [
    ['2026-03-29T22:59:30Z','2026-03-28','2026-03-29','2026-03-23','Alder Finishes','Admin',1366,3],
    ['2026-10-25T23:59:30Z','2026-10-24','2026-10-25','2026-10-19','Birch Roofing','Viewer',390,1],
  ]) {
    const page=await browser.newPage({viewport:{width,height:900},timezoneId:'America/Los_Angeles',serviceWorkers:'block'});
    const errors=[];
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const target=route.request().url();
      if(target===url || target.startsWith('data:'))return route.continue();
      errors.push('Unexpected network request');
      return route.abort();
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    const dates=async(from,to)=>{
      await page.waitForFunction(([a,b])=>{
        const [first,last]=document.querySelectorAll('input[type=date]');
        return first?.value===a && last?.value===b;
      },[from,to]);
    };
    const rowNames=()=>page.getByRole('table',{name:'Projects'}).locator('tbody tr').allInnerTexts();
    const save=async name=>{
      await button('My views').click();
      await page.getByLabel('View name').fill(name);
      await button('Save filters').click();
      await button('My views').click();
    };
    const open=async name=>{
      await button('My views').click();
      await button('Open view '+name).click();
    };
    await page.clock.install({time:new Date(time)});
    await page.goto(url);
    await page.getByRole('radio',{name:role}).check();
    await button(team).click();
    await button('First seen').first().click();
    await button('Yesterday').click();
    await dates(previous,previous);
    const arrivals=await rowNames();
    assert.equal(arrivals.length,2);
    await save('Recent');
    const input=page.locator('input[type=date]').first();
    await input.fill(start);
    await input.fill(previous);
    await save('Fixed');
    if(width<768)await button('Toggle navigation').click();
    await page.getByRole('button',{name:/^Updated in last 30 days/}).click();
    if(width<768)await page.getByRole('dialog').waitFor({state:'hidden'});
    await button('Yesterday').click();
    await dates(previous,previous);
    const updates=await rowNames();
    assert.equal(updates.length,older);
    for(const name of width===390?['Birch Hall','Canal Wharf']:['Alder Mill','Riverside Exchange'])
      assert.ok(arrivals.some(row=>row.includes(name)) && !updates.some(row=>row.includes(name)));
    await save('Changes');
    await open('Recent');
    await page.clock.fastForward(35000);
    await dates(sunday,sunday);
    assert.equal((await rowNames()).length,0);
    await open('Fixed');
    await dates(previous,previous);
    assert.equal(await button('Yesterday').getAttribute('aria-pressed'),'false');
    assert.deepEqual(await rowNames(),arrivals);
    await open('Changes');
    await dates(sunday,sunday);
    await button('Last week (Mon–Sun)').click();
    await dates(start,sunday);
    // The site first seen on Monday was updated on Saturday. In the week
    // view it belongs under new arrivals, even though it changed yesterday.
    const olderSites=team==='Alder Finishes'?['Willow Lane School','New Wharf Studios','Park Road Clinic']:[];
    const weekly=await rowNames();
    assert.equal(weekly.length,olderSites.length);
    for(const name of olderSites)assert.ok(weekly.some(row=>row.includes(name)));
    if(width<768)await button('Toggle navigation').click();
    await page.getByRole('button',{name:/^New last week/}).click();
    if(width<768)await page.getByRole('dialog').waitFor({state:'hidden'});
    const fresh=await rowNames();
    const newSites=team==='Alder Finishes'?['Alder Mill','Riverside Exchange','Foundry Court']:
      ['Birch Hall','Canal Wharf','Victoria Mills'];
    assert.equal(fresh.length,newSites.length);
    for(const name of newSites)assert.ok(fresh.some(row=>row.includes(name)));
    assert.deepEqual(errors,[]);
    console.log('PASS UK midnight, arrivals, older changes, saved and fixed ranges',time,role,width);
    await page.close();
  }
} finally {await browser.close()}
