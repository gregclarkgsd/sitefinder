import assert from 'node:assert/strict';
import test from 'node:test';
import { companyResearch, findingDay, researchReview, researchSignals } from './companyResearch.js';

const a = { company: 'Elder Build', domain: 'elder.test', decision: 'rejected' };
const b = { company: 'Elder Build', domain: 'group.test', decision: 'pending' };
const c = { company: 'Elder Build UK', domain: 'elder.test', decision: 'approved' };

test('review missing and conflicting domains without combining evidence across companies',()=>{
  const now=Date.parse('2026-07-01T12:00Z');
  const prior={...a,role:'qs',foundAt:'2026-06-29',signals:researchSignals('already_in_attio','licensed_business_email_found','apollo')};
  for (const domain of [null,'','group.test']) {
    const other={...prior,domain};
    for (const records of [[other],[other,prior]]) {
      const scope=companyResearch(records,a.company,a.domain);
      const review=researchReview(scope,'commercial','lemlist',2,now);
      assert.equal(review.other_domains,true);
      assert.equal(review.check_provider_overlap,true);
      assert.equal(review.lookup_authorised,false);
      if (records.length===1) assert.equal(review.company,null);
      else {
        assert.equal(review.company.excluded,1);
        assert.equal(review.company.in_role,0);
        assert.equal(review.company.apollo,1);
        assert.equal(review.company.latest_age_days,2);
      }
    }
  }
});

test('no invented freshness, price, CRM clearance or provider permission from incomplete observations',()=>{
  const now=Date.parse('2026-07-01T12:00Z');
  for(const value of ['2026-07-01T12:01:00Z','2026-02-29','2999-01-01',null,'yesterday'])
    assert.equal(findingDay(value,now),null);
  assert.equal(findingDay('2026-06-30T23:10:00Z',now),'2026-07-01');
  const scope=companyResearch([{...a,signals:researchSignals(null,null,'private')}],a.company,'');
  for(const [provider,limit] of [['apollo',-1],['other',1],['lusha',''],['lemlist',2.5],['',0]]) {
    const result=researchReview(scope,null,provider,limit,now);
    assert.equal(result.company.undated,1);
    assert.equal(result.company.latest_age_days,null);
    assert.equal(result.company.crm_unresolved,1);
    assert.equal(result.proposed_max_credits,null);
    assert.equal(result.current_crm,'not_checked');
    assert.equal(result.lookup_authorised,false);
    assert.doesNotMatch(JSON.stringify(result),/private|elder/i);
  }
});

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
