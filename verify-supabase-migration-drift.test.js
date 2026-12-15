import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALREADY_PAIRED_MIGRATIONS,
  EXPECTED_REMOTE_TO_LOCAL,
  REQUIRED_LOCAL_ONLY_MIGRATION,
  verifyLedgerReceipts,
  verifyMigrationSnapshot,
} from './scripts/verify-supabase-migration-drift.mjs';

const repairedLocalStems = [
  ...Object.values(EXPECTED_REMOTE_TO_LOCAL),
  REQUIRED_LOCAL_ONLY_MIGRATION,
];
const expectedLocalFiles = [...repairedLocalStems, ...ALREADY_PAIRED_MIGRATIONS].map((value) => `${value}.sql`);
const expectedLocalVersions = repairedLocalStems.map((value) => value.split('_')[0]);
const alreadyPairedVersions = ALREADY_PAIRED_MIGRATIONS.map((value) => value.split('_')[0]);
const allLocalVersions = [...expectedLocalVersions, ...alreadyPairedVersions];
const expectedOldRemote = Object.keys(EXPECTED_REMOTE_TO_LOCAL);
const exactMappingPairs = [
  ...Object.entries(EXPECTED_REMOTE_TO_LOCAL),
  ...ALREADY_PAIRED_MIGRATIONS.map((stem) => [stem.split('_')[0], stem]),
];
const exactSnapshot = JSON.stringify({ remote_to_local: exactMappingPairs });

function cliTable(remote, local, { ansi = false, prose = '' } = {}) {
  return cliRows([
    ...alreadyPairedVersions.map((version) => pairedRow(version)),
    ...remote.map((version) => `                  │ \`${version}\` │ 2026-07-30 00:00:00`),
    ...local.map((version) => `  \`${version}\` │                  │ 2026-07-30 00:00:00`),
  ], { ansi, prose });
}

function cliRows(rows, { ansi = false, prose = '' } = {}) {
  const header = '`LOCAL`         │ `REMOTE`         │ `TIME (UTC)`';
  return `${prose}${ansi ? `\u001B[1m${header}\u001B[0m` : header}
──────────────────┼──────────────────┼────────────────────
${rows.join('\n')}`;
}

function pairedRow(localVersion, remoteVersion = localVersion) {
  return `  \`${localVersion}\` │ \`${remoteVersion}\` │ 2026-07-30 00:00:00`;
}

function stateTable(state) {
  const paired = allLocalVersions.map((version) => pairedRow(version));
  if (state === 'intermediate') {
    return cliRows([
      ...paired,
      ...expectedOldRemote.map((version) => `                  │ \`${version}\` │ 2026-07-30 00:00:00`),
    ]);
  }
  if (state === 'after') return cliRows(paired);
  return cliTable(expectedOldRemote, expectedLocalVersions);
}

test('accepts the exact verified semantic before-state mapping', () => {
  const report = verifyMigrationSnapshot(exactSnapshot, expectedLocalFiles);
  assert.equal(report.state, 'before');
  assert.equal(report.remoteCount, 29);
  assert.equal(report.localCount, 30);
});

const additions = JSON.parse(readFileSync('scripts/security/migration-additions.json', 'utf8'));
function receipt(state) {
  const versions = [...alreadyPairedVersions, ...(state === 'after' ? [] : expectedOldRemote),
    ...(state === 'before' ? [] : expectedLocalVersions)];
  return versions.map(version => version + '|' + (additions[version] ?? version.padEnd(64,'0'))).join('\n');
}

test('reject edits under unchanged versions and incomplete or duplicated receipts', () => {
  const before = receipt('before');
  for (const [state,count] of [['before',29],['intermediate',50],['after',30]]) {
    const rows = receipt(state).split('\n');
    assert.equal(verifyLedgerReceipts(before,rows.toReversed().join('\r\n')+'\r\n',state),count);
    for (const index of [0,rows.length-1]) {
      const altered = rows.with(index,rows[index].split('|')[0]+'|'+'f'.repeat(64));
      assert.throws(()=>verifyLedgerReceipts(before,altered.join('\n'),state), /metadata mismatch/);
    }
    assert.throws(()=>verifyLedgerReceipts(before,rows.slice(1).join('\n'),state),/Incomplete/);
    assert.throws(()=>verifyLedgerReceipts(before,rows.with(1,rows[0]).join('\n'),state),/duplicate/);
    assert.throws(()=>verifyLedgerReceipts(before,rows.join('\n')+'|unexpected',state),/Invalid/);
  }
});

test('frozen CLI checks SQL bytes and excludes extra migrations in every repair state', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sitefinder-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const snapshot = join(root, 'ledger.txt');
  const entry=join(root,'linked-guard.mjs');
  symlinkSync(join(process.cwd(),'scripts/verify-supabase-migration-drift.mjs'),entry);
  const missing=spawnSync(process.execPath,[entry],{encoding:'utf8'});
  assert.equal(missing.status,2);
  assert.match(missing.stderr,/Usage:/);
  for (const file of expectedLocalFiles) {
    copyFileSync(join('supabase/migrations', file), join(root, file));
  }
  const baseline = join(root,'approved.txt');
  const current = join(root,'current.txt');
  writeFileSync(baseline,receipt('before'));
  function run(state, extra = '', frozen = true, listing = stateTable(state), inputs = [baseline,current]) {
    writeFileSync(snapshot, listing + extra);
    writeFileSync(current,receipt(state));
    return spawnSync(process.execPath, [
      'scripts/verify-supabase-migration-drift.mjs', ...(frozen ? ['--frozen'] : []),
      ...(frozen && inputs.length ? ['--receipts',...inputs] : []),
      '--state', state, snapshot, root,
    ], { encoding: 'utf8' });
  }
  const states = ['before', 'intermediate', 'after'];
  for (const state of states) {
    writeFileSync(snapshot, stateTable(state));
    writeFileSync(current, receipt(state));
    const check=()=>spawnSync(process.execPath,[entry,'--frozen','--receipts',baseline,current,
      '--state',state,snapshot,root],{encoding:'utf8'});
    const verified=check();
    assert.equal(verified.status,0,verified.stderr);
    assert.ok(verified.stdout.includes('Verified '+state+' baseline'));
    writeFileSync(current,'|UNVERIFIED\n');
    const rejected=check();
    assert.notEqual(rejected.status,0);
    assert.equal(rejected.stdout,'');
    assert.match(rejected.stderr,/Invalid or duplicate migration receipt/);
  }
  assert.match(run('before','',true,undefined,[]).stderr,/requires --receipts/);
  assert.match(run('before','',true,undefined,[baseline,baseline]).stderr,/two separate/);
  const mapping = run('before', '', true, exactSnapshot);
  assert.notEqual(mapping.status, 0);
  assert.match(mapping.stderr, /requires a migration list/);
  assert.equal(run('before', '', false, exactSnapshot).status, 0);
  for (const state of states) {
    const result = run(state);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /30 local \(SHA-256 checked\)/);
    assert.match(result.stdout, /Migration metadata matches/);
  }
  const changed = expectedLocalFiles[0];
  writeFileSync(join(root, changed), 'SELECT 1;');
  const drift = run('before');
  assert.notEqual(drift.status, 0);
  assert.match(drift.stderr, /changed SQL: 202607160001_initial_team_workspace/);
  copyFileSync(join('supabase/migrations', changed), join(root, changed));

  for (const stem of ['20261212192645_bootstrap_ccs_import_access', '20261212192838_add_tenants_and_memberships']) {
    const path = join(root, stem + '.sql');
    writeFileSync(path, 'SELECT 1;');
    const paired = '\n' + pairedRow(stem.split('_')[0]);
    for (const state of states) {
      for (const extra of ['', paired]) {
        const rejected = run(state, extra);
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /Frozen repair requires only the 30 baseline files/);
      }
    }
    const diagnostic = run('before', paired, false);
    assert.equal(diagnostic.status, 0, diagnostic.stderr);
    assert.match(diagnostic.stdout, /Diagnostic only/);
    assert.ok(diagnostic.stdout.includes('Additional pairs outside baseline: ' + stem));
    rmSync(path);
  }
});

test('accepts the exact 50-row ANSI/backtick CLI before-state fingerprint', () => {
  const snapshot = cliTable(expectedOldRemote, expectedLocalVersions, { ansi: true });
  const report = verifyMigrationSnapshot(snapshot, expectedLocalFiles, 'before');
  assert.equal(report.remoteCount, 29);
});

test('accepts Supabase-style JSON migrations with unpaired before-state rows', () => {
  const migrations = [
    ...expectedOldRemote.map((remote) => ({ local: '', remote })),
    ...expectedLocalVersions.map((local) => ({ local, remote: '' })),
    ...alreadyPairedVersions.map((version) => ({ local: version, remote: version })),
  ];
  const report = verifyMigrationSnapshot(JSON.stringify({ migrations }), expectedLocalFiles, 'before');
  assert.equal(report.localCount, 30);
});

for (const state of ['before','intermediate','after']) {
  const migrations = [
    ...alreadyPairedVersions.map(local=>({local,remote:local})),
    ...expectedLocalVersions.map(local=>({local,remote:state==='before'?'':local})),
    ...(state==='after'?[]:expectedOldRemote.map(remote=>({local:'',remote}))),
  ];
  const listing=JSON.stringify({migrations,message:'Migrations listed'});
  const read=snapshot=>verifyMigrationSnapshot(snapshot,expectedLocalFiles,state);
  test(state+' refuses conflicting or repeated JSON fields even with the expected version counts',()=>{
    const amend=props=>JSON.stringify({migrations:[{...migrations[0],...props},...migrations.slice(1)]});
    assert.equal(read(listing).state,state);
    const invalid=[
      amend({time:'read failed'}),amend({remote:null}),
      amend({remote_version:'20991231000000'}),amend({local_version:'20991231000000'}),
      amend({filename:'other'}),amend({remote:[migrations[0].remote]}),
      amend({local:[migrations[0].local]}),amend({extra_remote:'20991231000000'}),
      listing.replace('"remote":','"remote":"20991231000000","remote":'),
      listing.replace('"remote":','"rem\\u006fte":"20991231000000","remote":'),
      listing.replace('"migrations":','"migrations":[],"migrations":'),
      JSON.stringify({migrations,error:'partial listing'}),
    ];
    const missed=invalid.flatMap((input,i)=>{
      try{read(input);return [i]}catch{return []}
    });
    assert.deepEqual(missed,[]);
  });
  test(state+' refuses incomplete, ambiguous or mixed-format table captures',()=>{
    const listing=stateTable(state);
    assert.equal(read(listing).state,state);
    const malformed=[
      '20991231000000 │ │\n'+listing, 'ERROR: reading failed\n'+listing,
      listing.replace('2026-07-30 00:00:00','read failed'),
      listing+'\n20991231000000',listing+'\nERROR: read failed',listing+'\n │ │ 20991231000000',
      listing.replace('TIME (UTC)','REMOTE` │ `TIME (UTC)'),
      listing.replace('2026-07-30 00:00:00','2026-07-30 00:00:00 │ 20991231000000'),
      listing.replace(' │ 2026-07-30 00:00:00',''),
      '{"migrations": [\n'+listing,
      listing+'\n\u001b]20991231000000\u0007',
    ];
    const missed=malformed.flatMap((input,i)=>{
      try{read(input);return [i]}catch{return []}
    });
    assert.deepEqual(missed,[]);
  });
}

test('accepts and distinguishes intermediate and after repair states', () => {
  const intermediate = stateTable('intermediate');
  const after = stateTable('after');
  assert.equal(verifyMigrationSnapshot(intermediate, expectedLocalFiles, 'intermediate').remoteCount, 50);
  assert.equal(verifyMigrationSnapshot(after, expectedLocalFiles, 'after').remoteCount, 30);
});

test('partial additions or removals never qualify for a repair or recovery checkpoint', () => {
  const additions = [...expectedLocalVersions].sort();
  const assertStop = (added, removed) => {
    const migrations = [
      ...alreadyPairedVersions.map(local => ({local, remote: local})),
      ...additions.map((local, i) => ({local, remote: i < added ? local : ''})),
      ...expectedOldRemote.slice(removed).map(remote => ({local: '', remote})),
    ];
    for (const state of ['before', 'intermediate', 'after']) {
      assert.throws(() => verifyMigrationSnapshot(JSON.stringify({migrations}), expectedLocalFiles, state),
        /remote history:/, `added=${added}, removed=${removed}, state=${state}`);
    }
  };
  for (let i = 1; i < additions.length; i++) assertStop(i, 0);
  for (let i = 1; i < expectedOldRemote.length; i++) assertStop(additions.length, i);
});

test('rejects impossible paired and unpaired CLI row topology in every state', () => {
  const impossibleBefore = cliRows([
    ...expectedOldRemote.map((remote, index) => pairedRow(expectedLocalVersions[index], remote)),
    `  \`${expectedLocalVersions.at(-1)}\` │                  │ 2026-07-30 00:00:00`,
  ]);
  assert.throws(
    () => verifyMigrationSnapshot(impossibleBefore, expectedLocalFiles, 'before'),
    /row topology: expected 9 paired/,
  );

  const impossibleIntermediate = cliTable(
    [...expectedOldRemote, ...expectedLocalVersions],
    expectedLocalVersions,
  );
  assert.throws(
    () => verifyMigrationSnapshot(impossibleIntermediate, expectedLocalFiles, 'intermediate'),
    /row topology: expected 30 paired/,
  );

  const rotated = [...expectedLocalVersions.slice(1), expectedLocalVersions[0]];
  const impossibleAfter = cliRows(expectedLocalVersions.map((local, index) => pairedRow(local, rotated[index])));
  assert.throws(
    () => verifyMigrationSnapshot(impossibleAfter, expectedLocalFiles, 'after'),
    /paired LOCAL and REMOTE versions differ/,
  );
});

test('rejects an unexpected remote migration entry', () => {
  const snapshot = JSON.stringify({
    remote_to_local: [
      ...exactMappingPairs,
      ['20990101000000', EXPECTED_REMOTE_TO_LOCAL['20260716151011']],
    ],
  });
  assert.throws(() => verifyMigrationSnapshot(snapshot, expectedLocalFiles), /remote history: unexpected 20990101000000/);
});

test('rejects a missing local migration file', () => {
  assert.throws(
    () => verifyMigrationSnapshot(
      exactSnapshot,
      expectedLocalFiles.filter((filename) => !filename.startsWith('20260727110105_')),
    ),
    /local migration files: missing 20260727110105_add_public_ccs_schedule/,
  );
});

test('rejects a changed remote-to-local mapping', () => {
  const changed = exactMappingPairs.map(([remote, local]) => [
    remote,
    remote === '20260716151011' ? '202607160002_harden_team_workspace' : local,
  ]);
  assert.throws(
    () => verifyMigrationSnapshot(JSON.stringify({ remote_to_local: changed }), expectedLocalFiles),
    /mapping: 20260716151011 must map to 202607160001_initial_team_workspace/,
  );
});

test('rejects an empty strong mapping value', () => {
  const changed = exactMappingPairs.map(([remote, local]) => [remote, remote === '20260716151011' ? '' : local]);
  assert.throws(
    () => verifyMigrationSnapshot(JSON.stringify({ remote_to_local: changed }), expectedLocalFiles),
    /Invalid local migration value/,
  );
});

test('rejects duplicate semantic mapping pairs and legacy object mappings', () => {
  const duplicate = [...exactMappingPairs, exactMappingPairs[0]];
  assert.throws(
    () => verifyMigrationSnapshot(JSON.stringify({ remote_to_local: duplicate }), expectedLocalFiles),
    /remote history: duplicate/,
  );
  assert.throws(
    () => verifyMigrationSnapshot(
      JSON.stringify({ remote_to_local: EXPECTED_REMOTE_TO_LOCAL }),
      expectedLocalFiles,
    ),
    /remote_to_local must be an array/,
  );
});

test('rejects conflicting JSON snapshot shapes', () => {
  assert.throws(
    () => verifyMigrationSnapshot(
      JSON.stringify({ remote_to_local: exactMappingPairs, migrations: [] }),
      expectedLocalFiles,
    ),
    /exactly one supported shape/,
  );
});

test('rejects quote-wrapped identifiers outside display tables', () => {
  const quoted = exactMappingPairs.map(([remote, local], index) => (
    index === 0 ? [`\`${remote}\``, local] : [remote, local]
  ));
  assert.throws(
    () => verifyMigrationSnapshot(JSON.stringify({ remote_to_local: quoted }), expectedLocalFiles),
    /Invalid remote migration version/,
  );
});

test('rejects filesystem basenames that the Supabase CLI ignores', () => {
  const uppercase = [...expectedLocalFiles];
  uppercase[0] = uppercase[0].replace(/\.sql$/, '.SQL');
  assert.throws(
    () => verifyMigrationSnapshot(exactSnapshot, uppercase),
    /exact lowercase \.sql basename/,
  );

  const padded = [...expectedLocalFiles];
  padded[0] = ` ${padded[0]}`;
  assert.throws(
    () => verifyMigrationSnapshot(exactSnapshot, padded),
    /Invalid local migration value/,
  );

  const quoted = [...expectedLocalFiles];
  quoted[0] = `\`${quoted[0]}\``;
  assert.throws(
    () => verifyMigrationSnapshot(exactSnapshot, quoted),
    /exact lowercase \.sql basename/,
  );
});

test('rejects a remote-only timestamp snapshot', () => {
  const snapshot = JSON.stringify({ migrations: expectedOldRemote.map((remote) => ({ remote })) });
  assert.throws(
    () => verifyMigrationSnapshot(snapshot, expectedLocalFiles),
    /snapshot local history: missing/,
  );
});

test('rejects a truncated local timestamp instead of expanding it', () => {
  const local = [...expectedLocalVersions];
  local[0] = local[0].slice(0, -1);
  assert.throws(
    () => verifyMigrationSnapshot(cliTable(expectedOldRemote, local), expectedLocalFiles),
    /Invalid local migration value/,
  );
});

test('rejects duplicate remote and local snapshot rows', () => {
  assert.throws(
    () => verifyMigrationSnapshot(
      cliTable([...expectedOldRemote, expectedOldRemote[0]], expectedLocalVersions),
      expectedLocalFiles,
    ),
    /remote history: duplicate/,
  );
  assert.throws(
    () => verifyMigrationSnapshot(
      cliTable(expectedOldRemote, [...expectedLocalVersions, expectedLocalVersions[0]]),
      expectedLocalFiles,
    ),
    /snapshot local history: duplicate/,
  );
});

test('rejects malformed remote values including .sql suffixes', () => {
  const remote = [...expectedOldRemote];
  remote[0] = `${remote[0]}.sql`;
  assert.throws(
    () => verifyMigrationSnapshot(cliTable(remote, expectedLocalVersions), expectedLocalFiles),
    /Invalid remote migration version/,
  );
});

test('ignores prose mentioning local and remote before the exact table header', () => {
  const snapshot = cliTable(expectedOldRemote, expectedLocalVersions, {
    prose: 'Local and remote histories were captured for review.\nLOCAL │ REMOTE │ NOTES\n',
  });
  assert.equal(verifyMigrationSnapshot(snapshot, expectedLocalFiles).remoteCount, 29);
});

test('reports newer local migrations as pending instead of rejecting them', () => {
  const pending = '20270101000000_add_example_pending_change';
  const report = verifyMigrationSnapshot(exactSnapshot, [...expectedLocalFiles, `${pending}.sql`]);
  assert.deepEqual(report.pendingMigrations, [pending]);
  assert.equal(report.localCount, 30);

  const table = cliTable(expectedOldRemote, [...expectedLocalVersions, '20270101000000']);
  assert.deepEqual(
    verifyMigrationSnapshot(table, [...expectedLocalFiles, `${pending}.sql`]).pendingMigrations,
    [pending],
  );
});

test('rejects an unknown local migration older than the reconciled history', () => {
  assert.throws(
    () => verifyMigrationSnapshot(exactSnapshot, [...expectedLocalFiles, '20260801000000_sneaky_backdated.sql']),
    /Invalid local migration value/,
  );
});

test('reports only the exact import prerequisite separately from the immutable baseline', () => {
  const stem = '20261212192645_bootstrap_ccs_import_access';
  const version = stem.split('_')[0];
  const files = [...expectedLocalFiles, stem + '.sql'];
  const before = cliTable(expectedOldRemote, [...expectedLocalVersions, version]);
  const report = verifyMigrationSnapshot(before, files);
  assert.equal(report.localCount, 30);
  assert.deepEqual(report.pendingMigrations, [stem]);
  assert.throws(() => verifyMigrationSnapshot(before, expectedLocalFiles), /no matching local file/);
  assert.throws(() => verifyMigrationSnapshot(before, [...expectedLocalFiles, version + '_other.sql']),
    /Invalid local migration value/);
  for (const state of ['before', 'intermediate', 'after']) {
    assert.deepEqual(verifyMigrationSnapshot(stateTable(state), files, state).pendingMigrations, [stem]);
    assert.deepEqual(verifyMigrationSnapshot(stateTable(state) + '\n' + pairedRow(version), files, state).pendingMigrations, []);
  }
});

test('rejects conflicting filenames with the same pending version', () => {
  assert.throws(() => verifyMigrationSnapshot(exactSnapshot, [
    ...expectedLocalFiles, '20270102000000_lock_down_anon_access.sql',
    '20270102000000_add_tender_notices.sql',
  ]), /duplicate pending migration version/);
});

test('requires matching files for newer pairs and only reports unapplied work', () => {
  const version = '20270103000000';
  const file = version + '_harden_legacy_access.sql';
  const snapshot = stateTable('before') + '\n' + pairedRow(version);
  assert.throws(() => verifyMigrationSnapshot(snapshot, expectedLocalFiles), /no matching local file/);
  const files = [...expectedLocalFiles, file];
  assert.deepEqual(verifyMigrationSnapshot(snapshot, files).pendingMigrations, []);
  assert.throws(() => verifyMigrationSnapshot(snapshot + '\n' + pairedRow(version), files),
    /duplicate snapshot migration version/);
});

test('rejects a remote-only migration newer than the reconciled history', () => {
  const table = cliRows([
    ...alreadyPairedVersions.map((version) => pairedRow(version)),
    ...expectedOldRemote.map((version) => `                  │ \`${version}\` │ 2026-07-30 00:00:00`),
    ...expectedLocalVersions.map((version) => `  \`${version}\` │                  │ 2026-07-30 00:00:00`),
    `                  │ \`20270101000000\` │ 2026-07-30 00:00:00`,
  ]);
  assert.throws(() => verifyMigrationSnapshot(table, expectedLocalFiles), /remote history: unexpected 20270101000000/);
});
