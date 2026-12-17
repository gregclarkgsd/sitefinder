// Only deployed to synthetic staging. No path, bucket, URL or user ID from clients.
const project = 'https://ezkqrrufvstfvbtrdjao.supabase.co';
const files = new Map([
  ['20000000-0000-4000-8000-000000000001','Synthetic alpha'],
  ['20000000-0000-4000-8000-000000000002','Synthetic beta'],
]);
const reply = (status, text) => new Response(text, {status, headers:{
  'Cache-Control':'private, no-store', 'Content-Type':'text/plain; charset=utf-8',
  'X-Content-Type-Options':'nosniff',
}});

// Gateways can omit Content-Length. Limit the actual body, including chunked
// transfers, rather than trusting that header or buffering an arbitrary file.
async function matchesFixture(response, expected) {
  if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== 'text/plain' ||
      !response.body) return false;
  const reader = response.body.getReader();
  let count = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return count === expected.length;
      if (count + value.length > expected.length) return false;
      for (const byte of value) if (expected.charCodeAt(count++) !== byte) return false;
    }
  } finally {
    await reader.cancel();
  }
}

export async function privateFixture(req, env, get = fetch) {
  const tenant = req.headers.get('x-sitefinder-workspace');
  const token = req.headers.get('authorization');
  if (req.method !== 'GET' || new URL(req.url).search) return reply(400);
  if (!files.has(tenant) || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token ?? '')) return reply(403);
  try {
    if (env('SUPABASE_URL') !== project) return reply(503);
    const key = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS')).default;
    if (!/^sb_publishable_[\w-]+$/.test(key)) return reply(503);
    const options = {redirect:'error', cache:'no-store', signal:AbortSignal.timeout(9500)};
    const caller = { ...options, headers:{apikey:key, Authorization:token} };
    const user = await get(project+'/auth/v1/user', caller);
    if (!user.ok) return reply(user.status === 401 || user.status === 403 ? 403 : 503);
    const {id, is_anonymous} = await user.json();
    if (is_anonymous || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) return reply(403);
    // Both reads use the human bearer. The staging policy checks auth.sessions
    // and token expiry at statement time, including after the object returns.
    async function membership() {
      const response = await get(project+'/rest/v1/tenant_members?select=tenant_id,role,user_id'+
        '&tenant_id=eq.'+tenant+'&user_id=eq.'+id+'&limit=2', caller);
      if ([401,403].includes(response.status)) return null;
      if (response.status !== 200) throw Error();
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0].tenant_id !== tenant ||
          rows[0].user_id !== id || !['admin','viewer','member'].includes(rows[0].role)) return null;
      return rows[0].role;
    }
    const role = await membership();
    if (!role) return reply(403);

    // Only the exact server-owned storage read uses the Edge runtime secret.
    const secret = JSON.parse(env('SUPABASE_SECRET_KEYS')).default;
    if (!/^sb_secret_[\w-]+$/.test(secret)) return reply(503);
    const file = await get(project+'/storage/v1/object/authenticated/sitefinder-phase-zero/'+
      tenant+'/fixture.txt?cacheNonce='+crypto.randomUUID(), {...options, headers:{apikey:secret}});
    const expected = files.get(tenant);
    if (!await matchesFixture(file,expected)) return reply(503);
    if (await membership() !== role) return reply(403);
    return reply(200, expected);
  } catch {
    return reply(503);
  }
}
