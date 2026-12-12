import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import {legacyBoundary} from './legacy-boundary.js';

test('legacy integrations require explicit deployment and reject workspace requests',()=>{
  for (const method of ['POST','GET','OPTIONS']) {
    const req = new Request('https://local.invalid/',{method});
    for (const mode of [undefined,'','workspace','LEGACY','typo']) {
      assert.equal(legacyBoundary(req,mode).status,503);
    }
    assert.equal(legacyBoundary(req,'legacy'),null);
    req.headers.set('x-sitefinder-workspace','');
    assert.equal(legacyBoundary(req,'legacy').status,503);
  }
});

test('every current privileged entry point applies the boundary before processing',()=>{
  const root = new URL('../', import.meta.url);
  const functions = readdirSync(root,{withFileTypes:true}).filter(dir=>dir.isDirectory() && dir.name!=='_shared');
  assert.equal(functions.length,8,'review the integration surface');
  for (const dir of functions) {
    const source = readFileSync(new URL(dir.name+'/index.ts',root),'utf8');
    assert.match(source,/Deno\.serve\(async [^\n]+=> \{\s+const blocked = legacyBoundary\(req(?:uest)?, Deno\.env\.get\('SITEFINDER_ACCESS_MODE'\)\);\s+if \(blocked\) return blocked;/,dir.name);
  }
});
