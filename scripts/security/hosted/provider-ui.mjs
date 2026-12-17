// Separate operator process. No Render settings, shared CRM, or delivery routes.
import { once } from 'node:events';
import { createServer } from 'node:https';
import { X509Certificate } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { loadRoutes } from './local-api.mjs';
import { stageURL } from './prepare.mjs';

const host = 'localhost:5243';
const origin = 'https://' + host;
const alder = '20000000-0000-4000-8000-000000000001';
const birch = '20000000-0000-4000-8000-000000000002';
const client = z.strictObject({clientId:z.string(), clientSecret:z.string()});
const setup = z.discriminatedUnion('provider', ['attio','gmail'].map(provider => {
  const identity = provider === 'attio'
    ? z.strictObject({workspace:z.guid()})
    : z.strictObject({subject:z.string(), address:z.email()});
  return z.strictObject({
    provider:z.literal(provider), client, alder:identity, birch:identity,
    ...(provider === 'attio' ? {compareFixture:z.literal(true).optional()} : {}),
    publishableKey:z.string().regex(/^sb_publishable_[\w-]+$/),
    cert:z.string(), key:z.string(),
  });
}));

export async function launch(input) {
  if (process.env.RENDER || process.env.NODE_DEBUG ||
      process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error();
  const config = setup.parse(input);
  const {provider,cert,key} = config;
  const leaf = new X509Certificate(cert);
  if (!leaf.checkHost('localhost') || !(leaf.validFromDate <= new Date() && leaf.validToDate > new Date()))
    throw Error();
  const google = provider === 'gmail';
  const path = google ? 'google' : 'attio';
  const app = await loadRoutes({
    NODE_ENV:'production', PORT:'5243', SITEFINDER_URL:origin,
    SITEFINDER_ACCESS_MODE:'workspace', SITEFINDER_WORKSPACE_UI:'enabled',
    VITE_SUPABASE_URL:stageURL('ezkqrrufvstfvbtrdjao'),
    VITE_SUPABASE_PUBLISHABLE_KEY:config.publishableKey,
    [google ? 'SITEFINDER_SANDBOX_GOOGLE' : 'SITEFINDER_SANDBOX_ATTIO']:'enabled',
    ...(config.compareFixture ? {SITEFINDER_SANDBOX_COMPARE:'enabled'} : {}),
    SITEFINDER_SANDBOX_ACCOUNTS:JSON.stringify({
      [google ? 'google' : 'attioApp']:config.client,
      [alder]:{[provider]:config.alder}, [birch]:{[provider]:config.birch},
    }),
  });
  const callback = new Set(['callback','returned','incomplete'].map(page => '/workspace/'+path+'/'+page));
  const connections = '/api/workspace/connections';
  const actions = new Set(['verify','pair/start','pair/cancel','pair/finish','pair/disconnect']
    .map(action => connections+'/'+provider+'/'+action));
  actions.add(connections+'/release');
  if (config.compareFixture) actions.add(connections+'/attio/compare');
  const server = createServer({cert,key,minVersion:'TLSv1.2'}, (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    const route = req.url.split('?')[0];
    const read = req.method === 'GET' && (callback.has(route) || route === connections ||
      /^\/workspace\/(?:config|assets\/[\w.-]+)?$/.test(route) ||
      /^\/api\/(?:projects(?:\/(?:site)?\d+)?|workspace\/(?:access|research|notes\/(?:site)?\d+))$/.test(route));
    const post = req.method === 'POST' && req.headers.origin === origin && actions.has(req.url);
    if (req.headers.host !== host || !(read || post) ||
        req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0)
      return res.writeHead(404).end();
    app(req,res);
  });
  server.listen(5243,'127.0.0.1');
  await once(server,'listening');
  console.log('Synthetic '+provider+(config.compareFixture?' identity and fixed read-only comparison: ':' identity only: ')+origin+'/workspace/');
  return server;
}

async function main() {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw Error();
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const part of process.stdin) {
    input += part;
    if (input.length > 65536) throw Error();
  }
  await launch(JSON.parse(input));
  input = '';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    console.error('Provider sandbox unavailable. Check isolated settings, bundle and local HTTPS.');
    process.exitCode = 1;
  });
}
