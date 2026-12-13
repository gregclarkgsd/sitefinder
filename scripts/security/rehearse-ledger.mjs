// Disposable fixture only. No project link, SQL migration replay, external
// backup, hosted database, caller-provided connection or real statements.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_REMOTE_TO_LOCAL, REQUIRED_LOCAL_ONLY_MIGRATION,
  ALREADY_PAIRED_MIGRATIONS, verifyBaselineBytes, verifyMigrationSnapshot,
} from '../verify-supabase-migration-drift.mjs';

assert.equal(process.argv.length, 2, 'This fixture takes no arguments');
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'node_modules/.bin/supabase');
const cwd = mkdtempSync('/tmp/sf-ledger-');
const migrations = join(cwd, 'supabase/migrations');
const env = {PATH:process.env.PATH, DO_NOT_TRACK:'1', LC_ALL:'C'};
const run = (cmd, args, input) => execFileSync(cmd, args, {
  cwd, env, encoding:'utf8', input, timeout:30000,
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
run('pg_ctl',['-D',cluster,'-l',join(cwd,'postgres.log'),'-o',"-k "+cwd+" -c listen_addresses=''","-w","start"]);
try {
  const sql = input => run('psql',['-XqAt','-v','ON_ERROR_STOP=1','-h',cwd,'-U',role,'-d','postgres'],input).trim();
  assert.equal(sql("select current_setting('data_directory') where inet_server_addr() is null and current_setting('listen_addresses')=''"),cluster);
  // CLI 2.110 requires a non-empty authority. pgx uses the Unix socket
  // from the query; even a fallback must not select a real database role.
  const address='postgresql://'+role+'@127.0.0.1:1/postgres?host='+encodeURIComponent(cwd)+'&port=5432&sslmode=disable';
  const migration = (...args) => run(cli,['migration',...args,'--db-url',address]);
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
    assert.equal(sql(`select not exists(
      select * from fixture.original where version in ('${retained.join("','")}')
      except all table supabase_migrations.schema_migrations)`),'t',
      'An original migration name or statement array changed during ' + state);
    assert.equal(sql("select count(*) from pg_class where relnamespace='public'::regnamespace"),'0');
    console.log('PASS',state,report.remoteCount,'synthetic ledger rows');
  };
  sql(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
    insert into supabase_migrations.schema_migrations
    select v, 'fixture_'||v, array['select 1;', 'select ''fixture, '||v||''';']
    from unnest(array['${original.join("','")}']) v;
    create schema fixture;
    create table fixture.original as table supabase_migrations.schema_migrations;`);
  const originalMatches = () => sql(`select not exists(
    (table fixture.original except all table supabase_migrations.schema_migrations)
    union all (table supabase_migrations.schema_migrations except all table fixture.original))`);
  const add = () => migration('repair','--status','applied',...repaired.map(version));
  const revert = versions => migration('repair','--status','reverted',...versions);
  verify('before');
  add();
  verify('intermediate');
  revert(repaired.map(version));
  verify('before');
  assert.equal(originalMatches(),'t');
  add();
  verify('intermediate');
  revert(Object.keys(EXPECTED_REMOTE_TO_LOCAL));
  verify('after');
  // Only inside this new disposable cluster. Never take an external dump
  // or substitute this fixture for a production incident procedure.
  sql(`begin;
    lock table supabase_migrations.schema_migrations in access exclusive mode;
    delete from supabase_migrations.schema_migrations;
    insert into supabase_migrations.schema_migrations select * from fixture.original;
    commit;`);
  verify('before');
  assert.equal(originalMatches(),'t');
  console.log('PASS both recoveries matched original versions, names and statement arrays');
} finally {
  run('pg_ctl',['-D',cluster,'-m','fast','-w','stop']);
  assert.match(cwd,/^\/tmp\/sf-ledger-[a-zA-Z0-9]{6}$/);
  rmSync(cwd,{recursive:true});
}
