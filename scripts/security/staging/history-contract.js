// Consume only the fictional, isolated SQL projection. No keys or payloads in errors.
import {spawnSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {join} from 'node:path';

const {PGHOST,PGPORT} = process.env;
if (!PGHOST?.startsWith('/') || PGPORT !== '5432' || !statSync(join(PGHOST,'.s.PGSQL.5432')).isSocket() ||
    ['PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS'].some(key => process.env[key])) {
  throw Error('Requires private rehearsal socket');
}

const expected = {
  project: 2000, lead: 1910, communication: 7, suppression: 2, link: 3,
  reply: 1, note: 1, task: 1, tracking: 1, save: 1, enrichment: 1,
};
const size = Object.values(expected).reduce((a,b) => a+b);
const uuid = value => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

function check(ok, reason) {
  if (!ok) throw Error('Offline history: '+reason);
}
function read() {
  const result = spawnSync('psql', [
    '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'sf_history_reader', '-d', 'sf_history',
    '-f', 'scripts/security/staging/read-history.sql',
  ], {encoding:'utf8', maxBuffer: 4*1024*1024});
  if (result.status !== 0) {
    // Only a fixed diagnostic category; never print server values.
    throw Error('Offline history read failed');
  }
  try {
    return result.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
  } catch {
    throw Error('Malformed offline history response');
  }
}

function reconcile(rows) {
  check(rows.length === size, 'incomplete batch');
  const byToken = new Map();
  const counts = {...expected};
  for (const row of rows) {
    check(Object.keys(row).sort().join() === 'flags,kind,lead,missingParent,project,token', 'unexpected field');
    check(typeof row.kind === 'string' && Object.hasOwn(expected,row.kind) &&
      --counts[row.kind] >= 0, 'unexpected kind or count');
    check(uuid(row.token) && !byToken.has(row.token), 'invalid or repeated token');
    check(row.missingParent === false, 'orphaned reference');
    const fields = {project:'markerHold,raw', lead:'incomplete,paired,recipientHold', communication:'activity,partyHold'};
    check(row.flags && !Array.isArray(row.flags) && typeof row.flags === 'object' &&
      Object.keys(row.flags).sort().join() === (fields[row.kind] ?? ''), 'unexpected flag');
    if (row.kind === 'communication') {
      check(typeof row.flags.partyHold === 'boolean' &&
        ['call','reply','outbound','unknown'].includes(row.flags.activity), 'unknown activity');
    } else {
      check(Object.values(row.flags).every(v => typeof v === 'boolean'), 'invalid flag');
    }
    byToken.set(row.token,row);
  }
  for (const row of rows) {
    if (row.kind === 'project') check(row.project === row.token && row.flags.raw, 'project mapping');
    if (row.project === null) {
      check(['link','communication','suppression'].includes(row.kind), 'missing project token');
    } else {
      check(row.kind !== 'suppression' && byToken.get(row.project)?.kind === 'project', 'incorrect project token');
    }
    if (row.lead !== null) {
      const lead = byToken.get(row.lead);
      check(['communication','reply'].includes(row.kind) && lead?.kind === 'lead' &&
        row.project === lead.project, 'incorrect lead relationship');
    } else check(row.kind !== 'reply','missing reply relationship');
  }
  return byToken;
}

function verifyFixture(rows) {
  const byToken = reconcile(rows);
  const of = kind => rows.filter(row => row.kind === kind);
  const leads = of('lead');
  const sent = new Set(leads.filter(l => l.flags.paired).map(l => l.project));
  const held = new Set(leads.filter(l => l.flags.recipientHold).map(l => l.project));
  const markers = of('project').filter(p => p.flags.markerHold);
  check(markers.length === 1 && !held.has(markers[0].token), 'marker-only unsubscribe');
  check(held.size === 5 && [...sent].filter(key => held.has(key)).length === 2, 'alternate recipient or unsubscribe');
  check(sent.size === 3 && leads.filter(l => l.flags.paired).length === 3, 'paired sends');
  const uncertain = leads.filter(l => l.flags.incomplete);
  check(uncertain.length === 4 && new Set(uncertain.map(l => l.project)).size === 3 &&
    uncertain.every(l => !sent.has(l.project)), 'blank, future or split evidence');
  const linked = of('link').filter(r => r.project !== null);
  const first = of('enrichment')[0].project;
  check(linked.length === 1 && linked[0].project === first, 'invented company or person association');
  check(sent.has(first) && held.has(first) &&
    leads.some(l => l.project === first && !l.flags.paired && l.flags.recipientHold) &&
    leads.some(l => l.project === first && l.flags.paired && !l.flags.recipientHold), 'split recipient hold');
  const reply = of('reply')[0];
  const comms = of('communication');
  const blockedComms = comms.filter(c => c.flags.partyHold);
  check(blockedComms.length === 2 && blockedComms.every(c => !held.has(c.project)) &&
    blockedComms.map(c => c.flags.activity).sort().join() === 'outbound,reply' &&
    comms.some(c => !c.flags.partyHold && !c.lead && c.flags.activity === 'reply'),
    'message-only suppression or wrong party');
  check(sent.has(reply.project) && !held.has(reply.project) &&
    comms.some(c => c.flags.activity === 'reply' && c.lead === reply.lead) &&
    ['note','task','save'].every(kind => of(kind)[0].project === reply.project), 'reply history');
  const calls = comms.filter(c => c.flags.activity === 'call');
  check(calls.length === 2 && calls.some(c => c.project === null) &&
    calls.some(c => c.project === of('tracking')[0].project) &&
    comms.some(c => c.flags.activity === 'unknown'), 'orphan or future call');
  return byToken;
}

// Send only validated UUIDs, closed categories and booleans to a second
// database. Nothing from the source is interpolated into SQL or argv.
function review(rows, interrupt) {
  verifyFixture(rows);
  const lines = rows.map(({kind,token,project,lead,flags:f}) =>
    [kind,token,project,lead,f.raw,f.markerHold,f.paired,f.incomplete,f.recipientHold,f.activity,f.partyHold].join(','));
  const result = spawnSync('psql', [
    '-XqAt','-v','ON_ERROR_STOP=1','-U','sf_history_review','-d','sf_restore',
    '-v','interrupt='+Number(interrupt),'-f','scripts/security/staging/review-history.sql',
  ], {encoding:'utf8',input:lines.join('\n')+'\n'});
  check(result.status === 0 && result.stdout.trim() === (interrupt ? 'disconnect' : 'rolled back'),
    'review reconciliation failed');
  const fresh = spawnSync('psql', [
    '-XqAt','-v','ON_ERROR_STOP=1','-U','sf_history_review','-d','sf_restore',
    '-c', "select not exists(select from pg_catalog.pg_class where relname='held')",
  ], {encoding:'utf8'});
  check(fresh.status === 0 && fresh.stdout.trim() === 't','review table survived disconnect');
}

const first = read();
const tokens = verifyFixture(first);
review(first,true);
const second = read();
check(![...verifyFixture(second).keys()].some(key => tokens.has(key)), 'token reused on retry');
review(second,false);
function expectReject(rows, reason) {
  try { reconcile(rows); } catch (e) {
    if (e.message === 'Offline history: '+reason) return;
    throw e;
  }
  throw Error('Invalid history accepted');
}
expectReject(first.slice(0,-1),'incomplete batch');
expectReject(first.with(1,first[0]),'invalid or repeated token');
expectReject(first.with(0,{...first[0],address:'private'}),'unexpected field');
const replyIndex = first.findIndex(row => row.kind === 'reply');
const other = first.find(row => row.kind === 'lead' && row.project !== first[replyIndex].project);
expectReject(first.with(replyIndex,{...first[replyIndex],lead:other.token}),'incorrect lead relationship');
console.log('Read-only history contract passed: '+size+' held; 3 paired sends, 8 contact holds, 2 overlapping');
