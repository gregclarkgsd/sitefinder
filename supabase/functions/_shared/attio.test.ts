import { AttioClient } from './attio.ts';

function check(ok: boolean) {
  if (!ok) throw Error('Unexpected Attio result');
}

async function rejected(action: () => Promise<unknown>) {
  try { await action(); } catch { return; }
  throw Error('Expected a hold');
}

Deno.test('Attio lookup rejects ambiguous projects, companies and stale links before use', async () => {
  const original = globalThis.fetch;
  const client = new AttioClient('fixture');
  const lookup = (mapped?: string) =>
    client.projectRecordId('projects', {type:'text',api_slug:'ccs_site_id'}, '42', mapped);
  const a = {id:{record_id:'A'}}, b = {id:{record_id:'B'}};
  const answers: unknown[] = [];
  const filters: unknown[] = [];
  try {
    globalThis.fetch = (_url, init) => {
      if (!init || !('body' in init)) throw Error('Expected a record lookup');
      filters.push(JSON.parse(String(init.body)).filter);
      return Promise.resolve(Response.json({data:answers.shift()}));
    };
    answers.push([], [a]);
    check(await lookup('A') === 'A');
    check(JSON.stringify(filters) === '[{"ccs_site_id":"42"},{"ccs_site_id":"site42"}]');
    answers.push([], []);
    check(await lookup() === null);
    for (const pair of [[[a],[b]], [[b],[]], [[],[]]]) {
      answers.push(...pair);
      await rejected(() => lookup('A'));
      check(!answers.length);
    }
    for (const result of [[a,b], [{}], [null], {}, null]) {
      answers.push(result);
      await rejected(() => client.uniqueRecord('companies', {name:'Sample'}));
      check(!answers.length);
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test('Attio does not repeat uncertain writes or accept a mismatched response', async () => {
  const original = globalThis.fetch;
  const client = new AttioClient('fixture');
  try {
    for (const outcome of ['timeout','gateway','throttle','missing','different']) {
      let attempts = 0;
      globalThis.fetch = () => {
        attempts++;
        if (outcome === 'timeout') return Promise.reject(new Error('Timeout'));
        const status = outcome === 'gateway' ? 503 : outcome === 'throttle' ? 429 : 200;
        return Promise.resolve(Response.json(outcome === 'different' ? {data:{id:{record_id:'B'}}} : {}, {status}));
      };
      await rejected(() => outcome === 'different'
        ? client.updateRecord('projects','A',{})
        : client.createRecord('projects',{}));
      check(attempts === 1);
    }
  } finally {
    globalThis.fetch = original;
  }
});
