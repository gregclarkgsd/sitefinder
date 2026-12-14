// Fixture only. All database and provider requests intercepted, no Deno permissions.
import assert from 'node:assert/strict';
import { approvalDigest } from './initial-contact.js';

Deno.test('approved handoff requires a single confirmed project before touching contacts', async () => {
  const runtime = globalThis.Deno,
    original = globalThis.fetch;
  const actor = '34567db0-b55a-483f-9ce9-1b1122abe171';
  const stamp = new Date().toISOString(),
    email = 'operator@gsdecorating.com';
  const env: Record<string, string> = {
    SITEFINDER_ACCESS_MODE: 'legacy',
    SITEFINDER_LEGACY_LEAD_SYNC: 'enabled',
    SITEFINDER_LEGACY_DELIVERY: 'enabled',
    SITEFINDER_LEGACY_LEAD_OPERATORS: actor,
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_ANON_KEY: 'public',
    SUPABASE_SERVICE_ROLE_KEY: 'server',
    ATTIO_ACCESS_TOKEN: 'fixture',
    ATTIO_DEFAULT_OWNER_ID: 'fixture-owner',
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
        env: { value: { get: (key: string) => env[key] } },
      }),
    });
    await import('../sync-approved-leads-to-attio/index.ts');
    for (const team of ['Alder', 'Birch']) {
      const site = {
        is_active: true,
        site_closed: false,
        detail_error: null,
        outreach_disposition: 'open',
        last_seen_at: stamp,
        detail_last_checked_at: stamp,
        marker_email: 'buyer@example.test',
        main_contractor: team,
        site_manager_name: 'Example Buyer',
      };
      for (const scenario of [
        'aliases',
        'stale',
        'split',
        'mirror',
        'missing',
        'archived',
        'unprotected',
        'prefixed',
        'numeric',
        'new',
        'mismatched',
        'uncertain',
        'provider_error',
        'changed',
        'lost_link',
        'previous_error',
        'mirror_ok',
        'uncertain_mirror',
        'wrong_receipt',
        'wrong_saved_link',
      ]) {
        const fresh = ['new', 'unprotected'].includes(scenario);
        const lead = {
          id: '10000000-0000-4000-8000-000000000042',
          project_id: team === 'Alder' ? 'site42' : '42',
          project_name: team + ' project',
          status: 'approved',
          approved_by: actor,
          approved_at: stamp,
          updated_at: stamp,
          sender_email: email,
          recipient_email: site.marker_email,
          recipient_name: site.site_manager_name,
          company_name: team,
          follow_up_step: 0,
          follow_up_enabled: false,
          email_subject: 'Example',
          email_body: 'Test',
          ccs_projects: site,
          attio_record_id: fresh ? null : team,
          attio_project_record_id: fresh ? null : scenario === 'split' ? 'other' : team,
          attio_sync_error: scenario === 'previous_error' ? 'review' : null,
        };
        const writes: string[] = [],
          searches: unknown[] = [],
          persisted: Record<string, unknown>[] = [];
        let written: Record<string, unknown> | undefined;
        const record = (id: string) => ({ id: { record_id: id } });
        globalThis.fetch = async (input, init) => {
          const req = new Request(input, init),
            url = new URL(req.url);
          const row = (v: unknown) =>
            Response.json(req.headers.get('accept') === 'application/json' ? [v] : v);
          if (url.origin === 'https://fixture.invalid') {
            switch (url.pathname) {
              case '/auth/v1/user':
                return Response.json({ id: actor, email, is_anonymous: false, email_confirmed_at: stamp });
              case '/rest/v1/outreach_leads':
                if (req.method === 'PATCH') {
                  const patch = await req.json();
                  if (scenario === 'lost_link' && patch.attio_project_record_id) return Response.json([]);
                  if (scenario === 'wrong_receipt' && patch.attio_project_record_id)
                    return row({ ...lead, ...patch, id: 'wrong' });
                  if (scenario === 'wrong_saved_link' && patch.attio_project_record_id)
                    return row({ ...lead, ...patch, attio_project_record_id: 'other' });
                  persisted.push(patch);
                  return row({ ...lead, ...patch });
                }
                return row(lead);
              case '/rest/v1/ccs_sync_runs':
                return row({ status: 'completed', started_at: stamp, completed_at: stamp });
              case '/rest/v1/outreach_suppressions':
                return Response.json([]);
              case '/rest/v1/attio_sync_links':
                return Response.json(
                  scenario.includes('mirror')
                    ? [
                        {
                          source_key: lead.project_id,
                          project_id: lead.project_id,
                          attio_object_slug: 'projects',
                          attio_record_id: scenario === 'mirror' ? 'other' : team,
                          sync_status: scenario === 'uncertain_mirror' ? 'error' : 'synced',
                        },
                      ]
                    : [],
                );
            }
          }
          assert.equal(url.origin, 'https://api.attio.com');
          const [, object, action] = url.pathname.match(/^\/v2\/objects\/(\w+)\/(.*)$/)!;
          if (action === 'attributes')
            return Response.json({
              data:
                scenario === 'missing'
                  ? []
                  : [
                      {
                        api_slug: 'ccs_site_id',
                        type: scenario === 'numeric' ? 'number' : 'text',
                        is_writable: true,
                        is_archived: scenario === 'archived',
                        is_unique: scenario !== 'unprotected',
                      },
                      { api_slug: 'name', is_writable: true },
                    ],
            });
          if (action === 'records/query') {
            if (object !== 'projects') return Response.json({ data: [] });
            const key = (await req.json()).filter.ccs_site_id;
            searches.push(key);
            const found = fresh
              ? written && key === '42'
              : key === 'site42' || key === 42 || scenario === 'aliases';
            const changed = scenario === 'changed' && written;
            return Response.json({
              data: !found
                ? []
                : [
                    record(
                      scenario === 'stale' || (scenario === 'aliases' && key === '42') || changed
                        ? 'other'
                        : team,
                    ),
                  ],
            });
          }
          writes.push(req.method + ' ' + object + '/' + action);
          if (object === 'projects') {
            written = (await req.json()).data.values;
            if (scenario === 'uncertain') throw Error('private fixture error');
            if (scenario === 'provider_error')
              return Response.json({ message: 'private fixture error' }, { status: 400 });
            return Response.json({ data: record(scenario === 'mismatched' ? 'other' : team) });
          }
          return Response.json({ data: record(object) });
        };
        const response = await handle(
          new Request('https://fixture.invalid/', {
            method: 'POST',
            headers: { Authorization: 'Bearer synthetic' },
            body: JSON.stringify({ lead_id: lead.id, revision: stamp, approval: await approvalDigest(lead) }),
          }),
        );
        const result = await response.json();
        const success = ['prefixed', 'numeric', 'new', 'mirror_ok'].includes(scenario);
        const readback = success || ['changed', 'lost_link', 'wrong_receipt', 'wrong_saved_link'].includes(scenario);
        const attempted = readback || ['mismatched', 'uncertain', 'provider_error'].includes(scenario);
        assert.equal(response.ok, success, scenario);
        assert.doesNotMatch(JSON.stringify([result, persisted]), /private fixture error/);
        if (!attempted) assert.deepEqual(writes, [], scenario);
        else {
          const keys = scenario === 'numeric' ? [42] : ['42', 'site42'];
          assert.deepEqual(searches, readback ? [...keys, ...keys] : keys);
          assert.equal(written?.ccs_site_id, fresh ? '42' : undefined);
          assert.deepEqual(writes, [
            'POST companies/records',
            'POST people/records',
            fresh ? 'POST projects/records' : 'PATCH projects/records/' + team,
          ]);
        }
        if (success) {
          assert.equal(result.attio_record_id, team);
          assert.equal(persisted[0].attio_project_record_id, team);
        } else assert.ok(!persisted.some((row) => row.attio_project_record_id));
      }
    }
  } finally {
    globalThis.fetch = original;
    Object.defineProperty(globalThis, 'Deno', { value: runtime, configurable: true });
  }
});
