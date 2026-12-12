// Consume only the rollback fixture produced by psql in isolation.sql.
// Real Postgres rows and real application validators; no provider requests.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {claimNextResearchRun} from '../../../research-agent-queue.js';
import {resolveResearchWorker} from '../../../workspace-research.js';

const tenant = '20000000-0000-4000-8000-000000000001';
const worker = '30000000-0000-4000-8000-000000000001';
let checked = 0;
for await (const line of createInterface({input:process.stdin})) {
  if (!line.startsWith('QUEUE_FIXTURE:')) continue;
  const {run,tasks} = JSON.parse(line.slice('QUEUE_FIXTURE:'.length));
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const {pathname,searchParams} = new URL(url);
    assert.equal(searchParams.get('tenant_id'),'eq.'+tenant);
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer synthetic');
    const table = pathname.split('/').at(-1);
    calls.push([options.method,table]);
    if (table==='research_workers') return Response.json([{tenant_id:tenant}]);
    if (table==='research_tasks') {
      assert.equal(searchParams.get('run_id'),'eq.'+run.id);
      return Response.json(tasks);
    }
    assert.equal(table,'research_runs');
    assert.equal(searchParams.get('status'),'eq.queued');
    if (options.method==='GET') return Response.json([run]);
    assert.equal(JSON.parse(options.body).status,'running');
    assert.equal(searchParams.get('id'),'eq.'+run.id);
    return Response.json([{id:run.id}]);
  };
  const db = await resolveResearchWorker({url:'https://fixture.invalid',key:'test',
    token:'synthetic',user:{id:worker},requested:tenant});
  const result = await claimNextResearchRun(db,{workerId:'fixture',availableSources:['website']});
  assert.deepEqual(calls,[['GET','research_workers'],['GET','research_runs'],['GET','research_tasks'],['PATCH','research_runs']]);
  assert.equal(result.claimed,true);
  assert.deepEqual(result.run.companies,[{companyId:'same',companyName:'Alpha',domain:'alpha.test'}]);
  assert.deepEqual(result.run.requestedSources,['website']);
  checked++;
}
assert.equal(checked,1);
console.log('Database to worker queue contract passed');
