import { randomUUID } from 'node:crypto';
import { stillSelected } from './workspace-access.js';

// The operator holds the Storage credential in another process. The app
// can only request one fixed synthetic text file per known workspace.
const expected = new Map([
  ['20000000-0000-4000-8000-000000000001','Synthetic alpha'],
  ['20000000-0000-4000-8000-000000000002','Synthetic beta'],
]);

export function workspaceFiles(url, key, stagingRevision) {
  const mode = process.env.SITEFINDER_WORKSPACE_FILES;
  if (mode === 'staging-edge') {
    if (!stagingRevision || url !== 'https://ezkqrrufvstfvbtrdjao.supabase.co' ||
        process.env.RENDER !== 'true' || !/^sb_publishable_[\w-]+$/.test(key) ||
        process.env.SITEFINDER_URL !== 'https://sitefinder-workspace-staging.onrender.com')
      throw Error('Private file bridge requires the dedicated staging service');
    return fileRoute(async (tenant, token) => {
      const result = await fetch(url+'/functions/v1/staging-private-file', {
        headers: {apikey:key, Authorization:'Bearer '+token, 'X-SiteFinder-Workspace':tenant},
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(14000),
      });
      if ([401,403].includes(result.status)) return false;
      if (result.status !== 200 || !result.headers.get('cache-control')?.includes('no-store')) return null;
      return result.text();
    });
  }
  if (mode !== 'synthetic') return null;
  if (url !== 'https://ezkqrrufvstfvbtrdjao.supabase.co' ||
      process.env.SITEFINDER_LOOPBACK !== 'enabled' || !process.connected) {
    throw Error('Private fixture reader requires the isolated staging operator');
  }
  const waiting = new Map();
  process.on('message', message => {
    if (message?.type !== 'workspace-file') return;
    const pending = waiting.get(message.id);
    if (pending && pending.tenant === message.tenant) pending.finish(message.text);
  });
  process.once('disconnect', () => {
    for (const pending of waiting.values()) pending.finish(null);
  });
  function read(tenant) {
    if (!process.connected || waiting.size >= 8) return null;
    return new Promise(resolve => {
      const id = randomUUID();
      const finish = text => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(text);
      };
      const timer = setTimeout(() => finish(null), 12000);
      waiting.set(id, {tenant,finish});
      try {
        process.send({type:'workspace-file',id,tenant}, error => {
          if (error) finish(null);
        });
      } catch { finish(null); }
    });
  }
  return fileRoute(read);
}

function fileRoute(read) {
  return async (req, res) => {
    res.set('Cache-Control','private, no-store');
    const {id,requested} = req.workspace;
    if (!expected.has(id) || requested !== id) return res.sendStatus(403);
    try {
      const text = await read(id, req.siteFinderToken);
      if (text === false) return res.sendStatus(403);
      if (text !== expected.get(id)) return res.sendStatus(503);
      // Revocation and logout must win even if a download was in flight.
      if (!await stillSelected(req.workspace)) return res.sendStatus(403);
      if (!res.destroyed) res.json({text});
    } catch { res.sendStatus(503); }
  };
}
