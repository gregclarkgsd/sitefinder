// Offline demo only. No hosted data or external services.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL('../../../mini-crm/.local/SiteFinder.html',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM});
try {
  for (const [width,role] of [[1440,'Admin'],[390,'Viewer']]) {
    const page=await browser.newPage({viewport:{width,height:960},serviceWorkers:'block'});
    page.setDefaultTimeout(4500);
    const failures=[];
    page.on('pageerror',e=>failures.push(e.message));
    await page.route(/^https?:/,route=>{failures.push('external request');return route.abort()});
    const button=name=>page.getByRole('button',{name,exact:true});
    async function menu(){
      if(width<768) await button('Toggle navigation').click();
    }
    await page.goto(url.href);
    await page.getByRole('radio',{name:role}).check();
    for(const [team,jobs] of [
      ['Alder Finishes',[
        ['Old Library',/Westmere Build.*Sent to Phoenix Projects.*Unknown/s],
        ['Market Yard',null],
        ['New Wharf Studios',/Tender.*Not yet awarded.*Pricing for Phoenix Projects.*Unknown/s],
      ]],
      ['Birch Roofing',[['Civic Exchange',/Live.*Sent to Dales Build.*Q1 2027.*Alex Bell/s]]],
    ]) {
      await button(team).click();
      await menu();
      await button(/^Quotes to review/).click();
      for(const [job,expected] of jobs) {
        await button(job).click();
        const dialog=page.getByRole('dialog');
        await dialog.getByText('Quoting · internal review').waitFor();
        const panel=dialog.getByRole('region',{name:'Package review'});
        if(expected){
          const text=await panel.innerText();
          assert.match(text,expected);
          assert.doesNotMatch(text,team.startsWith('Alder')?/Dales Build|Alex Bell/:/Phoenix Projects|Westmere/);
          assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
          if (process.env.SF_PREVIEW_SCREENSHOTS && width === 1440) {
            await dialog.evaluate(async el => {
              await Promise.all(el.getAnimations().map(a => a.finished));
              await document.fonts.ready;
            });
            await panel.screenshot({path:process.env.SF_PREVIEW_SCREENSHOTS+'/'+job+'.png',animations:'disabled'});
          }
        } else {
          assert.equal(await panel.count(),0);
          await dialog.getByText('Do not contact',{exact:true}).waitFor();
        }
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
      }
      await menu();
      await button('Switch workspace').click();
      assert.deepEqual(failures,[]);
      console.log('PASS',team,role,width,'package review');
    }
    await page.close();
  }
} finally { await browser.close() }
