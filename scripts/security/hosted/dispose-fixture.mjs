// Only the temporary synthetic cluster created by offline.sh. No globs,
// no previous runs, no links, no guesses about a server left running.
import assert from 'node:assert/strict';
import { lstatSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [folder, identity] = process.argv.slice(2);
assert.equal(process.argv.length,4);
assert.match(folder,/^\/tmp\/sitefinder-offline\.[a-zA-Z0-9]{8}$/);
const info = lstatSync(folder,{bigint:true});
assert.ok(info.isDirectory() && info.uid===BigInt(process.getuid()) && !(info.mode & 0o077n));
assert.equal(info.dev+':'+info.ino,identity,'Temporary directory replaced');
const absent = path => lstatSync(join(folder,path),{throwIfNoEntry:false})===undefined;
assert.ok(absent('data/postmaster.pid') && absent('.s.PGSQL.5432') && absent('.s.PGSQL.5432.lock'),
  'Not removing a potentially running cluster');
rmSync(folder,{recursive:true});
assert.ok(absent('.'));
console.log('PASS removed this run’s disposable synthetic cluster, archive and logs');
