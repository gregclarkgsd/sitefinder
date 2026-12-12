// Local CI harness only. No CLI link, production config or credentials.
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), 'sitefinder-replay-'));
const id = 'sfci' + randomBytes(8).toString('hex');
const cli = join(root, 'node_modules/.bin/supabase');
const config = readFileSync(join(root, 'supabase/config.toml'), 'utf8');
if (!config.includes('project_id = "sitefinder"') || config.includes('[api]')) {
  throw Error('Review local Supabase configuration before replay');
}
const run = (cmd, args, input) => execFileSync(cmd, args, {
  cwd, input, stdio: ['pipe', 'inherit', 'inherit'],
  env: {PATH: process.env.PATH, HOME: process.env.HOME, DO_NOT_TRACK: '1'},
});
const local = (...args) => run(cli, args);
const sql = name => readFileSync(join(root, 'scripts/security', name), 'utf8');
const migrations = join(cwd, 'supabase/migrations');
cpSync(join(root, 'supabase/migrations'), migrations, {recursive:true});
writeFileSync(join(cwd, 'supabase/config.toml'), config
  .replace('project_id = "sitefinder"', 'project_id = "' + id + '"\n[api]\nauto_expose_new_tables = false')
  .replace('[db]', '[db]\nport = 57983\nshadow_port = 57984'));
const boundary = join(migrations, '20261212192646_restrict_client_table_privileges.sql');
// Strictly local prerequisite for historical SQL; do not change the checked-in ledger.
writeFileSync(boundary, sql('fresh-grants.sql') + '\n' + readFileSync(boundary, 'utf8'));
cpSync(join(root, 'supabase/tests/database'), join(cwd, 'supabase/tests/database'), {recursive:true});
try {
  local('db', 'start');
  local('db', 'reset', '--local', '--no-seed');
  local('test', 'db', '--local', 'supabase/tests/database');
  run('docker', ['exec', '-i', 'supabase_db_' + id, 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', 'postgres'], sql('fresh-import.sql'));
} finally {
  local('stop', '--project-id', id, '--no-backup');
}
