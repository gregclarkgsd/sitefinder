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
        ['Old Library',/Check contractor.*CCS listing.*Phoenix Projects.*Westmere Build.*Sent to Phoenix Projects.*Unknown/s],
        ['Market Yard',null],
        ['New Wharf Studios',/Tender.*No award recorded.*Pricing for Phoenix Projects.*Unknown/s],
      ]],
      ['Birch Roofing',[['Civic Exchange',/Live.*Sent to Dales Build.*Q1 2027.*Alex Bell/s]]],
    ]) {
      await button(team).click();
      await menu();
      await button(/^Quotes to review/).click();
      const stage=page.getByRole('combobox',{name:'Main contract',exact:true});
      assert.equal(await stage.inputValue(),'');
      const table=page.getByRole('table',{name:'Projects'});
      const dates=page.getByRole('group',{name:'Quote review dates'});
      const award=page.getByRole('combobox',{name:'Quote recipient and award'});
      assert.equal(await award.inputValue(),'');
      const alder=team.startsWith('Alder');
      for(const [key,job] of (alder ? [['different','Old Library'],['pricing','New Wharf Studios'],
        ['unknown','Market Yard']] : [['same','Civic Exchange']])){
        await award.selectOption(key);
        await button(job).waitFor();
        assert.equal(await table.locator('tbody tr').count(),key==='unknown'?2:1);
      }
      await award.selectOption(alder?'same':'different');
      await page.getByText('No matching quotes in this selection.').waitFor();
      await award.selectOption('');
      assert.equal(await dates.getByRole('button',{pressed:true}).count(),0);
      if(team.startsWith('Alder')){
        if(width===390) await button('Dark theme').click();
        for(const [label,job] of [['Overdue','Old Library'],['Today','New Wharf Studios'],
          ['Upcoming','Market Yard'],['No date','Station Quarter']]){
          await dates.getByRole('button',{name:label+' 1',exact:true}).click();
          await button(job).waitFor();
          assert.equal(await table.locator('tbody tr').count(),1);
          assert.equal(await dates.getByRole('button',{pressed:true}).count(),1);
        }
        await stage.selectOption('Live');
        await page.getByText('No matching quotes in this selection.').waitFor();
        await button('Clear date filter').click();
        assert.equal(await stage.inputValue(),'Live');
        await button('Old Library').waitFor();
        for(const [value,count,first] of [['check',1,'Old Library'],['Live',1,'Old Library'],
            ['Tender',1,'New Wharf Studios'],['Unknown',2,'Market Yard']]){
          await stage.selectOption(value);
          await button(first).waitFor();
          assert.equal(await table.locator('tbody tr').count(),count);
        }
        await stage.selectOption('');
        const search=page.getByRole('searchbox',{name:'Search projects'});
        await search.fill('westmere');
        await button('Old Library').waitFor();
        assert.equal(await table.locator('tbody tr').count(),1);
        assert.match(await table.innerText(),/Westmere Build · Check contractor/);
        await search.clear();
        const warning=table.getByRole('cell').filter({has:button('Market Yard')}).getByText('Do not contact');
        await warning.waitFor();
        const bounds=await warning.boundingBox();
        assert.ok(bounds && bounds.x>=0 && bounds.x+bounds.width<=width);
        if(process.env.SF_PREVIEW_SCREENSHOTS && width===1440) {
          await button('Market Yard').waitFor();
          await page.screenshot({path:process.env.SF_PREVIEW_SCREENSHOTS+'/quotes.png',animations:'disabled'});
        }
      } else {
        assert.doesNotMatch(await table.innerText(),/Westmere|Phoenix/);
        await stage.selectOption('check');
        await page.getByText('No matching quotes in this selection.').waitFor();
        await stage.selectOption('Live');
        assert.match(await table.innerText(),/Q1 2027/);
      }
      for(const [job,expected] of jobs) {
        await button(job).click();
        const dialog=page.getByRole('dialog');
        await dialog.getByText('Quoting · internal review').waitFor();
        const panel=dialog.getByRole('region',{name:'Package review'});
        if(expected){
          const text=await panel.innerText();
          assert.match(text,expected);
          if(job==='Old Library') await button('View CCS projects for Phoenix Projects').waitFor();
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
      await stage.selectOption('check');
      await menu();
      await button('Switch workspace').click();
      assert.deepEqual(failures,[]);
      console.log('PASS',team,role,width,'package review');
    }
    await page.close();
  }
} finally { await browser.close() }
