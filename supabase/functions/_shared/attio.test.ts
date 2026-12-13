import { AttioClient, verifyPersonMatch } from './attio.ts';

function check(ok: boolean) {
  if (!ok) throw Error('Unexpected Attio result');
}

async function rejected(action: () => Promise<unknown>) {
  try { await action(); } catch { return; }
  throw Error('Expected a hold');
}

Deno.test('existing people require a current email, stable link and one matching employer', async () => {
  const email = 'same@example.test';
  const address = {active_until:null,email_address:email.toUpperCase()};
  for (const [own,other] of [['Alder','Birch'],['Birch','Alder']]) {
    const employer = {active_until:null,target_object:'companies',target_record_id:own};
    const foreign = {...employer,target_record_id:other};
    const past = '2021-01-01T00:00:00Z';
    const person = {id:{record_id:'person'},values:{
      email_addresses:[address],company:[employer,{...foreign,active_until:past}],
    }};
    check(verifyPersonMatch(person,email,own,'person') === person);
    for (const company of [undefined, [], [foreign], [employer,foreign], [{...employer,active_until:past}]]) {
      await rejected(async () => verifyPersonMatch({...person,values:{...person.values,company}},email,own));
    }
    await rejected(async () => verifyPersonMatch(person,email,own,'different'));
    await rejected(async () => verifyPersonMatch(person,'other@example.test',own));
    await rejected(async () => verifyPersonMatch(person,email,null));
  }
});

Deno.test('both Attio sync paths hold conflicts before creating companies or saving links', async () => {
  const runtime = globalThis.Deno;
  const original = globalThis.fetch;
  const attio = new AttioClient('fixture');
  const writes: string[] = [];
  let saved: string | null = null;
  const db = {from: () => ({
    select() { return this; },
    eq() { return this; },
    maybeSingle: () => ({data:saved ? {attio_record_id:saved} : null}),
    upsert: () => { writes.push('link'); return {}; },
  })};
  try {
    Object.defineProperty(globalThis, 'Deno', {configurable:true,
      value:Object.create(runtime, {serve:{value:() => {}}})});
    const {resolveLeadContacts} = await import('../sync-approved-leads-to-attio/index.ts');
    const {resolveProjectContacts} = await import('../sync-ccs-projects-to-attio/index.ts');
    const email = 'buyer@example.test';
    for (const [own, other] of [['Alder','Birch'], ['Birch','Alder']]) {
      const project = {project_id:'site42', marker_email:email, main_contractor:own,
        client:own, source_data:{}} as Parameters<typeof resolveProjectContacts>[2];
      const lead = () => resolveLeadContacts(attio, own, 'Test', email);
      const sync = () => resolveProjectContacts(db, attio, project);
      const company = {id:{record_id:own}, values:{
        name:[{value:own, active_until:null}], domains:[{domain:'example.test', active_until:null}],
      }};
      const person = {id:{record_id:'buyer'}, values:{
        email_addresses:[{email_address:email, active_until:null}],
        company:[{target_object:'companies', target_record_id:other, active_until:null}],
      }};
      let companies: unknown[] = [];
      let people = [person];
      globalThis.fetch = (url) => {
        const object = String(url).includes('/companies/') ? 'companies' : 'people';
        if (String(url).endsWith('/query'))
          return Promise.resolve(Response.json({data:object === 'companies' ? companies : people}));
        writes.push(object);
        return Promise.resolve(Response.json({data:object === 'companies' ? company : person}));
      };
      for (const records of [[], [company]]) {
        companies = records;
        await rejected(lead);
        await rejected(sync);
      }
      person.values.company[0].target_record_id = own;
      saved = other;
      await rejected(sync);
      saved = null;
      await rejected(() => resolveProjectContacts(db, attio, {...project,
        source_data:{MainContractorId:1, ClientId:2}}));
      await rejected(() => resolveLeadContacts(attio, own, 'Test', email, other));
      await rejected(() => resolveLeadContacts(attio, own, 'Test', email, own, 'stale'));
      companies = [{...company, values:{name:[], domains:[]}}];
      await rejected(sync);
      await rejected(lead);
      check(writes.length === 0);
      companies = [company];
      check(!(await lead()).personResult.created);
      check((await sync()).person?.attio_record_id === 'buyer');
      check(writes.join() === 'link,link');
      writes.length = 0;
      companies = [];
      people = [];
      await rejected(() => resolveLeadContacts(attio, own, 'Test', email, null, 'stale'));
      check((await lead()).companyResult.created);
      await sync();
      check(writes.join() === 'companies,people,companies,link,people,link');
      writes.length = 0;
    }
  } finally {
    globalThis.fetch = original;
    Object.defineProperty(globalThis, 'Deno', {value:runtime, configurable:true});
  }
});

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
