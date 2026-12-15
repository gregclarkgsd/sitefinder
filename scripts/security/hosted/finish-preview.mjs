// The self-contained demo is compiled separately. No network or live accounts.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const pageUrl=new URL('../../../mini-crm/.local/SiteFinder.html',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM});
try {
  for(const [width,role] of [[1440,'Admin'],[390,'Viewer']]){
    const page=await browser.newPage({viewport:{width,height:950},serviceWorkers:'block'});
    page.setDefaultTimeout(4500);
    const failures=[];
    page.on('pageerror',e=>failures.push(e.message));
    await page.route(/^https?:/,route=>{failures.push('external request');return route.abort()});
    const button=name=>page.getByRole('button',{name,exact:true});
    for(const [team,job,unknown,other] of [
      ['Alder Finishes','Alder Mill','Willow Lane School','Birch Hall'],
      ['Birch Roofing','Birch Hall','Eastgate College','Alder Mill'],
    ]){
      await page.goto(pageUrl.href);
      await page.getByRole('radio',{name:role}).check();
      await button(team).click();
      await button(job).waitFor();
      const quarter=page.getByLabel('Site finish quarter');
      const review=button('Mark reviewed');
      assert.equal(await review.count(),role==='Admin'?1:0);
      const wanted=await page.getByRole('row').filter({has:button(job)}).innerText();
      const [,n,year]=wanted.match(/Q([1-4]) (\d{4})/)??[];
      assert.ok(year);
      await quarter.selectOption(year+'-Q'+n);
      await button(job).waitFor();
      assert.equal(await button(unknown).count(),0);
      assert.equal(await button(other).count(),0);
      assert.equal(await review.count(),0);
      await button(job).click();
      const dialog=page.getByRole('dialog');
      await dialog.getByText(/Site completion only/).waitFor();
      assert.ok((await dialog.innerText()).includes('Q'+n+' '+year));
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await quarter.selectOption('unknown');
      await button(unknown).waitFor();
      assert.equal(await button(job).count(),0);
      await button('Reset').click();
      await button(job).waitFor();
      assert.equal(await quarter.inputValue(),'');
      assert.equal(await review.count(),role==='Admin'?1:0);
      if (width < 768) await button('Toggle navigation').click();
      await page.getByRole('button',{name:/^Needs review/}).click();
      await button('Email checks · 1').click();
      const alder=team.startsWith('Alder');
      const held=alder?'New Wharf Studios':'Civic Exchange';
      await button(held).waitFor();
      assert.equal(await page.locator('tbody tr').count(),1);
      await page.locator('tbody').getByText(alder?'Check reply':'Check send',{exact:true}).waitFor();
      await button(held).click();
      await dialog.getByText(alder?/possible reply/:/Do not retry/).waitFor();
      assert.match(await dialog.innerText(),/Email sent/);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.reload();
      await page.getByRole('radio',{name:role}).check();
      await button(team).click();
      await button(job).waitFor();
      if(role==='Admin'){
        const updated=page.getByRole('button',{name:/^Updated since my review/});
        const arrivals=page.getByRole('button',{name:/^Since my review/});
        await updated.click();
        await button('Last updated').waitFor();
        await button(team.startsWith('Alder')?'Foundry Court':'Victoria Mills').waitFor();
        assert.equal(await button(job).count(),0);
        assert.equal(await button(other).count(),0);
        assert.equal(await page.getByRole('table').locator('tbody tr').count(),team.startsWith('Alder')?3:1);
        const impact='This clears both lists: 2 new and '+(team.startsWith('Alder')?3:1)+' updated since your review.';
        await page.getByText(impact,{exact:true}).waitFor();
        let confirmation;
        page.once('dialog',async dialog=>{
          confirmation=dialog.message();
          await dialog.dismiss();
        });
        await review.click();
        assert.ok(confirmation.includes(impact));
        await arrivals.click();
        await button(job).waitFor();
        await page.getByText(impact,{exact:true}).waitFor();
        page.once('dialog',dialog=>dialog.accept());
        await review.click();
        await page.getByText(/No new projects since your review/).waitFor();
        await updated.click();
        await page.getByText(/No matching projects/).waitFor();
        // Emulate a workspace with an existing review but incomplete source history.
        const fault=await page.addInitScript(() => {
          const json=Response.json.bind(Response);
          Response.json=(body,init)=>{
            if(body?.projects?.length && body.lastImport?.reviewedThrough)
              delete body.projects[0].LastChangedAt;
            return json(body,init);
          };
        });
        await page.reload();
        await fault.dispose();
        await page.getByRole('radio',{name:role}).check();
        await button(team).click();
        await button(job).waitFor();
        await page.getByText(/Refresh before marking reviewed/).waitFor();
        assert.equal(await review.count(),0);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(failures,[]);
      console.log('PASS',team,role,width,'site finish, drawer, email checks, unknown, reset and personal review');
    }
    await page.close();
  }
} finally {await browser.close()}
