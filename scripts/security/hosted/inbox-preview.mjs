import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

export async function exerciseInbox(inbox,t){
  const click=name=>inbox.getByRole('button',{name,exact:true}).click();
  const status=inbox.getByRole('status');
  const labels=async (first,second)=>{
    assert.deepEqual(await status.locator('strong').allTextContents(),[first,second]);
  };
  const none='No contact logged', blocked='Do not contact';
  await inbox.getByText(t?'Sample Court':'Sample Wharf',{exact:true}).waitFor();
  await labels(none,none);
  await inbox.getByRole('combobox').selectOption('timing');
  await click('Save to test inbox');
  await labels(none,none);
  await click('Simulate queue');
  await labels('In queue','Check other job');
  await status.getByText(/Nothing sent/).waitFor();
  await click('Simulate buyer reply');
  await labels('Reply received','Check other job');
  await click('Simulate opt-out');
  await labels(blocked,blocked);
  await status.getByText(/earlier reply still counts/).waitFor();
  await click('Reset exercise');
  await click('Save to test inbox');
  await click('Simulate queue');
  await click('Simulate opt-out');
  await labels(blocked,blocked);
  assert.doesNotMatch(await status.innerText(),/earlier reply/);
  console.log('PASS test inbox: draft, queue, reply, shared opt-out with and without prior contact',t);
}

// Reuse the signed-in exercise on the standalone fictional demo, offline.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.SF_TEST_CHROMIUM});
  try {
    for (const width of [1440,390]) {
      const page=await browser.newPage({viewport:{width,height:960},serviceWorkers:'block'});
      page.setDefaultTimeout(5000);
      const failures=[];
      page.on('pageerror',error=>failures.push(error.message));
      await page.route(/^https?:/,route=>{failures.push('external request');return route.abort()});
      const click=name=>page.getByRole('button',{name,exact:true}).click();
      await page.goto(new URL('../../../mini-crm/.local/SiteFinder.html',import.meta.url).href);
      for (const role of ['Admin','Viewer']) {
        await page.getByRole('radio',{name:role}).check();
        for(const [t,team] of ['Alder Finishes','Birch Roofing'].entries()){
          await click(team);
          if(width<768)await click('Toggle navigation');
          await click('Connections');
          const inbox=page.getByRole('region',{name:'Test inbox'});
          if(role==='Admin'){
            await exerciseInbox(inbox,t);
            assert.ok(await inbox.evaluate(el=>el.scrollWidth<=el.clientWidth));
          }else{
            await page.getByText('Only workspace administrators can verify test accounts.').waitFor();
            assert.equal(await inbox.count(),0);
          }
          if(width<768)await click('Toggle navigation');
          await click('Switch workspace');
        }
      }
      assert.deepEqual(failures,[]);
      console.log('PASS inbox admin and viewer separation',width);
      await page.close();
    }
  } finally {await browser.close()}
}
