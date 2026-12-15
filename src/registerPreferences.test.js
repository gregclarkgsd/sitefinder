import test from 'node:test';
import assert from 'node:assert/strict';
import {validPrivateViews,validViewList,validViewChange} from './registerPreferences.js';

const filters={
  view:'All projects',range:false,query:'North quay',contactFilter:'all',buyerFilter:'all',
  quoteFilter:null,comparison:'',sinceReview:false,since:'2026-01-01',untilSeen:'2026-12-31',
  firm:'',location:'York',projectType:'',assignee:'',finish:'',awardFilter:'Tender',tradeStart:'2027-Q1',
  subset:{label:'Contractor',role:'Main contractor',companyKey:'["Main contractor","id","42"]'},
  sorting:[{id:'packageStart',desc:false},{id:'Name',desc:true}],
};
const priority={name:'My priorities',filters};
const revision='f9c11359-efef-4a7c-a026-9a0522cf3b62';

test('a rolling period and explicit dates cannot override one another in a saved register view',()=>{
  const accepts=patch=>validViewChange({revision,entries:[priority,
    {name:'Catch up',filters:{...filters,since:'',untilSeen:'',...patch}}]});
  for(const rolling of ['yesterday','last_week','7','30','90']){
    assert.ok(accepts({rolling}));
    assert.ok(accepts({rolling,view:'Updated projects',range:true,sorting:undefined}));
    assert.equal(accepts({rolling,since:'2026-12-14'}),false);
    assert.equal(accepts({rolling,untilSeen:'2026-12-14'}),false);
  }
  for(const rolling of ['review','custom','',30,'00',null,false,{},['yesterday'],undefined])
    assert.equal(accepts({rolling}),false);
});

test('private filters survive a round trip and only the current list revision can represent removal',()=>{
  assert.ok(validPrivateViews(JSON.parse(JSON.stringify([priority]))));
  assert.ok(validPrivateViews([{...priority,filters:{...filters,sorting:undefined,subset:null}}]));
  assert.ok(validViewList({revision:null,entries:[]}));
  assert.ok(!validViewChange({revision:null,entries:[]}));
  assert.ok(!validViewList({revision:null,entries:[priority]}));
  assert.ok(validViewChange({revision:null,entries:[priority]}));
  assert.ok(validViewChange({revision,entries:[]}));
  assert.ok(validViewList({revision,entries:[]}));
  for (const extra of [{user_id:'other'},{role:'member'},{tenant_id:'other'},{revision:'old'}]) {
    assert.ok(!validViewChange({revision,entries:[priority],...extra}));
    assert.ok(!validViewList({revision,entries:[priority],...extra}));
  }
});

test('private filters reject other data, invalid dates, mixed company roles and unsupported sorting',()=>{
  for (const change of [{projects:[]},{Contact:{}},{note:'test'},{since:'2026-02-29'},{since:'2027-01-01'},
    {query:'x'.repeat(351)},{query:'bad\nquery'},{tradeStart:'2026-Q5'},{assignee:'someone'},
    {contactFilter:'not_checked'},{subset:{...filters.subset,role:'Client'}},{subset:{companyKey:'unverified'}},
    {sorting:[{id:'note',desc:false}]},{sorting:[filters.sorting[0],filters.sorting[0]]},
    {sorting:[{id:'seen',desc:1}]},{sorting:[null]},{sorting:null}])
    assert.equal(validPrivateViews([{...priority,filters:{...filters,...change}}]),false);
  for (const name of ['',' space','two  spaces','x'.repeat(49),'MY PRIORITIES'])
    assert.equal(validPrivateViews([priority,{...priority,name}]),false);
  assert.equal(validPrivateViews(Array.from({length:21},(_,n)=>({...priority,name:String(n)}))),false);
});
