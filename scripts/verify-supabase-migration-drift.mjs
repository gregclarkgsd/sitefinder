#!/usr/bin/env node

/** Read-only guard for the known SiteFinder Supabase migration-history drift. */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';

const MIGRATION_SUFFIX = /\.sql$/i;
const REPAIR_STATES = new Set(['before', 'intermediate', 'after']);

export const EXPECTED_REMOTE_TO_LOCAL = Object.freeze({
  '20260716151011': '202607160001_initial_team_workspace',
  '20260716151126': '202607160002_harden_team_workspace',
  '20260716155210': '20260716155113_add_ccs_history_and_pipeline',
  '20260716155509': '20260716155451_enable_nightly_ccs_sync',
  '20260717050143': '20260717050119_add_project_tasks',
  '20260727091404': '20260727091353_expand_ccs_project_details',
  '20260727100418': '20260727100331_add_outreach_queue_and_history',
  '20260727100917': '20260727104500_queue_new_ccs_projects_for_outreach',
  '20260727101025': '20260727105800_harden_outreach_policies_and_indexes',
  '20260727111614': '20260727111332_add_attio_sync_tracking',
  '20260727111857': '20260727111827_optimise_sitefinder_rls_and_foreign_keys',
  '20260727210802': '20260727203557_add_attio_project_links_and_enrichment',
  '20260728202441': '20260728185448_add_research_agent_control_room',
  '20260729115834': '20260729122000_attio_contacts_and_gmail_outreach',
  '20260729120830': '20260729123000_multi_gsd_mailboxes',
  '20260729213605': '20260729185344_preserve_outreach_compliance_history',
  '20260729213622': '20260729185749_add_outreach_send_claim_state',
  '20260729213633': '20260729191614_scope_gmail_message_ids_to_mailboxes',
  '20260729213700': '20260729203556_enforce_research_candidate_approval',
  '20260730112908': '20260730103000_add_licensed_research_email_status',
});

export const REQUIRED_LOCAL_ONLY_MIGRATION = '20260727110105_add_public_ccs_schedule';

// Applied in production under the same version as the repository filename, so
// they are already paired and the history-only repair leaves them untouched.
export const ALREADY_PAIRED_MIGRATIONS = Object.freeze([
  '20260816111759_schedule_outreach_watch_and_followups',
  '20260816114627_add_sitefinder_outreach_reply_outcomes',
  '20260816123552_add_outreach_programme_snapshot',
  '20260816152759_humanise_sitefinder_outreach_copy',
  '20260816175256_schedule_initial_outreach',
  '20261004214803_phase3_presend_check',
  '20261007145812_sitefinder_multi_contact_per_project',
  '20261212190930_harden_legacy_access',
  '20261212192646_restrict_client_table_privileges',
]);

// Local migrations newer than this are not yet applied anywhere the guard
// knows about. They are reported as pending and excluded from the fingerprint.
export const LAST_RECONCILED_VERSION = '20261212192646';
// The only prerequisite inserted before an already-applied assertion. Never
// include it in the production repair batches or accept another name here.
const INSTALL_PREREQUISITE = '20261212192645_bootstrap_ccs_import_access';
const PENDING_STEM = /^(\d{14})_[a-z0-9_]+$/;
const PENDING_VERSION = /^\d{14}$/;

const REPAIRED_LOCAL_STEMS = Object.freeze([
  ...Object.values(EXPECTED_REMOTE_TO_LOCAL),
  REQUIRED_LOCAL_ONLY_MIGRATION,
]);
const EXPECTED_LOCAL_STEMS = Object.freeze([
  ...REPAIRED_LOCAL_STEMS,
  ...ALREADY_PAIRED_MIGRATIONS,
]);
const LOCAL_STEM_SET = new Set(EXPECTED_LOCAL_STEMS);
const LOCAL_VERSION_TO_STEM = new Map(EXPECTED_LOCAL_STEMS.map((stem) => [stem.split('_')[0], stem]));
const EXPECTED_OLD_REMOTE = Object.freeze(Object.keys(EXPECTED_REMOTE_TO_LOCAL));
const ALREADY_PAIRED_VERSIONS = Object.freeze(ALREADY_PAIRED_MIGRATIONS.map((stem) => stem.split('_')[0]));
const EXPECTED_LOCAL_VERSIONS = Object.freeze([...LOCAL_VERSION_TO_STEM.keys()]);

// JSON.parse keeps only the last occurrence of each key. Count keys in the
// validated input before trusting that result, including escaped key names.
function readJson(text) {
  let fields = 0;
  const data = JSON.parse(text, (_, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value))
      fields += Object.keys(value).length;
    return value;
  });
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g))
    if (token[1]) fields--;
  if (fields !== 0) throw new Error('Duplicate field in migration JSON');
  return data;
}

// Pin only the reviewed 30-file history, never pending work or hosted SQL.
export function verifyBaselineBytes(directory) {
  const manifest = readJson(fs.readFileSync(new URL('./security/migration-baseline.json', import.meta.url), 'utf8'));
  const errors = [];
  compareSets(Object.keys(manifest), EXPECTED_LOCAL_STEMS, 'baseline manifest', errors);
  for (const stem of EXPECTED_LOCAL_STEMS) {
    const file = join(directory, stem + '.sql');
    if (!fs.lstatSync(file).isFile()) throw new Error('Not a regular migration: ' + stem);
    const digest = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (manifest[stem] !== digest) errors.push('changed SQL: ' + stem);
  }
  if (errors.length) throw new Error('Local baseline mismatch: ' + errors.join('; '));
}

function isPendingMigration(value) {
  const text = String(value ?? '');
  if (text === INSTALL_PREREQUISITE || text === INSTALL_PREREQUISITE.split('_')[0]) return true;
  const version = PENDING_VERSION.test(text) ? text : text.match(PENDING_STEM)?.[1];
  return Boolean(version) && version > LAST_RECONCILED_VERSION && !LOCAL_VERSION_TO_STEM.has(version);
}

// Permit display colours, never erase arbitrary content from a listing.
const stripTerminalFormatting = value => value.replace(/\u001B\[[0-9;]*m/g, '');

function stripCellWrapping(value) {
  let cell = String(value ?? '').trim();
  if (cell.length >= 2) {
    const first = cell[0];
    const last = cell[cell.length - 1];
    if (first === last && ['`', "'", '"'].includes(first)) cell = cell.slice(1, -1).trim();
  }
  return cell;
}

function parseRemote(remote) {
  if (typeof remote !== 'string') throw new Error('Expected a string remote version');
  if (!remote) return '';
  if (!/^\d{12,14}$/.test(remote)) {
    throw new Error('Invalid remote migration version. Expected a bare migration timestamp.');
  }
  return remote;
}

function parseLocal(local, { requireStem = false } = {}) {
  if (typeof local !== 'string') throw new Error('Expected a string local version');
  if (!local) {
    if (requireStem) throw new Error('Invalid local migration value ""; expected a non-empty exact filename stem.');
    return '';
  }
  if (MIGRATION_SUFFIX.test(local)) {
    throw new Error('Invalid local migration value. Snapshots must not include .sql.');
  }
  if (LOCAL_STEM_SET.has(local)) return local;
  if (!requireStem && LOCAL_VERSION_TO_STEM.has(local)) return LOCAL_VERSION_TO_STEM.get(local);
  if (PENDING_STEM.test(local) && isPendingMigration(local)) return local;
  if (!requireStem && isPendingMigration(local)) return local;
  throw new Error(
    `Invalid local migration value. Expected an exact known version${requireStem ? ' and filename stem' : ''}.`,
  );
}

function rowsFromMapping(mapping) {
  if (!Array.isArray(mapping)) {
    throw new Error('remote_to_local must be an array of exact [remote, local filename stem] pairs.');
  }
  return mapping.map((pair) => {
    if (!Array.isArray(pair) || pair.length !== 2) {
      throw new Error('Every remote_to_local entry must be an exact two-item [remote, local] pair.');
    }
    return {
      remote: parseRemote(pair[0]),
      local: parseLocal(pair[1], { requireStem: true }),
    };
  });
}

const displayTime = /^(?:\d{12}|\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)$/;

function migrationRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw new Error('Every migrations entry must be an object with LOCAL and/or REMOTE values.');
  }
  const remoteKeys = ['remote','remote_version'].filter(key => Object.hasOwn(row,key));
  const localKeys = ['local','local_version','filename'].filter(key => Object.hasOwn(row,key));
  if (remoteKeys.length > 1 || localKeys.length > 1 ||
      Object.keys(row).some(key => ![...remoteKeys,...localKeys,'time'].includes(key)) ||
      (Object.hasOwn(row,'time') && (typeof row.time !== 'string' || !displayTime.test(row.time))))
    throw new Error('Unexpected or ambiguous migration row fields');
  const remote = parseRemote(remoteKeys.length ? row[remoteKeys[0]] : '');
  const local = parseLocal(localKeys.length ? row[localKeys[0]] : '');
  if (!remote && !local) throw new Error('Migration snapshot row has neither a local nor a remote version.');
  return { remote, local };
}

function rowsFromJson(parsed) {
  if (Array.isArray(parsed)) return { strength: 'timestamp', rows: parsed.map(migrationRow) };
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unsupported JSON snapshot. Use remote_to_local, migrations, or remote/local arrays.');
  }
  const hasMapping = Object.hasOwn(parsed, 'remote_to_local');
  const hasMigrations = Object.hasOwn(parsed, 'migrations');
  const hasRemoteOrLocal = Object.hasOwn(parsed, 'remote') || Object.hasOwn(parsed, 'local');
  const recognizedShapes = [hasMapping, hasMigrations, hasRemoteOrLocal].filter(Boolean).length;
  if (recognizedShapes !== 1) {
    throw new Error('JSON snapshot must contain exactly one supported shape.');
  }
  const allowed = hasMapping ? ['remote_to_local'] : hasMigrations ? ['migrations','message'] : ['remote','local'];
  if (Object.keys(parsed).some(key => !allowed.includes(key)) ||
      (Object.hasOwn(parsed,'message') && parsed.message !== 'Migrations listed'))
    throw new Error('Unexpected migration listing fields or status');
  if (hasMapping) {
    return { strength: 'mapping', rows: rowsFromMapping(parsed.remote_to_local) };
  }
  if (hasMigrations && Array.isArray(parsed.migrations)) {
    return { strength: 'timestamp', rows: parsed.migrations.map(migrationRow) };
  }
  if (hasRemoteOrLocal && Array.isArray(parsed.remote) && Array.isArray(parsed.local)) {
    return {
      strength: 'timestamp',
      rows: [
        ...parsed.remote.map((remote) => ({ remote: parseRemote(remote), local: '' })),
        ...parsed.local.map((local) => ({ remote: '', local: parseLocal(local) })),
      ],
    };
  }
  throw new Error('Unsupported JSON snapshot. Use pair-array remote_to_local, migrations, or both remote and local arrays.');
}

const splitTableRow = (line) => line.split(/[|│]/).map((cell) => stripCellWrapping(cell));

function rowsFromText(snapshot) {
  const visible = stripTerminalFormatting(snapshot);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(visible))
    throw new Error('Unexpected control in migration listing');
  const lines = visible.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const headerIndex = lines.findIndex((line) => {
    if (!/[|│]/.test(line)) return false;
    const cells = splitTableRow(line).map((cell) => cell.toLowerCase());
    return cells.length === 3 && cells.includes('local') && cells.includes('remote') && cells.includes('time (utc)');
  });
  if (headerIndex < 0) throw new Error('Text snapshot needs an exact delimited LOCAL and REMOTE table header.');
  if (lines.slice(0,headerIndex).some(line => /\d{12}|\b(?:error|failed|fatal)\b/i.test(line)))
    throw new Error('Unexpected version or failure before migration table');
  const header = splitTableRow(lines[headerIndex]).map((cell) => cell.toLowerCase());
  const remoteIndex = header.indexOf('remote');
  const localIndex = header.indexOf('local');
  const timeIndex = header.indexOf('time (utc)');
  return {
    strength: 'timestamp',
    rows: lines.slice(headerIndex + 1)
      .filter((line) => !/^[-─┼+|│\s]+$/.test(line))
      .map(splitTableRow)
      .map((cells) => {
        if (cells.length !== 3 || !displayTime.test(cells[timeIndex]) || (!cells[remoteIndex] && !cells[localIndex]))
          throw new Error('Incomplete or unexpected migration table row');
        return {remote:parseRemote(cells[remoteIndex]),local:parseLocal(cells[localIndex])};
      }),
  };
}

export function parseMigrationSnapshot(snapshot) {
  const text = String(snapshot).trim();
  if (!text) throw new Error('Snapshot is empty.');
  if (text.startsWith('{') || text.startsWith('[')) return rowsFromJson(readJson(text));
  return rowsFromText(text);
}

function compareSets(actual, expected, label, errors) {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const unexpected = [...actualSet].filter((value) => !expectedSet.has(value));
  const missing = [...expectedSet].filter((value) => !actualSet.has(value));
  if (unexpected.length) errors.push(`${label}: unexpected ${unexpected.join(', ')}`);
  if (missing.length) errors.push(`${label}: missing ${missing.join(', ')}`);
}

function findDuplicates(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function expectedRemoteForState(state) {
  if (state === 'before') return [...EXPECTED_OLD_REMOTE, ...ALREADY_PAIRED_VERSIONS];
  if (state === 'intermediate') return [...EXPECTED_OLD_REMOTE, ...EXPECTED_LOCAL_VERSIONS];
  return EXPECTED_LOCAL_VERSIONS;
}

// The CLI list is blind to edits under an unchanged timestamp. Compare
// independently captured, digest-only receipts, not SQL or customer data.
export function verifyLedgerReceipts(before, current, state) {
  if (!REPAIR_STATES.has(state)) throw new Error('Unknown metadata checkpoint');
  function parse(input, versions) {
    const rows = new Map();
    for (const line of input.replace(/\r?\n$/, '').split(/\r?\n/)) {
      const match = /^(\d{12,14})\|([a-f0-9]{64})$/.exec(line);
      if (!match || !versions.includes(match[1]) || rows.has(match[1]))
        throw new Error('Invalid or duplicate migration receipt');
      rows.set(match[1], match[2]);
    }
    if (rows.size !== versions.length) throw new Error('Incomplete migration receipt');
    return rows;
  }
  const original = parse(before, expectedRemoteForState('before'));
  const actual = parse(current, expectedRemoteForState(state));
  const additions = readJson(fs.readFileSync(new URL('./security/migration-additions.json', import.meta.url), 'utf8'));
  if (Object.keys(additions).length !== REPAIRED_LOCAL_STEMS.length ||
      REPAIRED_LOCAL_STEMS.some(stem => !/^[a-f0-9]{64}$/.test(additions[stem.split('_')[0]])))
    throw new Error('Invalid migration additions manifest');
  for (const [version, digest] of actual) {
    if (digest !== (original.get(version) ?? additions[version]))
      throw new Error('Migration metadata mismatch at ' + version);
  }
  return actual.size;
}

function validateTimestampTopology(rows, state, errors) {
  const paired = rows.filter((row) => row.remote && row.local);
  const remoteOnly = rows.filter((row) => row.remote && !row.local);
  const localOnly = rows.filter((row) => !row.remote && row.local);
  const alreadyPaired = ALREADY_PAIRED_MIGRATIONS.length;
  const repaired = REPAIRED_LOCAL_STEMS.length;
  const expectedCounts = {
    before: { paired: alreadyPaired, remoteOnly: EXPECTED_OLD_REMOTE.length, localOnly: repaired },
    intermediate: { paired: alreadyPaired + repaired, remoteOnly: EXPECTED_OLD_REMOTE.length, localOnly: 0 },
    after: { paired: alreadyPaired + repaired, remoteOnly: 0, localOnly: 0 },
  }[state];

  if (
    paired.length !== expectedCounts.paired
    || remoteOnly.length !== expectedCounts.remoteOnly
    || localOnly.length !== expectedCounts.localOnly
  ) {
    errors.push(
      `row topology: expected ${expectedCounts.paired} paired, ${expectedCounts.remoteOnly} remote-only, `
      + `${expectedCounts.localOnly} local-only; found ${paired.length} paired, ${remoteOnly.length} remote-only, `
      + `${localOnly.length} local-only`,
    );
  }

  const mismatchedPairs = paired
    .filter((row) => row.remote !== row.local.split('_')[0])
    .map((row) => `${row.local.split('_')[0]}→${row.remote}`);
  if (mismatchedPairs.length) {
    errors.push(`row topology: paired LOCAL and REMOTE versions differ (${mismatchedPairs.join(', ')})`);
  }

  if (state === 'intermediate') {
    compareSets(
      remoteOnly.map((row) => row.remote),
      EXPECTED_OLD_REMOTE,
      'intermediate remote-only history',
      errors,
    );
  }
}

export function verifyMigrationSnapshot(snapshot, localFilenames, state = 'before') {
  if (!REPAIR_STATES.has(state)) throw new Error(`Unknown repair state "${state}".`);
  const parsed = parseMigrationSnapshot(snapshot);
  const { strength } = parsed;
  const errors = [];
  const pendingRows = parsed.rows.filter((row) => row.local && isPendingMigration(row.local));
  for (const row of pendingRows) {
    if (row.remote && row.remote !== String(row.local).slice(0, 14)) {
      errors.push(`pending migration ${row.local} is paired with a different remote version ${row.remote}`);
    }
  }
  const rows = parsed.rows.filter((row) => !pendingRows.includes(row));
  const remoteValues = rows.map((row) => row.remote).filter(Boolean);
  const snapshotLocal = rows.map((row) => row.local).filter(Boolean);
  const allLocalFiles = localFilenames.map((filename) => {
    const rawFilename = String(filename ?? '');
    if (!rawFilename.endsWith('.sql')) {
      throw new Error(`Invalid migration filename "${rawFilename}"; expected an exact lowercase .sql basename.`);
    }
    return parseLocal(rawFilename.slice(0, -4), { requireStem: true });
  });
  const newerFiles = allLocalFiles.filter(isPendingMigration);
  const versionOf = (name) => name.split('_')[0];
  const newerByVersion = new Map(newerFiles.map((stem) => [versionOf(stem), stem]));
  const duplicates = findDuplicates(newerFiles.map(versionOf));
  if (duplicates.length) errors.push(`duplicate pending migration version: ${duplicates.join(', ')}`);
  const reported = new Set();
  const applied = new Set();
  for (const {local, remote} of pendingRows) {
    const version = versionOf(local);
    if (reported.has(version)) errors.push(`duplicate snapshot migration version: ${version}`);
    reported.add(version);
    const filename = newerByVersion.get(version);
    if (!filename || (local !== version && filename !== local)) {
      errors.push(`snapshot migration has no matching local file: ${local}`);
    }
    if (remote) applied.add(version);
  }
  const pendingLocalFiles = newerFiles.filter((stem) => !applied.has(versionOf(stem)));
  const localFiles = allLocalFiles.filter((stem) => !isPendingMigration(stem));

  const duplicateRemote = findDuplicates(remoteValues);
  const duplicateSnapshotLocal = findDuplicates(snapshotLocal);
  const duplicateLocalFiles = findDuplicates(localFiles);
  if (duplicateRemote.length) errors.push(`remote history: duplicate ${duplicateRemote.join(', ')}`);
  if (duplicateSnapshotLocal.length) errors.push(`snapshot local history: duplicate ${duplicateSnapshotLocal.join(', ')}`);
  if (duplicateLocalFiles.length) errors.push(`local migration files: duplicate ${duplicateLocalFiles.join(', ')}`);

  compareSets(remoteValues, expectedRemoteForState(state), 'remote history', errors);
  compareSets(localFiles, EXPECTED_LOCAL_STEMS, 'local migration files', errors);

  if (strength === 'mapping') {
    if (state !== 'before') errors.push('explicit remote_to_local mappings are valid only for the before state');
    compareSets(
      snapshotLocal,
      [...Object.values(EXPECTED_REMOTE_TO_LOCAL), ...ALREADY_PAIRED_MIGRATIONS],
      'mapped local history',
      errors,
    );
    const actualMapping = new Map(rows.map((row) => [row.remote, row.local]));
    const expectedMapping = [
      ...Object.entries(EXPECTED_REMOTE_TO_LOCAL),
      ...ALREADY_PAIRED_MIGRATIONS.map((stem) => [stem.split('_')[0], stem]),
    ];
    for (const [remote, expectedLocalName] of expectedMapping) {
      if (actualMapping.get(remote) !== expectedLocalName) {
        errors.push(`mapping: ${remote} must map to ${expectedLocalName}`);
      }
    }
  } else {
    compareSets(snapshotLocal, EXPECTED_LOCAL_STEMS, 'snapshot local history', errors);
    validateTimestampTopology(rows, state, errors);
  }

  if (errors.length) throw new Error(`Migration ${state} fingerprint does not match:\n- ${errors.join('\n- ')}`);
  return {
    state,
    strength,
    remoteCount: expectedRemoteForState(state).length,
    localCount: localFiles.length,
    localOnlyMigration: REQUIRED_LOCAL_ONLY_MIGRATION,
    pendingMigrations: pendingLocalFiles,
    pairedOutsideBaseline: newerFiles.filter((stem) => applied.has(versionOf(stem))),
  };
}

function cli() {
  const args = process.argv.slice(2);
  const frozen = args.indexOf('--frozen');
  if (frozen >= 0) args.splice(frozen, 1);
  const receiptFlag = args.indexOf('--receipts');
  const receipts = receiptFlag < 0 ? [] : args.splice(receiptFlag, 3).slice(1);
  if (receiptFlag >= 0 && (frozen < 0 || receipts.length !== 2 || receipts.some(path => path.startsWith('--'))))
    throw new Error('Use --frozen --receipts <approved-before> <current>');
  const stateFlag = args.indexOf('--state');
  let state = 'before';
  if (stateFlag >= 0) {
    state = args[stateFlag + 1];
    if (!REPAIR_STATES.has(state)) throw new Error('Expected --state before|intermediate|after');
    args.splice(stateFlag, 2);
  }
  const [snapshotPath, migrationsDirectory = 'supabase/migrations'] = args;
  if (!snapshotPath || args.length > 2 || args.some(arg => arg.startsWith('--'))) {
    process.stderr.write(
      'Usage: node scripts/verify-supabase-migration-drift.mjs [--frozen --receipts <approved-before> <current>] [--state before|intermediate|after] '
      + '<snapshot.json|snapshot.txt> [migrations-directory]\n',
    );
    process.exitCode = 2;
    return;
  }
  const snapshot = fs.readFileSync(snapshotPath, 'utf8');
  const migrationEntries = fs.readdirSync(migrationsDirectory, { withFileTypes: true })
    .filter((entry) => entry.name.toLowerCase().endsWith('.sql'));
  const nonFiles = migrationEntries.filter((entry) => !entry.isFile()).map((entry) => entry.name);
  if (nonFiles.length) throw new Error(`Migration directory contains non-file SQL entries: ${nonFiles.join(', ')}`);
  const localFilenames = migrationEntries.map((entry) => entry.name);
  const report = verifyMigrationSnapshot(snapshot, localFilenames, state);
  if (frozen >= 0 && report.strength !== 'timestamp') {
    throw new Error('Frozen repair requires a migration list. A mapping is a separate audit record, not a ledger snapshot.');
  }
  verifyBaselineBytes(migrationsDirectory);
  if (frozen >= 0 && (report.pendingMigrations.length || report.pairedOutsideBaseline.length)) {
    throw new Error('Frozen repair requires only the 30 baseline files. Stop; do not repair from this checkout.');
  }
  if (frozen >= 0) {
    if (!receipts.length) throw new Error('Frozen repair requires --receipts <approved-before> <current>');
    const [reference, current] = receipts.map(path => fs.lstatSync(path, {bigint:true}));
    if (!reference.isFile() || !current.isFile() ||
        (reference.dev === current.dev && reference.ino === current.ino))
      throw new Error('Expected two separate regular migration receipt files');
    verifyLedgerReceipts(fs.readFileSync(receipts[0],'utf8'), fs.readFileSync(receipts[1],'utf8'), state);
    process.stdout.write('Migration metadata matches the supplied baseline and expected additions.\n');
  }
  process.stdout.write(
    `Verified ${report.state} baseline: ${report.remoteCount} remote, ${report.localCount} local (SHA-256 checked).\n`
    + (frozen < 0 ? 'Diagnostic only; use --frozen for the repair preflight.\n' : '')
    + (report.pairedOutsideBaseline.length
      ? `Additional pairs outside baseline: ${report.pairedOutsideBaseline.join(', ')}.\n` : '')
    + (report.pendingMigrations.length
      ? `Local migrations not paired in snapshot: ${report.pendingMigrations.join(', ')}.\n`
      : ''),
  );
}

// A symlinked CLI used to exit successfully without running any checks.
// Resolve both paths on older Node 22 builds without import.meta.main.
if (import.meta.main ?? (process.argv[1] && fs.existsSync(process.argv[1]) &&
    fs.realpathSync(import.meta.filename) === fs.realpathSync(process.argv[1]))) cli();
