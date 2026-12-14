import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSafeCcsFeedSnapshot,
  alignCcsMarkers,
  ccsIdentityIndex,
  canonicalCcsSiteId,
  validSiteDetail,
  isExplicitlyEnabled,
} from './sync-safety.js';

test('requires an explicit true value before automatic Attio sync', () => {
  assert.equal(isExplicitlyEnabled('true'), true);
  assert.equal(isExplicitlyEnabled(' TRUE '), true);
  assert.equal(isExplicitlyEnabled('1'), false);
  assert.equal(isExplicitlyEnabled(undefined), false);
});

test('normalises SiteFinder IDs to the canonical numeric CCS value', () => {
  assert.equal(canonicalCcsSiteId('site520001'), '520001');
  assert.equal(canonicalCcsSiteId('520001'), '520001');
  assert.throws(() => canonicalCcsSiteId('project-520001'), /Invalid CCS/u);
});

test('feed and detail identities stay inside the workspace site key contract', () => {
  const max = '7'.repeat(64);
  const stored = ccsIdentityIndex(['42', 'site' + max]);
  assert.deepEqual(alignCcsMarkers([{Id:'site42'},{Id:max}], stored).map(p=>p.Id), ['42', 'site'+max]);
  assert.equal(validSiteDetail({Id:max,SiteClosed:false}, 'site'+max), true);
  assert.equal(validSiteDetail({Id:42,SiteID:'site42',SiteClosed:false}, '42'), true);
  for (const id of ['0','site0','0042','site0042',max+'1','site'+max+'1',' 42','42 ']) {
    assert.throws(()=>ccsIdentityIndex([id]), /Invalid/);
    assert.throws(()=>alignCcsMarkers([{Id:id}],stored), /Invalid/);
    assert.equal(validSiteDetail({Id:id,SiteClosed:false},id),false);
  }
  for (const id of [[42],Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>canonicalCcsSiteId(id),/Invalid/);
});

test('rejects empty or implausibly truncated CCS feeds before deactivation', () => {
  assert.throws(
    () => assertSafeCcsFeedSnapshot([], 0, 1000),
    /no target projects/u,
  );
  assert.throws(
    () => assertSafeCcsFeedSnapshot([{}], 400, 1000),
    /minimum safe count is 500/u,
  );
  assert.doesNotThrow(
    () => assertSafeCcsFeedSnapshot([{}], 800, 1000),
  );
});
