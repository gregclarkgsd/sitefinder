import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import express from 'express';

// Import the actual route stack without binding the production listener,
// warming external caches or inheriting credentials from the developer.
test('API, MCP and research credentials stay separate', async t => {
  const token = 'synthetic-mcp';
  const env = process.env;
  process.env = {
    NODE_ENV: 'production',
    VITE_SUPABASE_URL: 'https://fixture.invalid',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'fixture-browser',
    SUPABASE_SECRET_KEY: 'fixture-server',
    RESEARCH_AGENT_INGEST_TOKEN: 'synthetic-worker',
    SITEFINDER_MCP_TOKEN_SHA256: createHash('sha256').update(token).digest('hex'),
  };
  t.after(() => { process.env = env; });
  const request = globalThis.fetch;
  const unexpected = [];
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  let feed = [{Id:'site42', Name:'Synthetic', LaId:'City of London'}];
  let scheduleAvailable = true;
  let markerReads = 0, scheduleReads = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    if (target.hostname === 'ccsfilestore.blob.core.windows.net') {
      markerReads++;
      return Response.json(feed);
    }
    if (target.origin === 'https://fixture.invalid') {
      if (target.pathname === '/rest/v1/ccs_project_schedule') {
        scheduleReads++;
        if (!scheduleAvailable) return Response.json({message:'private error'}, {status:403});
        return Response.json([{project_id:'site42',site_end_date:'2027-01-01'}],{headers:{'Content-Range':'0-0/1'}});
      }
      if (target.pathname === '/auth/v1/user') {
        const auth = new Headers(init.headers).get('authorization');
        const user = {id:'fixture', email:'fixture@GSDecorating.com',
          is_anonymous:false, email_confirmed_at:new Date(clock - 60_000).toISOString()};
        switch (auth) {
          case 'Bearer synthetic-user': return Response.json(user);
          case 'Bearer anonymous': return Response.json({...user, is_anonymous:true});
          case 'Bearer unknown-type': return Response.json({...user, is_anonymous:undefined});
          case 'Bearer invalid-date': return Response.json({...user, email_confirmed_at:'invalid'});
          case 'Bearer pending-date': return Response.json({...user,email_confirmed_at:new Date(clock+60_000).toISOString()});
          case 'Bearer unconfirmed': return Response.json({...user, email_confirmed_at:null,
            user_metadata:{email_verified:true}});
          case 'Bearer no-id': return Response.json({...user, id:null});
          case 'Bearer malformed': return Response.json({...user, email:'a@example.test@gsdecorating.com'});
          default: return Response.json({...user, email:'other@example.test'});
        }
      }
    }
    unexpected.push(target.pathname);
    throw new Error('Unexpected outbound operation');
  });
  let app;
  t.mock.method(express.application, 'listen', function () { app = this; });
  let maintain;
  t.mock.method(globalThis, 'setInterval', (callback,ms) => {
    if (ms === 60_000) maintain = callback;
    return {unref() {}};
  });
  await import('./server.js');
  const server = createServer(app);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function check(path, expected, bearer, method='GET', extra={}) {
    const headers = {...extra};
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    const response = await request(base + path, {headers,method});
    await response.text();
    assert.equal(response.status, expected, path + ' ' + bearer);
    return response;
  }
  await check('/api/projects',401);
  await check('/api/projects/123',401);
  await check('/mcp',401,undefined,'POST');
  await check('/mcp',403,token,'POST',{Origin:'https://other.invalid'});
  for (const bearer of ['other-user','anonymous','unknown-type','unconfirmed','invalid-date','pending-date','no-id','malformed']) {
    await check('/api/projects',401,bearer);
    await check('/mcp',401,bearer,'POST');
    await check('/api/research/runs',401,bearer,'POST');
  }
  for (const selection of ['', '10000000-0000-4000-8000-000000000042']) {
    const headers = {'X-SiteFinder-Workspace':selection};
    for (const bearer of [token,'synthetic-user']) {
      await check('/api/projects',403,bearer,'GET',headers);
      await check('/mcp',403,bearer,'POST',headers);
      await check('/api/research/runs',403,bearer,'POST',headers);
    }
  }
  const authorised = await check('/api/projects',200,'synthetic-user');
  assert.match(authorised.headers.get('cache-control'),/no-store/);
  await check('/api/projects',200,token);
  await check('/api/research/runs',403,token,'POST');
  await check('/api/research/worker/claim',401,token,'POST');
  await check('/api/research/ingest',401,'synthetic-user','POST');
  await check('/api/projects',401,'synthetic-worker');
  const list = async () => (await request(base+'/api/projects',{headers:{Authorization:'Bearer '+token}})).json();
  const original = await list();
  assert.equal(original.stale,false);
  assert.deepEqual(original.scheduleComparison,{state:'aligned',matched:1,markersOnly:0,
    scheduleOnly:0,outsideTarget:0,markersReadAt:clock,scheduleReadAt:clock});
  const subset=await request(base+'/api/projects?q=Synthetic',{headers:{Authorization:'Bearer '+token}});
  assert.equal(Object.hasOwn(await subset.json(),'scheduleComparison'),false);
  assert.equal(original.projects[0].SiteEndDate,'2027-01-01');
  const health = async () => (await request(base+'/health')).json();
  assert.equal(Object.hasOwn(await health(),'scheduleComparison'),false);
  assert.deepEqual([markerReads,scheduleReads],[1,1]);
  // No foreground list reads for 28 minutes. A poll does not mean a fetch.
  clock += 12 * 60_000;
  await maintain();
  assert.deepEqual([markerReads,scheduleReads],[1,1]);
  clock += 60_000;
  await maintain();
  assert.equal((await health()).scheduleCacheAt,clock);
  assert.deepEqual([markerReads,scheduleReads],[1,2]);
  clock += 15 * 60_000;
  scheduleAvailable=false;
  await Promise.all([maintain(), maintain()]);
  const failed=await health();
  assert.equal(failed.markerCacheAt,clock);
  assert.equal(failed.scheduleCacheStatus,'stale');
  assert.equal(failed.scheduleCacheLastAttemptAt,clock);
  assert.deepEqual([markerReads,scheduleReads],[2,3]);
  await maintain();
  assert.deepEqual([markerReads,scheduleReads],[2,3]);
  scheduleAvailable=true;
  assert.equal((await list()).stale,false);
  assert.equal((await health()).scheduleCacheStatus,'ready');
  assert.deepEqual([markerReads,scheduleReads],[2,4]);
  const refreshed=await list();
  assert.equal(refreshed.scheduleComparison.markersReadAt,refreshed.scheduleComparison.scheduleReadAt);
  clock += 31 * 60_000;
  for (feed of [[], {}, [null], [{Id:'site99',LaId:'Outside'}]]) {
    assert.deepEqual(await list(), {...refreshed, stale:true,scheduleComparison:null});
    const health = await (await request(base+'/health')).json();
    assert.equal(health.markerCacheStatus,'stale');
    assert.equal(health.markerCacheLastError,'Refresh failed');
  }
  feed = [{Id:'site43', Name:'Recovered', LaId:'City of London'}];
  const recovered = await list();
  assert.equal(recovered.stale,false);
  assert.equal(recovered.projects[0].Id,'site43');
  assert.deepEqual(recovered.scheduleComparison,{state:'different',matched:0,markersOnly:1,
    scheduleOnly:1,outsideTarget:0,markersReadAt:clock,scheduleReadAt:clock});
  clock+=31*60_000;
  feed.push({Id:'SITE42',LaId:'Outside',Name:'Private detail'});
  const moved=await list();
  assert.equal(moved.projects.length,1);
  assert.deepEqual(moved.scheduleComparison,{state:'different',matched:0,markersOnly:1,
    scheduleOnly:0,outsideTarget:1,markersReadAt:clock,scheduleReadAt:clock});
  clock += 31 * 60_000;
  scheduleAvailable = false;
  const unavailable=await list();
  assert.equal(unavailable.stale,true);
  assert.equal(unavailable.scheduleComparison,null);
  assert.equal((await (await request(base+'/health')).json()).scheduleCacheLastError,'Refresh failed');
  assert.deepEqual(unexpected,[]);
});
