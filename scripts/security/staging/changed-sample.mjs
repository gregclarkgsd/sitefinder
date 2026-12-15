// The only rows that may pass between the disposable database and browser
// rehearsals. No user identities, historical content, provider or login data.
import assert from 'node:assert/strict';

export function changedSample(rows) {
  assert.equal(rows.length,2);
  return [1,2].map(n=>{
    const tenant_id='20000000-0000-4000-8000-00000000000'+n;
    const row=rows.find(r=>r.tenant_id===tenant_id);
    const {first_seen_at,last_changed_at}=row;
    for(const t of [first_seen_at,last_changed_at])
      assert.match(t,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?\+00:00$/);
    assert.ok(Date.parse(last_changed_at)-Date.parse(first_seen_at)>=45*86400000);
    assert.deepEqual(row,{
      tenant_id,project_id:'site7000',discovered_after_baseline:false,first_seen_at,last_changed_at,
      source_data:n===1?{Name:'Baseline',LaId:'sample',MainContractor:'Alder Build',
        ProjectType:'Education',PublicationDate:'2024-02-29'}:
        {Name:'Birch House',LaId:'sample',ProjectType:'Health & care',PublicationDate:'2024-03-05'},
      last_change_evidence:{at:last_changed_at,kinds:[n===1?'contractor':'name','project_type','publication']},
    });
    return row;
  });
}
