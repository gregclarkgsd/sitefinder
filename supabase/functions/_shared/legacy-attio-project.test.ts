import assert from 'node:assert/strict';

Deno.test('project mirror uses only the pinned connection, existing schema and confirmed project links', async () => {
  const runtime = globalThis.Deno, original = globalThis.fetch;
  const stamp = new Date().toISOString();
  const actor = '34567db0-b55a-483f-9ce9-1b1122abe171';
  const env: Record<string, string> = {
    SITEFINDER_ACCESS_MODE: 'legacy',
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_ANON_KEY: 'public',
    SUPABASE_SERVICE_ROLE_KEY: 'server',
    SITEFINDER_LEGACY_PROJECT_SYNC: 'enabled',
    SITEFINDER_LEGACY_PROJECT_OPERATORS: actor,
    CCS_ATTIO_MIRROR_TOKEN: 'mirror',
    CCS_ATTIO_AUTO_SYNC_ENABLED: 'true',
    ATTIO_LEAD_TOKEN: 'lead-only',
    ATTIO_ACCESS_TOKEN: 'retired',
    ATTIO_LEAD_TOKEN_ID: '10000000-0000-4000-8000-000000000003',
  };
  let handle!: (req: Request) => Promise<Response>;
  try {
    Object.defineProperty(globalThis, 'Deno', {
      configurable: true,
      value: Object.create(runtime, {
        serve: {
          value: (fn: typeof handle) => {
            handle = fn;
          },
        },
        env: { value: { get: (k: string) => env[k] } },
      }),
    });
    await import('../sync-ccs-projects-to-attio/index.ts');
    for (const n of [1, 2]) {
      const workspace_id = '20000000-0000-4000-8000-00000000000' + n;
      const pin = '10000000-0000-4000-8000-00000000000' + n;
      const project = {
        project_id: 'site42',
        project_name: 'Synthetic ' + n,
        detail_error: null,
        last_seen_at: stamp,
        detail_last_checked_at: stamp,
        source_data: {},
        detail_data: {},
        latitude: null,
        longitude: null,
        is_active: true,
        site_closed: false,
        ccs_project_enrichment: [],
      };
      for (
        const scenario of [
          'missing',
          'collision',
          'same_id',
          'wrong_sub',
          'wrong_aud',
          'excess',
          'foreign',
          'label_only',
          'unprotected',
          'unknown_option',
          'changed',
          'inspect',
          'existing',
          'new',
        ]
      ) {
        env.ATTIO_PROJECT_TOKEN = scenario === 'collision' ? 'lead-only' : 'project-only';
        env.ATTIO_PROJECT_TOKEN_ID = scenario === 'same_id' ? env.ATTIO_LEAD_TOKEN_ID : pin;
        env.ATTIO_WORKSPACE_ID = scenario === 'missing' ? '' : workspace_id;
        const paths: string[] = [], unexpected: string[] = [], links: string[] = [];
        const written: Record<string, unknown>[] = [];
        const fresh = ['new', 'unprotected'].includes(scenario);
        globalThis.fetch = async (input, init) => {
          const req = new Request(input, init), url = new URL(req.url);
          const path = url.pathname;
          if (url.origin === 'https://fixture.invalid') {
            if (path === '/auth/v1/user') {
              return Response.json({
                id: actor,
                email: 'fixture@gsdecorating.com',
                is_anonymous: false,
                email_confirmed_at: stamp,
              });
            }
            if (path === '/rest/v1/ccs_projects') return Response.json([project]);
            if (path === '/rest/v1/ccs_sync_runs') {
              return Response.json([{ status: 'completed', started_at: stamp, completed_at: stamp }]);
            }
            if (path === '/rest/v1/attio_sync_links') {
              if (req.method === 'GET') return Response.json([]);
              links.push((await req.json()).sync_status);
              return Response.json({});
            }
            if (path === '/rest/v1/ccs_project_enrichment') return Response.json({});
          }
          if (
            url.origin !== 'https://api.attio.com' ||
            req.headers.get('authorization') !== 'Bearer project-only' || req.redirect !== 'error'
          ) {
            unexpected.push(path);
          }
          paths.push(path);
          if (path === '/v2/self') {
            return Response.json({
              active: true,
              workspace_id,
              sub: scenario === 'wrong_sub' ? actor : workspace_id,
              client_id: pin,
              aud: scenario === 'wrong_aud' ? actor : pin,
              token_level: 'workspace',
              token_type: 'Bearer',
              iss: 'attio.com',
              exp: null,
              scope: 'record_permission:read-write ' +
                (scenario === 'excess' ? 'object_configuration:read-write' : 'object_configuration:read'),
            });
          }
          if (path === '/v2/objects') {
            return Response.json({
              data: [{
                id: { workspace_id: scenario === 'foreign' ? actor : workspace_id },
                api_slug: scenario === 'label_only' ? 'deals' : 'projects',
                singular_noun: 'Project',
                plural_noun: 'Projects',
              }],
            });
          }
          const base = '/v2/objects/projects/';
          const field = (api_slug: string, type = 'text', title = api_slug) => ({
            api_slug,
            title,
            type,
            id: { workspace_id },
            is_writable: true,
            is_archived: false,
            is_unique: scenario !== 'unprotected',
          });
          if (path === base + 'attributes' && req.method === 'GET') {
            return Response.json({
              data: [
                field('ccs_site_id'),
                field('name'),
                field('stage', 'status'),
                field('project_status', 'text', 'GSD timing'),
                field('status'),
                field('owner'),
                field('site_contact_phone'),
                field('site_contacts', 'record-reference'),
                field('gsd_timing', scenario === 'unknown_option' ? 'select' : 'text'),
              ],
            });
          }
          if (path === base + 'attributes/gsd_timing/options' && req.method === 'GET') {
            return Response.json({ data: [] });
          }
          const record = { id: { workspace_id, record_id: 'example' } };
          if (path === base + 'records/query' && req.method === 'POST') {
            const key = (await req.json()).filter.ccs_site_id;
            const found = fresh ? written.length > 0 && key === '42' : key === 'site42';
            return Response.json({
              data: found
                ? [
                  scenario === 'changed' && written.length
                    ? { id: { workspace_id, record_id: 'other' } }
                    : record,
                ]
                : [],
            });
          }
          if (
            fresh
              ? path === base + 'records' && req.method === 'POST'
              : path === base + 'records/example' && req.method === 'PATCH'
          ) {
            written.push((await req.json()).data.values);
            return Response.json({ data: record });
          }
          unexpected.push(req.method + ' ' + path);
          return new Response(null, { status: 400 });
        };
        const inspect = scenario === 'inspect';
        const res = await handle(
          new Request('https://fixture.invalid/', {
            method: 'POST',
            headers: inspect ? { Authorization: 'Bearer fixture' } : { 'x-sync-token': 'mirror' },
            body: JSON.stringify(
              inspect ? { action: 'inspect' } : { action: 'sync', project_ids: ['site42'] },
            ),
          }),
        );
        const body = await res.json();
        assert.deepEqual(unexpected, [], scenario);
        const success = scenario === 'new' || scenario === 'existing';
        assert.equal(body.ok === true, success || inspect, scenario + ': ' + JSON.stringify(body));
        assert.equal(written.length, success || scenario === 'changed' ? 1 : 0, scenario);
        if (success) {
          assert.deepEqual(links, ['synced']);
          assert.deepEqual(written[0], {
            name: project.project_name,
            gsd_timing: 'Unknown',
            ...(fresh ? { ccs_site_id: '42' } : {}),
          });
        } else if (['unprotected', 'unknown_option', 'changed'].includes(scenario)) {
          assert.equal(res.status, 207, scenario);
          assert.deepEqual(links, ['error']);
        } else {
          assert.deepEqual(links, []);
          if (['missing', 'collision', 'same_id'].includes(scenario)) assert.deepEqual(paths, []);
          if (['wrong_aud', 'wrong_sub', 'excess'].includes(scenario)) assert.deepEqual(paths, ['/v2/self']);
        }
      }
    }
  } finally {
    globalThis.fetch = original;
    Object.defineProperty(globalThis, 'Deno', { value: runtime, configurable: true });
  }
});
