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
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    if (target.hostname === 'ccsfilestore.blob.core.windows.net') return Response.json([]);
    if (target.origin === 'https://fixture.invalid') {
      if (target.pathname === '/rest/v1/ccs_project_schedule') return Response.json([]);
      if (target.pathname === '/auth/v1/user') {
        const accepted = new Headers(init.headers).get('authorization') === 'Bearer synthetic-user';
        return Response.json({id:'fixture', email:accepted ? 'fixture@gsdecorating.com' : 'other@example.test'});
      }
    }
    unexpected.push(target.pathname);
    throw new Error('Unexpected outbound operation');
  });
  let app;
  t.mock.method(express.application, 'listen', function () { app = this; });
  t.mock.method(globalThis, 'setInterval', () => ({unref() {}}));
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
    assert.equal(response.status, expected, path);
  }
  await check('/api/projects',401);
  await check('/api/projects/123',401);
  await check('/mcp',401,undefined,'POST');
  await check('/mcp',403,token,'POST',{Origin:'https://other.invalid'});
  await check('/api/projects',401,'other-user');
  await check('/api/projects',200,'synthetic-user');
  await check('/api/projects',200,token);
  await check('/api/research/runs',403,token,'POST');
  await check('/api/research/worker/claim',401,token,'POST');
  await check('/api/research/ingest',401,'synthetic-user','POST');
  await check('/api/projects',401,'synthetic-worker');
  assert.deepEqual(unexpected,[]);
});
