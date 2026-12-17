import test from 'node:test';
import assert from 'node:assert/strict';
import {companyResearch,companyTitleChecks,teamResearch} from './src/companyResearch.js';
import {targetPosition,configuredTitle,validFocus} from './src/teamFocus.js';
import {openWorkspaceSession} from './mcp/workspace-session.js';

const focus={locations:[],project_types:[],contractor_ids:[],time_zone:'Europe/London',
  crm:'not_configured',mail:'unknown',packages:[
    {trade:'Roofing',roles:['Buyer','Chargé d’affaires']},
    {trade:'Cladding',roles:['Chargé d’Affaires','Project manager']},
  ]};
const now=Date.parse('2026-12-15T12:00:00Z');

test('team research compares every configured company in order independently for each trade',()=>{
  const names=['Multiple','Empty','Works'];
  const rows=[
    ['Multiple','first.test','Buyer','pending','2026-01-01'],
    ['Multiple','second.test','Buyer','rejected','2026-09-15'],
    ['Works','one.test','Buyer','approved',null],
    ['Works','one.test','Chargé d’affaires','approved','2026-01-04'],
    ['Works','one.test','Project manager','investigate','2026-01-04'],
    ['Elsewhere','one.test','Buyer','pending','2026-02-04'],
  ].map(([company,domain,title,decision,foundAt])=>({company,domain,title,decision,foundAt}));
  for(const pack of focus.packages) {
    const report=teamResearch(rows,names,pack,now);
    assert.deepEqual(report.titles,pack.roles);
    assert.deepEqual(report.companies,[
      {company:'Multiple',state:'ambiguous',title_states:null},
      {company:'Empty',state:'unmatched',title_states:['no_finding','no_finding']},
      {company:'Works',state:'matched',title_states:pack.trade==='Roofing'
        ? ['check_date','reviewed']:['reviewed','review_required']},
    ]);
    assert.doesNotMatch(JSON.stringify(report),/Elsewhere|\.test|2026-/);
  }
});

test('trade review counts each retained finding on the chosen UK day, including missing dates',()=>{
  const rows=[
    ['approved','2026-07-01T22:59:59Z'],['pending','2026-07-01T23:00:00Z'],
    ['approved','2026-12-15'],['approved',null],['investigate','2026-12-16'],
    ['rejected','2026-07-02'],['rejected',null],
  ].map(([decision,foundAt])=>({company:'Works',domain:'one.test',title:'Buyer',decision,foundAt}));
  rows.push(...['one','two'].map(domain=>({...rows[0],company:'Multiple',domain})));
  const compare=since=>teamResearch(rows,['Works','Unknown','Multiple'],focus.packages[0],now,since);
  const report=compare('2026-07-02');
  assert.equal(report.research_since,'2026-07-02');
  assert.deepEqual(report.companies.map(r=>r.date_checks),[
    [{before:1,since:2,undated:2},null],[null,null],null,
  ]);
  assert.deepEqual(report.companies[0].title_states,['review_required','no_finding']);
  for (const since of ['','2026-02-29','2026-12-16',null]) assert.throws(()=>compare(since));
});

test('a private session rejects an ignored date, changed cutoff or inconsistent finding counts',async()=>{
  const workspace_id='20000000-0000-4000-8000-000000000001';
  const args={research_trade:'Roofing',research_since:'2025-01-01'};
  const row={company:'Works',state:'matched',title_states:['check_date','no_finding']};
  const counts={before:0,since:1,undated:1};
  const read=async(research_since,date_checks)=>{
    const session=await openWorkspaceSession({callTool:async({name})=>{
      const data=name==='get_workspace_context'?{workspace_focus:{...focus,research_companies:['Works']}}:
        {team_research:{trade:'Roofing',titles:focus.packages[0].roles,research_since,
          companies:[{...row,date_checks}],
          current_crm:'not_checked',lookup_authorised:false,contact_authorised:false}};
      return {content:[{type:'text',text:JSON.stringify({workspace_id,...data})}]};
    }},workspace_id);
    return session.read('list_contractors',args);
  };
  const valid=[counts,null];
  const result=await read(args.research_since,valid);
  assert.deepEqual(result.team_research.companies[0].date_checks,valid);
  await assert.rejects(read(),/Discard the briefing/);
  await assert.rejects(read('2024-12-31',valid),/Discard the briefing/);
  for(const dates of [undefined,null,[],[counts],[counts,counts],[null,null]])
    await assert.rejects(read(args.research_since,dates),/Discard the briefing/);
  for(const patch of [{undated:0},{before:-1},{since:1.5},{person:'Private'}])
    await assert.rejects(read(args.research_since,[{...counts,...patch},null]),/Discard the briefing/);
});

test('team overview refuses changed targets, missing rows and decisions outside its scope',async()=>{
  const workspace_id='20000000-0000-4000-8000-000000000001';
  const row={company:'Works',state:'matched',title_states:['no_finding','review_required']};
  const valid={trade:'Roofing',titles:focus.packages[0].roles,companies:[row],
    current_crm:'not_checked',lookup_authorised:false,contact_authorised:false};
  for(const patch of [{companies:[]},{companies:[{...row,company:'Other'}]},
    {companies:[{...row,state:'ambiguous'}]},{companies:[{...row,state:'unmatched'}]},
    {companies:[{...row,person:'Private'}]},{companies:[{...row,title_states:['reviewed']}]},
    {companies:[{...row,title_states:['call','no_finding']}]},{titles:['Buyer','Other']},
    {contact_authorised:true},{current_crm:'checked'},{lookup_authorised:true},null]){
    const session=await openWorkspaceSession({callTool:async({name})=>{
      const data=name==='get_workspace_context'?{workspace_focus:{...focus,research_companies:['Works']}}:
        patch?{team_research:{...valid,...patch}}:{contractors:[]};
      return {content:[{type:'text',text:JSON.stringify({workspace_id,...data})}]};
    }},workspace_id);
    session.identity.workspace_focus.research_companies[0]='Other';
    await assert.rejects(session.read('list_contractors',{research_trade:'Roofing'}),/Discard the briefing/);
  }
});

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
