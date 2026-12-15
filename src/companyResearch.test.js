import assert from 'node:assert/strict';
import test from 'node:test';
import { companyResearch } from './companyResearch.js';

const a = { company: 'Elder Build', domain: 'elder.test', decision: 'rejected' };
const b = { company: 'Elder Build', domain: 'group.test', decision: 'pending' };
const c = { company: 'Elder Build UK', domain: 'elder.test', decision: 'approved' };

test('company checks require the full name even when the domain matches', () => {
  for (const [name, state] of [[' ', 'empty'], ['Elder', 'unmatched'], ['Unlisted', 'unmatched']]) {
    assert.deepEqual(companyResearch([a, c], name, a.domain), { state, rows: [], domains: [] });
  }
  assert.deepEqual(companyResearch([a, c], ' ELDER Build ', '').rows, [a]);
  assert.deepEqual(companyResearch([a, c], c.company, 'ELDER.test ').rows, [c]);
});

test('ambiguity across decisions or a missing domain never merges candidates', () => {
  for (const domain of [b.domain, '', null]) {
    const records = [a, { ...b, domain }, c];
    const result = companyResearch(records, a.company, ' ');
    assert.equal(result.state, 'ambiguous');
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.domains, domain ? [a.domain, domain] : [a.domain]);
    assert.deepEqual(companyResearch(records, a.company, a.domain).rows, [a]);
    assert.equal(companyResearch(records, a.company, 'www.elder.test').state, 'unmatched');
  }
});

test('workspace changes and repeated searches retain no candidates or decisions', () => {
  assert.deepEqual(companyResearch([a, { ...b, domain: a.domain }], b.company, '').rows.map(r => r.decision),
    ['rejected', 'pending']);
  assert.deepEqual(companyResearch([b], a.company, a.domain),
    { state: 'unmatched', rows: [], domains: [b.domain] });
  assert.deepEqual(companyResearch([], a.company, ''), { state: 'unmatched', rows: [], domains: [] });
});
