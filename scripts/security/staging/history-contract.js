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
  project: 2000, lead: 2000, communication: 312, suppression: 82, link: 5102,
  reply: 80, note: 1, task: 1, tracking: 5, save: 1, enrichment: 1600,
};
const size = Object.values(expected).reduce((a,b) => a+b);
const ownershipCounts = {
  consistent:4, conflict:5, missing:92, inactive:1, disputed:5, restricted:1, unreviewed:1892,
};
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
    const output = result.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
    const receipts = output.filter(r => Object.hasOwn(r,'decisionDigest'));
    const digest = receipts[0]?.decisionDigest;
    check(receipts.length === 1 && Object.keys(receipts[0]).length === 1 &&
      typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest), 'source receipt');
    return {rows:output.filter(r => r !== receipts[0]),digest};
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
    const fields = {project:'buyerHistory,markerHold,ownership,raw', lead:'bounceReview,dispatchReview,incomplete,missingCreator,paired,recipientHold,replyReview',
      communication:'activity,bounceReview,missingCreator,partyHold', suppression:'missingCreator', link:'entity'};
    check(row.flags && !Array.isArray(row.flags) && typeof row.flags === 'object' &&
      Object.keys(row.flags).sort().join() === (fields[row.kind] ?? ''), 'unexpected flag');
    if (row.kind === 'project') {
      const {ownership,markerHold,buyerHistory,raw} = row.flags;
      check(typeof ownership === 'string' && Object.hasOwn(ownershipCounts,ownership) &&
        typeof markerHold === 'boolean' && typeof buyerHistory === 'boolean' &&
        typeof raw === 'boolean', 'invalid ownership signal');
    } else if (row.kind === 'link') {
      check(['company','person','project','deal'].includes(row.flags.entity),'unknown link type');
    } else if (row.kind === 'communication') {
      check(typeof row.flags.partyHold === 'boolean' && typeof row.flags.missingCreator === 'boolean' &&
        typeof row.flags.bounceReview === 'boolean' &&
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
  const ownership = row => byToken.get(row.project).flags.ownership;
  const counts = {...ownershipCounts};
  for (const project of of('project')) counts[ownership(project)]--;
  check(Object.values(counts).every(n => n === 0),'staff and decision totals');
  check(ownership(of('task')[0]) === 'consistent' &&
    of('tracking').map(ownership).sort().join() === 'conflict,conflict,consistent,disputed,disputed' &&
    of('enrichment').filter(r => ownership(r) === 'unreviewed').length === 1510,
    'staff checks must not create an owner');
  for (const [kind,count] of Object.entries({lead:1978,communication:83,suppression:82})) {
    check(of(kind).filter(r => r.flags.missingCreator).length === count,'missing authors: '+kind);
  }
  const sent = new Set(leads.filter(l => l.flags.paired).map(l => l.project));
  const attempts = leads.filter(l => l.flags.dispatchReview);
  const replyChecks = leads.filter(l => l.flags.replyReview);
  const linkedReplies = new Set(of('reply').map(r => r.lead));
  check(replyChecks.length === 81 && replyChecks.filter(l => linkedReplies.has(l.token)).length === 79 &&
    replyChecks.filter(l => l.flags.paired).length === 80 && replyChecks.filter(l => l.flags.incomplete).length === 1 &&
    replyChecks.every(l => !l.flags.dispatchReview && !l.flags.recipientHold), 'unresolved reply evidence lost');
  check(attempts.length === 5 && attempts.filter(l => l.flags.paired).length === 3 &&
    attempts.filter(l => l.flags.incomplete).length === 2 &&
    attempts.every(l => !l.flags.recipientHold), 'unresolved dispatch evidence lost');
  const held = new Set(leads.filter(l => l.flags.recipientHold).map(l => l.project));
  const markers = of('project').filter(p => p.flags.markerHold);
  const history = of('project').filter(p => p.flags.buyerHistory);
  const activity = new Set([...leads, ...of('communication')].map(row => row.project));
  const reviewOnly = history.filter(p => !p.flags.markerHold && !activity.has(p.token));
  check(history.length === 67 && markers.every(p => p.flags.buyerHistory) &&
    reviewOnly.length === 4 && reviewOnly.every(p => !sent.has(p.token) && !held.has(p.token)),
    'buyer warning must not invent contact or suppression');
  check(markers.length === 62 && markers.filter(p=>!held.has(p.token)).length === 2, 'marker-only contact holds');
  check(held.size === 85 && [...sent].filter(key => held.has(key)).length === 82, 'alternate recipient or unsubscribe');
  check(sent.size === 1403 && leads.filter(l => l.flags.paired).length === 1413, 'paired sends');
  const alternate = leads.filter(l => l.flags.recipientHold && !l.flags.paired &&
    sent.has(l.project) && ownership(l) === 'missing');
  check(new Set(alternate.map(l => l.project)).size === 80 && alternate.length === 80 &&
    alternate.filter(l => !byToken.get(l.project).flags.markerHold).length === 20, 'secondary recipients');
  const mixed = leads.filter(l => !l.flags.missingCreator && ownership(l) === 'missing' && l.flags.paired);
  const missing = new Set(leads.filter(l => l.flags.missingCreator && l.flags.paired).map(l => l.project));
  check(mixed.length === 10 && mixed.every(l => missing.has(l.project)), 'mixed authors on paired sends');
  const uncertain = leads.filter(l => l.flags.incomplete);
  check(uncertain.length === 8 && new Set(uncertain.map(l => l.project)).size === 7 &&
    uncertain.every(l => !sent.has(l.project)), 'blank, future or split evidence');
  const linked = of('link').filter(r => r.project !== null);
  const enriched = new Set(of('enrichment').map(r => r.project));
  const first = of('enrichment').find(r => ownership(r) === 'unreviewed' && held.has(r.project))?.project;
  check(linked.length === 1600 && new Set(linked.map(r => r.project)).size === 1600 &&
    linked.every(r => r.flags.entity === 'project' && enriched.has(r.project)) &&
    ['company','person'].every(type => of('link').filter(r => !r.project && r.flags.entity === type).length === 1751),
    'invented company or person association');
  check(sent.has(first) && held.has(first) &&
    leads.some(l => l.project === first && !l.flags.paired && l.flags.recipientHold) &&
    leads.some(l => l.project === first && l.flags.paired && !l.flags.recipientHold), 'split recipient hold');
  const comms = of('communication');
  const bounced=leads.filter(l=>l.flags.bounceReview);
  const messages=comms.filter(c=>c.flags.bounceReview);
  const linkedBounce=messages.find(c=>c.lead), standalone=messages.find(c=>!c.lead);
  check(bounced.length===5 && new Set(bounced.map(l=>l.project)).size===5 &&
    bounced.filter(l=>l.flags.paired).length===4 && bounced.filter(l=>l.flags.incomplete).length===1 &&
    bounced.filter(l=>l.flags.recipientHold && l.flags.paired).length===1 &&
    messages.length===2 && messages.every(c=>c.flags.activity==='unknown' && !c.flags.partyHold) &&
    linkedBounce && standalone && byToken.get(linkedBounce.lead)?.flags.bounceReview &&
    leads.some(l=>l.project===linkedBounce.project && !l.flags.bounceReview && l.flags.paired) &&
    leads.some(l=>l.project===standalone.project && l.flags.paired) &&
    !bounced.some(l=>l.project===standalone.project),'bounce evidence or exact lead link lost');
  const blockedComms = comms.filter(c => c.flags.partyHold);
  check(ownership(blockedComms.find(c => c.flags.activity === 'outbound')) === 'conflict' &&
    ownership(blockedComms.find(c => c.flags.activity === 'reply')) === 'consistent',
    'contact hold must not replace attribution');
  check(blockedComms.length === 2 && blockedComms.every(c => !held.has(c.project)) &&
    blockedComms.map(c => c.flags.activity).sort().join() === 'outbound,reply' &&
    comms.some(c => !c.flags.partyHold && !c.lead && c.flags.activity === 'reply'),
    'message-only suppression or wrong party');
  const replies = new Set(comms.filter(c => c.flags.activity === 'reply' && c.lead).map(c => c.lead));
  check(replies.size === 80 && of('reply').every(r => sent.has(r.project) && !held.has(r.project) &&
    replies.has(r.lead)) && of('reply').some(r =>
      ['note','task','save'].every(kind => of(kind)[0].project === r.project)), 'reply history');
  const calls = comms.filter(c => c.flags.activity === 'call');
  check(calls.length === 226 && calls.filter(c => c.project === null).length === 1 &&
    calls.some(c => c.project === of('tracking').find(r => ownership(r) === 'consistent').project) &&
    comms.some(c => c.flags.activity === 'unknown'), 'orphan or future call');
  return byToken;
}

const swaps = {
  bounceLead:['lead','bounceReview',true,false],
  bounceMessage:['communication','bounceReview',true,false],
  dispatch:['lead','dispatchReview',true,false],
  reply:['lead','replyReview',true,false],
  buyer:['project','buyerHistory',true,false],
  decisions:['project','ownership','consistent','conflict'],
  suppression:['communication','partyHold',true,false],
  author:['lead','missingCreator',true,false],
  link:['link','entity','person','company'],
};
// Send only validated UUIDs, closed categories and booleans to a second
// database. Nothing from the source is interpolated into SQL or argv.
function review({rows,digest}, mode) {
  verifyFixture(rows);
  const input = rows.slice();
  if (Object.hasOwn(swaps,mode)) {
    const [kind,key,a,b] = swaps[mode];
    for (const [from,to] of [[a,b],[b,a]]) {
      const i = rows.findIndex(row => row.kind === kind && row.flags[key] === from);
      check(i >= 0,'missing swap control');
      input[i] = {...rows[i],flags:{...rows[i].flags,[key]:to}};
    }
  }
  if (mode === 'call') {
    const i = rows.findIndex(r => r.flags.activity === 'call' && r.project);
    input[i] = {...rows[i],project:rows.find(r => r.flags.activity === 'unknown').project};
  }
  const lines = input.map(({kind,token,project,lead,flags:f}) =>
    [kind,token,project,lead,f.raw,f.markerHold,f.buyerHistory,f.paired,f.incomplete,f.recipientHold,f.activity,f.partyHold,
      f.ownership,f.missingCreator,f.dispatchReview,f.replyReview,f.bounceReview,f.entity].join(','));
  const result = spawnSync('psql', [
    '-XqAt','-v','ON_ERROR_STOP=1','-U','sf_history_review','-d','sf_restore',
    '-v','decision_digest='+digest,
    '-v','interrupt='+Number(mode === 'disconnect'),'-v','persist='+Number(mode !== 'rollback'),
    '-f','scripts/security/staging/review-history.sql',
  ], {encoding:'utf8',input:lines.join('\n')+'\n'});
  if (Object.hasOwn(swaps,mode) || mode === 'call') {
    check(result.status === 3 && result.stderr.includes('History evidence mismatch'),
      mode+' change not rejected by source digest');
  } else if (mode === 'duplicate') {
    check(result.status === 3 && result.stderr.includes('batch_pkey'), 'second deposit not refused');
  } else {
    check(result.status === 0 && result.stdout.trim() ===
      ({disconnect:'disconnect',rollback:'rolled back',commit:'held'})[mode],
      'review reconciliation failed: '+mode);
  }
  const fresh = spawnSync('psql', [
    '-XqAt','-v','ON_ERROR_STOP=1','-U','sf_history_review','-d','sf_restore',
    '-c', "select not exists(select from pg_catalog.pg_class where relname='held' and relpersistence='t')",
  ], {encoding:'utf8'});
  check(fresh.status === 0 && fresh.stdout.trim() === 't','review table survived disconnect');
}

function audit(db,digest,sealed=false) {
  const result = spawnSync('psql', [
    '-XqAt','-v','ON_ERROR_STOP=1','-U','sf_history_audit','-d',db,
    '-v','empty='+Number(!digest),'-v','sealed='+Number(sealed),'-v','decision_digest='+(digest ?? ''),
    '-f','scripts/security/staging/audit-history.sql',
  ], {encoding:'utf8'});
  check(result.status === 0 && result.stdout.trim() === 't','private history readback: '+db);
  if (!sealed) return;
  for (const role of ['anon','authenticated','service_role']) {
    const denied = spawnSync('psql', [
      '-XqAt','-v','ON_ERROR_STOP=1','-d',db,
      '-c','begin read only; set local role '+role+'; select count(*) from history_hold.records; rollback',
    ], {encoding:'utf8'});
    check(denied.status !== 0 && denied.stderr.includes('permission denied for schema history_hold'),
      'expected private schema denial: '+role);
  }
}

const snapshot = read();
const first = snapshot.rows;
const tokens = verifyFixture(first);
for (const mode of [...Object.keys(swaps),'call','disconnect']) {
  review(snapshot,mode);
  audit('sf_restore');
}
const second = read();
check(![...verifyFixture(second.rows).keys()].some(key => tokens.has(key)), 'token reused on retry');
review(second,'rollback');
audit('sf_restore');
review(second,'commit');
audit('sf_restore',second.digest);
review(snapshot,'duplicate');
audit('sf_restore',second.digest);
const seal = spawnSync('psql', [
  '-XqAt','-v','ON_ERROR_STOP=1','-d','sf_restore','-v','decision_digest='+second.digest,
  '-f','scripts/security/staging/seal-history.sql',
], {encoding:'utf8'});
check(seal.status === 0,'intake seal');
audit('sf_restore',second.digest,true);
// Only the private schema goes to a fresh, otherwise blank rehearsal DB.
const dump = spawnSync('pg_dump',['-Fc','-n','history_hold','sf_restore'],{maxBuffer:4*1024*1024});
check(dump.status === 0,'private backup');
const restore = spawnSync('pg_restore',['-e','-1','-d','sf_archive'],{input:dump.stdout});
check(restore.status === 0,'private restore');
audit('sf_archive',second.digest,true);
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
const pi = first.findIndex(row => row.kind === 'project');
expectReject(first.with(pi,{...first[pi],flags:{...first[pi].flags,ownership:'approved'}}),'invalid ownership signal');
const replyIndex = first.findIndex(row => row.kind === 'reply');
const other = first.find(row => row.kind === 'lead' && row.project !== first[replyIndex].project);
expectReject(first.with(replyIndex,{...first[replyIndex],lead:other.token}),'incorrect lead relationship');
console.log('Read-only history: '+size+' held; 1403 projects with paired sends, 89 contact holds, 82 overlapping; separate restore matched');
console.log('PASS five lead bounce reviews and two message flags, exact link only, both flag swaps rejected, archive verified');
