import test from 'node:test';
import assert from 'node:assert/strict';
import {companyResearch,companyTitleChecks} from './src/companyResearch.js';
import {targetPosition,configuredTitle,validFocus} from './src/teamFocus.js';
import {openWorkspaceSession} from './mcp/workspace-session.js';

const focus={locations:[],project_types:[],contractor_ids:[],time_zone:'Europe/London',
  crm:'not_configured',mail:'unknown',packages:[
    {trade:'Roofing',roles:['Buyer','Chargé d’affaires']},
    {trade:'Cladding',roles:['Chargé d’Affaires','Project manager']},
  ]};
const now=Date.parse('2026-12-15T12:00:00Z');

test('coverage exposes only configured title positions including shared roles',()=>{
  assert.ok(validFocus(focus));
  const shared=targetPosition(' CHARGÉ D’AFFAIRES ',focus);
  assert.deepEqual(shared,{target_trades:['Roofing','Cladding'],target_role_index:1});
  assert.equal(configuredTitle(shared,focus),'Chargé d’affaires');
  const other=targetPosition('Untrusted source deputy buyer',focus);
  assert.deepEqual(other,{target_trades:[],target_role_index:null});
  assert.equal(configuredTitle(other,focus),null);
  for (const patch of [{target_role_index:0},{target_role_index:undefined},{target_role_index:2},
    {target_role_index:null},{target_trades:['Unknown']},{target_trades:['Roofing']},
    {target_trades:['Cladding','Roofing']}])
    assert.throws(()=>configuredTitle({...shared,...patch},focus),/configured titles/);
});

test('company titles separate exclusions, old evidence, undated findings and domain ambiguity',()=>{
  const rows=[
    ['Buyer','approved','2025-01-01'],[' BUYER ','rejected','2026-12-14'],
    ['Buyer','pending','2026-12-16'],['Buyer','investigate','2026-02-30'],['Buyer','approved',null],
    ['Assistant buyer','approved','2026-10-06'],['Chargé d’Affaires','rejected','2026-01-01'],
    ['Project manager','approved','2026-07-01T23:05:00Z'],
  ].map(([title,decision,foundAt])=>({company:'Works',domain:'one.test',title,decision,foundAt}));
  rows.push({...rows[0],domain:'two.test',foundAt:'2026-12-14'});
  const check=(company,domain)=>companyTitleChecks(companyResearch(rows,company,domain),
    ['Buyer','Chargé d’affaires','Project manager','Senior buyer'],now);
  assert.equal(check('Works',''),null);
  assert.equal(check('','one.test'),null);
  assert.ok(check('Different','one.test').every(row=>row.state==='no_finding'));
  const [buyer,rejected,manager,missing]=check(' Works ','one.test');
  assert.deepEqual(buyer,{title:'Buyer',approved:2,rejected:1,to_review:2,undated:3,
    latest_found_day:'2025-01-01',state:'review_required'});
  assert.equal(rejected.state,'rejected_only');
  assert.equal(rejected.latest_found_day,null);
  assert.equal(manager.state,'reviewed');
  assert.equal(manager.latest_found_day,'2026-07-02');
  assert.equal(missing.state,'no_finding');
  assert.equal(check('Works','two.test')[0].latest_found_day,'2026-12-14');
});

test('workspace session refuses trade drift and incomplete company checks even after caller edits identity',async()=>{
  const workspace_id='20000000-0000-4000-8000-000000000001';
  const args={company_check:{company:'Works',trade:'Roofing'}};
  const valid={state:'matched',trade:'Roofing',before_lookup:{lookup_authorised:false},
    title_checks:focus.packages[0].roles.map(title=>({title}))};
  for(const patch of [{trade:'Cladding'},{title_checks:[{title:'Buyer'},{title:'Changed'}]},
    {title_checks:null},{title_checks:undefined},{state:'ambiguous'},{before_lookup:{lookup_authorised:true}}]){
    let count=0;
    const session=await openWorkspaceSession({callTool:async ({name})=>{
      count++;
      const data=name==='get_workspace_context' ? {workspace_focus:focus} : {company_check:{...valid,...patch}};
      return {content:[{type:'text',text:JSON.stringify({workspace_id,...data})}]};
    }},workspace_id);
    session.identity.workspace_focus.packages[0].roles[1]='Changed';
    await assert.rejects(session.read('list_contractors',args),/Discard the briefing/);
    await assert.rejects(session.read('sitefinder_status'),/Discard the briefing/);
    assert.equal(count,2);
  }
});
