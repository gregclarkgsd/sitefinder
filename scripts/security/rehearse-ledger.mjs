// Disposable fixture only. No project link, external backup, hosted database,
// caller-provided connection or real ledger statements.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_REMOTE_TO_LOCAL, REQUIRED_LOCAL_ONLY_MIGRATION,
  ALREADY_PAIRED_MIGRATIONS, verifyBaselineBytes, verifyMigrationSnapshot, verifyLedgerReceipts,
} from '../verify-supabase-migration-drift.mjs';

assert.equal(process.argv.length, 2, 'This fixture takes no arguments');
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'node_modules/.bin/supabase');
const cwd = mkdtempSync('/tmp/sf-ledger-');
const migrations = join(cwd, 'supabase/migrations');
const env = {PATH:process.env.PATH, DO_NOT_TRACK:'1', LC_ALL:'C'};
const run = (cmd, args, input) => execFileSync(cmd, args, {
  cwd, env, encoding:'utf8', input, timeout:30000, stdio:'pipe',
});
assert.equal(run(cli, ['--version']).trim(), '2.110.0');
assert.match(run('initdb', ['--version']), /PostgreSQL\) 17\./);
const repaired = [...Object.values(EXPECTED_REMOTE_TO_LOCAL), REQUIRED_LOCAL_ONLY_MIGRATION].sort();
const local = [...repaired, ...ALREADY_PAIRED_MIGRATIONS];
const version = stem => stem.split('_')[0];
const original = [...Object.keys(EXPECTED_REMOTE_TO_LOCAL), ...ALREADY_PAIRED_MIGRATIONS.map(version)];
mkdirSync(migrations,{recursive:true});
for (const stem of local) {
  const file = stem+'.sql';
  copyFileSync(join(root,'supabase/migrations',file),join(migrations,file));
}
const files = readdirSync(migrations);
assert.equal(files.length,30);
verifyBaselineBytes(migrations);

const cluster = join(cwd,'data');
const role = 'fixture_' + randomBytes(12).toString('hex');
run('initdb',['-D',cluster,'-U',role,'--auth-local=trust','--auth-host=reject','--locale=C','--encoding=UTF8']);
run('pg_ctl',['-D',cluster,'-l',join(cwd,'postgres.log'),'-o',"-k "+cwd+" -c listen_addresses='' -c wal_level=logical","-w","start"]);
try {
  const connection = ['-h',cwd,'-U',role];
  const database = 'sf_ci';
  run('createdb',[...connection,database]);
  const psql = db => ['-XqAt','-v','ON_ERROR_STOP=1',...connection,'-d',db];
  const sql = (input,db=database) => run('psql',psql(db),input).trim();
  assert.equal(sql("select current_setting('data_directory') where inet_server_addr() is null and current_setting('listen_addresses')=''"),cluster);
  // CLI 2.110 requires a non-empty authority. pgx uses the Unix socket
  // from the query; even a fallback must not select a real database role.
  const address='postgresql://'+role+'@127.0.0.1:1/'+database+'?host='+encodeURIComponent(cwd)+'&port=5432&sslmode=disable';
  const migration = (...args) => run(cli,['migration',...args,'--db-url',address]);
  const receipt = (db=database,reader=false) => run('psql',[...psql(db),
    ...(reader ? ['-c','set role fixture_ledger_reader'] : []),
    '-c','set default_transaction_read_only=on','-f',join(root,'scripts/security/migration-receipt.sql')]);
  let checkpoint = 0;
  const save = (name, text) => {
    const path = join(cwd,name);
    writeFileSync(path,text,{flag:'wx',mode:0o600});
    return path;
  };
  const verify = state => {
    verifyBaselineBytes(migrations);
    const snapshot = migration('list','--output-format','json');
    const report = verifyMigrationSnapshot(snapshot,files,state);
    assert.deepEqual(report.pendingMigrations,[]);
    assert.deepEqual(report.pairedOutsideBaseline,[]);
    const retained = state === 'after' ? ALREADY_PAIRED_MIGRATIONS.map(version) : original;
    const expected = state === 'before' ? original : [...retained, ...repaired.map(version)];
    const stored = sql('select version from supabase_migrations.schema_migrations order by version');
    assert.deepEqual(stored.split('\n'), [...expected].sort());
    const current = receipt();
    assert.equal(verifyLedgerReceipts(before,current,state),report.remoteCount);
    const prefix = ++checkpoint+'-'+state;
    const fresh = save(prefix+'.receipt',current);
    // Exercise the operator command on each real CLI format, keeping fresh
    // captures separate even when returning to a previous state.
    for (const [format,listing] of [['json',snapshot],['txt',migration('list')]]) {
      const result=run(process.execPath,[join(root,'scripts/verify-supabase-migration-drift.mjs'),
        '--frozen','--state',state,'--receipts',reference,fresh,save(prefix+'.'+format,listing),migrations]);
      assert.ok(result.includes('Verified '+state+' baseline: '+report.remoteCount+' remote, 30 local (SHA-256 checked).'));
      assert.match(result,/Migration metadata matches/);
    }
    assert.equal(sql(`select not exists(
      select * from fixture.original where version in ('${retained.join("','")}')
      except all table supabase_migrations.schema_migrations)`),'t',
      'An original migration name or statement array changed during ' + state);
    assert.deepEqual(application(database),baseline,'Application changed at '+state);
    console.log('PASS',state,report.remoteCount,'synthetic ledger rows, frozen guard on JSON and text');
  };
  sql(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
    insert into supabase_migrations.schema_migrations
    select v, 'fixture_'||v, array['select 1;', 'select ''fixture, '||v||''';']
    from unnest(array['${original.join("','")}']) v;
    create schema fixture;
    create table fixture.original as table supabase_migrations.schema_migrations;`);
  const matches = reference => `select not exists(
    (table fixture.${reference} except all table supabase_migrations.schema_migrations)
    union all (table supabase_migrations.schema_migrations except all table fixture.${reference}))`;
  const originalMatches = db => sql(matches('original'),db);
  const add = () => migration('repair','--status','applied',...repaired.map(version));
  const revert = versions => migration('repair','--status','reverted',...versions);
  const stage = join(root,'scripts/security/staging');
  const schema = local.filter(name=>name!=='20260716155451_enable_nightly_ccs_sync').sort();
  assert.equal(schema.length,29);
  run('psql',[...psql(database),'-1','-c','set client_min_messages=warning',
    '-f',join(stage,'bootstrap.sql'),...schema.flatMap(name=>['-f',join(migrations,name+'.sql')]),
    '-f',join(stage,'ledger-business.sql')]);
  // Stable only within this isolated run, so pg_dump's random psql guard
  // doesn't mask a change to a note, a grant or a policy.
  const dumpKey = randomBytes(32).toString('hex');
  const application = db => {
    const dump = run('pg_dump',[...connection,'-d',db,'-N','fixture','-N','supabase_migrations',
      '--restrict-key',dumpKey]);
    return {hash:createHash('sha256').update(dump).digest('hex'),
      access:run('psql',[...psql(db),'-f',join(stage,'ledger-access.sql')]).trim().split('\n')};
  };
  const baseline = application(database);
  // Anonymous schedules; non-staff projects/notes; legacy staff
  // projects, notes, leads, suppressions and communications.
  assert.deepEqual(baseline.access,['2','0','0','2','1','2','1','1']);
  const archive = join(cwd,'before.dump');
  run('pg_dump',[...connection,'-Fc','-d',database,'-f',archive]);
  run('createdb',[...connection,'sf_recovery']);
  run('pg_restore',[...connection,'-d','sf_recovery','-1','-e',archive]);
  assert.deepEqual(application('sf_recovery'),baseline,'Backup changed the application');
  assert.equal(originalMatches('sf_recovery'),'t');
  console.log('PASS fresh database restore, grants, RLS and publication');
  run('createdb',[...connection,'-T','sf_recovery','sf_before']);
  // Reproduce the old split write outside the clean restore used below.
  run('psql',[...psql('sf_before'),'-f',join(stage,'legacy-import-before.sql')]);
  console.log('REPRODUCED two running imports and a queued lead without its schedule');
  sql("update public.project_notes set note='changed' where project_id='site42'",'sf_recovery');
  assert.notEqual(application('sf_recovery').hash,baseline.hash);
  sql('revoke update on public.ccs_project_schedule from service_role','sf_recovery');
  assert.throws(()=>application('sf_recovery'),/Importer access incomplete/);
  console.log('PASS detected changed note and missing importer grant in disposable copy');
  // Restore the fixture's deliberately removed grant and changed note
  // before using this copy to rehearse candidate application changes.
  sql("grant update on public.ccs_project_schedule to service_role; update public.project_notes set note='Keep this note' where project_id='site42'",'sf_recovery');
  assert.deepEqual(application('sf_recovery'),baseline,'Original application not restored');
  const restore = run('pg_restore',['-a','-n','supabase_migrations','-t','schema_migrations','-f','-',archive]);
  assert.match(restore,/^COPY supabase_migrations\.schema_migrations \(version, name, statements\) FROM stdin;$/m);
  const before = receipt();
  const reference = save('original.receipt',before);
  verify('before');
  // Test the read-only capture against the separate, disposable incident copy.
  // A filtered result can have every expected version yet omit a later entry.
  const changeCopy = text => sql(text,'sf_before');
  const readCopy = () => receipt('sf_before',true);
  const withheld = () => {
    const result=readCopy();
    assert.equal(result,'|UNVERIFIED\n','Unverified ledger emitted row contents');
    assert.throws(()=>verifyLedgerReceipts(before,result,'before'),/Invalid or duplicate/);
  };
  changeCopy(`create role fixture_ledger_reader nologin;
    grant usage on schema supabase_migrations to fixture_ledger_reader;
    grant select(version,name,statements) on supabase_migrations.schema_migrations to fixture_ledger_reader;`);
  assert.equal(readCopy(),before);
  changeCopy(`alter table supabase_migrations.schema_migrations enable row level security;
    create policy fixture_visibility on supabase_migrations.schema_migrations for select
      to fixture_ledger_reader using (version <> '20991231000000');
    insert into supabase_migrations.schema_migrations values ('20991231000000','later',array['select 1;']);`);
  assert.equal(changeCopy('select count(*) from supabase_migrations.schema_migrations'),'30');
  assert.equal(changeCopy('set role fixture_ledger_reader; select count(version) from supabase_migrations.schema_migrations'),'29');
  withheld();
  changeCopy(`alter table supabase_migrations.schema_migrations disable row level security;
    delete from supabase_migrations.schema_migrations where version='20991231000000';
    alter table supabase_migrations.schema_migrations add column extra_control boolean default true;`);
  withheld();
  changeCopy(`alter table supabase_migrations.schema_migrations drop column extra_control;
    alter table supabase_migrations.schema_migrations alter column name type varchar;`);
  withheld();
  changeCopy(`alter table supabase_migrations.schema_migrations alter column name type text;
    update supabase_migrations.schema_migrations set version='private-marker' where version='${original[0]}';`);
  withheld();
  changeCopy(`update supabase_migrations.schema_migrations set version='${original[0]}' where version='private-marker';`);
  assert.equal(readCopy(),before);
  changeCopy('alter table supabase_migrations.schema_migrations drop constraint schema_migrations_pkey');
  withheld();
  changeCopy(`alter table supabase_migrations.schema_migrations add primary key (version);
    create table fixture.inherited () inherits (supabase_migrations.schema_migrations);`);
  withheld();
  changeCopy(`alter table fixture.inherited no inherit supabase_migrations.schema_migrations;
    alter table supabase_migrations.schema_migrations rename to underlying;
    create view supabase_migrations.schema_migrations as select * from supabase_migrations.underlying;
    grant select on supabase_migrations.schema_migrations to fixture_ledger_reader;`);
  withheld();
  console.log('PASS read-only receipt withheld for filtered history, extra field, type, invalid version, missing key, inheritance and view');
  add();
  verify('intermediate');
  const altered = version(repaired[0]);
  sql(`create table fixture.addition as select * from supabase_migrations.schema_migrations where version='${altered}'`);
  for (const edit of ["name='changed'", "statements=array['select 99;']",
    'statements=statements[2:] || statements[1]', 'statements=null']) {
    sql(`update supabase_migrations.schema_migrations set ${edit} where version='${altered}'`);
    assert.throws(()=>verify('intermediate'), /Migration metadata mismatch/);
    sql(`update supabase_migrations.schema_migrations m set name=a.name, statements=a.statements
      from fixture.addition a where m.version=a.version`);
  }
  verify('intermediate');
  console.log('PASS rejected renamed, replaced, reordered and missing statements before removal');
  revert(repaired.map(version));
  verify('before');
  assert.equal(originalMatches(),'t');
  add();
  verify('intermediate');
  revert(Object.keys(EXPECTED_REMOTE_TO_LOCAL));
  sql('create table fixture.reviewed as table supabase_migrations.schema_migrations');
  verify('after');
  // Only inside this new disposable cluster. Never take an external dump
  // or substitute this fixture for a production incident procedure.
  const restoreLedger = rows => sql(`begin;
    lock table supabase_migrations.schema_migrations in access exclusive mode;
    do $$ begin
      if not (${matches('reviewed')}) then raise exception 'Ledger changed since review'; end if;
    end $$;
    delete from supabase_migrations.schema_migrations;
    ${rows}
    do $$ begin
      if not (${matches('original')}) then raise exception 'Incomplete ledger restore'; end if;
    end $$;
    commit;`);
  // A valid COPY missing a row must fail before commit, even though
  // PostgreSQL accepts the archive syntax and the other 28 versions.
  const incomplete = restore.split('\n').filter(line=>!line.startsWith(original[0]+'\t')).join('\n');
  assert.notEqual(incomplete,restore);
  const snapshot = 'select row_to_json(m) from supabase_migrations.schema_migrations m order by version';
  const after = sql(snapshot);
  // Another connection edits history after the last approved snapshot.
  // Version lists and even row counts are unchanged in the first case.
  for (const change of [
    "update supabase_migrations.schema_migrations set statements=array['select 99;'] where version='20260816111759'",
    "insert into supabase_migrations.schema_migrations values ('20991231000000','later',array['select 1;'])",
  ]) {
    sql(change);
    const changed = sql(snapshot);
    assert.notEqual(changed,after);
    assert.throws(()=>verifyLedgerReceipts(before,receipt(),'after'),/Migration metadata mismatch|Invalid or duplicate/);
    assert.throws(()=>restoreLedger(restore),/Ledger changed since review/);
    assert.equal(sql(snapshot),changed,'Unexpected ledger update was lost');
    sql(`delete from supabase_migrations.schema_migrations where version='20991231000000';
         update supabase_migrations.schema_migrations m set statements=r.statements
           from fixture.reviewed r where m.version=r.version and m.version='20260816111759';`);
    assert.equal(sql(snapshot),after);
  }
  console.log('PASS post-review statement change and new migration preserved');
  assert.throws(()=>restoreLedger(incomplete),/Incomplete ledger restore/);
  assert.equal(sql(snapshot),after,'Failed recovery did not roll back');
  console.log('PASS incomplete recovery rejected; repaired ledger unchanged');
  restoreLedger(restore);
  verify('before');
  assert.equal(originalMatches(),'t');
  console.log('PASS both recoveries matched original versions, names and statement arrays');
  // Only the disposable restored copy, after all repair and rollback checks.
  const restored = psql('sf_recovery');
  const fixture = name => run('psql',[...restored,'-1','-f',join(stage,name+'.sql')]);
  fixture('legacy-dispatch');
  fixture('legacy-dispatch-fixture');
  const races = await Promise.allSettled([1,2,3,4].map(n=>promisify(execFile)('psql',[
    ...restored,'-c','set role service_role; select fixture.attempt('+n+')'],
    {cwd,env,encoding:'utf8',timeout:10000})));
  const results = races.map(r=>{
    if(r.status==='rejected') throw r.reason;
    return r.value.stdout.trim();
  });
  assert.deepEqual(results.sort(),['f','f','f','t']);
  console.log('PASS four distinct preflights at 59, one durable reservation');
  fixture('legacy-dispatch-outcomes');
  console.log('PASS unknown, rejection, receipt, replay and last-slot checks');
  fixture('legacy-import');
  fixture('legacy-import-outcomes');
  console.log('PASS atomic catalogue, schedule, queue, active IDs and discovery history');
} finally {
  run('pg_ctl',['-D',cluster,'-m','fast','-w','stop']);
  assert.match(cwd,/^\/tmp\/sf-ledger-[a-zA-Z0-9]{6}$/);
  rmSync(cwd,{recursive:true});
}
