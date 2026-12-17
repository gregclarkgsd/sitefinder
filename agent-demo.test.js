import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {demoRegister, demoResearch} from './src/demoRegister.js';
import {companyBuyerChecks,companyGroups,portfolioActivity,registerCoverage} from './src/projectInbox.js';
import {checkWorkspaceAgent} from './mcp/agent-readiness.js';
import {openWorkspaceSession} from './mcp/workspace-session.js';
import {prepareDay} from './mcp/prepare-day.js';
import {manualSearch} from './src/morning.js';

const entry=fileURLToPath(new URL('./mcp/demo.js',import.meta.url));
const env={SITEFINDER_URL:'https://fictional.invalid',SITEFINDER_MCP_TOKEN:'never-use-this',
  SITEFINDER_WORKSPACE_ID:'20000000-0000-4000-8000-000000000001'};
const local=(...args)=>spawnSync(process.execPath,[entry,...args],{env,encoding:'utf8',timeout:10000});
const teams={
  alder:'de000000-0000-4000-8000-000000000001',
  birch:'de000000-0000-4000-8000-000000000002',
};

for (const [team,workspace_id] of Object.entries(teams)) {
  for (const role of ['admin','viewer']) {
    test('isolated stdio workspace and register agree for '+team+' '+role,async t=>{
      const client=new Client({name:'offline-comparison',version:'1.0'});
      const transport=new StdioClientTransport({
        command:process.execPath,args:[entry,'--stdio',team,role],env,stderr:'pipe',
      });
      t.after(async()=>client.close());
      await client.connect(transport);
      const target={workspace_id,role,offline_demo:true};
      const alder=team==='alder';
      const other=alder?teams.birch:teams.alder;
      const foreign=alder?/Birch|Northern Structures|Dales Build|Leeds|Moorfield Works/:/Alder|Greenbank Build|Phoenix Projects|Southwark|Northwick Build/;
      const rejected=error=>/Cannot confirm/.test(error.message) && !/never-use|offline-comparison|de0000/.test(error.message);
      assert.match(client.getInstructions(),/fictional/);
      assert.deepEqual(await checkWorkspaceAgent(client,target),{state:'checked',offline_demo:true,role,
        tools:8,versioned:false,contact_authorised:false});
      for (const patch of [{workspace_id:other},{role:'member'},{offline_demo:false},{staging_revision:'a'.repeat(40)}])
        await assert.rejects(checkWorkspaceAgent(client,{...target,...patch}),rejected);
      const feed=demoRegister(team,role);
      const session=await openWorkspaceSession(client,workspace_id);
      const {identity}=session;
      assert.deepEqual(identity.workspace_focus,feed.shortlistProfile.focus);
      assert.deepEqual(identity.workspace_morning,feed.shortlistProfile.morning);
      const checked=data=>{
        assert.equal(data.workspace_id,workspace_id);
        assert.equal(data.offline_demo,true);
        assert.equal(data.contact_authorised,false);
        assert.doesNotMatch(JSON.stringify(data),foreign);
        assert.doesNotMatch(JSON.stringify(data),/never-use|fictional\.invalid|onrender|https?:|@|Ray Patel|Sara Fry/);
        return data;
      };
      checked(identity);
      assert.equal(checked(await session.read('sitefinder_status')).active_projects,feed.projects.length);
      const search=checked(await session.read('search_projects',{limit:25}));
      assert.deepEqual(search.projects.map(r=>r.project_name).sort(),feed.projects.map(p=>p.Name).sort());
      const unknown=checked(await session.read('search_projects',{contact:'unknown'})).projects;
      assert.deepEqual(unknown.map(p=>p.project_name).sort(),alder?
        ['Market Yard','Station Quarter','Willow Lane School']:['Eastgate College']);
      assert.ok(unknown.every(p=>p.contact_logged===null && p.needs_review && !p.next_action));
      const clean=checked(await session.read('search_projects',{contact:'no_contact_logged'})).projects;
      assert.deepEqual(clean.map(p=>p.project_name).sort(),alder?['Alder Mill','Rosewood House']:['Birch Hall']);
      assert.ok(clean.every(p=>p.contact_logged===false && p.outreach_pending===false && !p.needs_review));
      const known=checked(await session.read('search_projects',{contact:'contacted'})).projects;
      assert.ok(known.some(p=>p.site_id==='46' && p.needs_review && p.contact_logged===true));
      const detail=checked(await session.read('get_project',{site_id:'site42'}));
      assert.equal(detail.project_name,feed.projects[0].Name);
      assert.equal(detail.site_manager,feed.projects[0].SiteContact.name);
      assert.equal(detail.package_evidence.trade,alder?'Decorating':'Roofing');
      const tasks=checked(await session.read('get_task_project_context',{site_ids:['44','999','44']}));
      const manual=detail.conversation_lookup.manual_search;
      assert.equal(manual.contact_authorised,false);
      assert.deepEqual(manual.crm,{practice:alder?'external':'not_configured',record_access:'not_checked'});
      // Offline Birch uses external email without a CRM. The signed-in fixture uses neither.
      assert.deepEqual(manual.mail,{practice:'external',record_access:'not_checked'});
      assert.deepEqual(tasks.conversation_lookup_by_site['44'].manual_search,manual);
      assert.equal(tasks.conversation_lookup_by_site['999'],undefined);
      assert.deepEqual((await session.taskCards(['44'])).cards[0].manual_search,manual);
      assert.match(manual.search,alder?/your CRM and your authorised mailbox/:/your team records/);
      assert.match(manual.mail_step,/access not checked/);
      if (!alder) assert.doesNotMatch(JSON.stringify(manual),/your CRM|linked project/);
      const rules=alder ? {phone:'owner_review',personal_email:'manager_review',campaign:'disabled'}
        : {phone:'manager_review',personal_email:'disabled',campaign:'unknown'};
      assert.deepEqual(tasks.channel_review,{...rules,contact_authorised:false});
      assert.deepEqual(detail.channel_review,tasks.channel_review);
      assert.deepEqual(search.channel_review,tasks.channel_review);
      assert.deepEqual((await session.taskCards(['44'])).cards[0].channel_review,tasks.channel_review);
      assert.deepEqual(tasks.results.map(p=>p.matched),[true,false,true]);
      assert.equal(tasks.results[0].tracking_assignee,alder && role==='admin'?'mine':'other');
      const firms=checked(await session.read('list_contractors'));
      const company=feed.projects[0].MainContractor;
      assert.ok(firms.contractors.some(c=>c.contractor===company));
      for(const [portfolio_role,label] of [['client','Client'],['main_contractor','Main contractor']]){
        const directory=checked(await session.read('list_contractors',{portfolio_role}));
        const groups=companyGroups(feed.projects,[label]);
        assert.ok(groups.length);
        assert.equal(directory.total_matches,groups.length);
        const available=!registerCoverage(feed.projects).missingHistory && feed.projects.every(p=>p.Package!==undefined);
        for (const group of groups) {
          const row=directory.companies.find(c=>c.company===group.name && c.source_id===(group.sourceId ?? null));
          assert.equal(row.active_projects,group.projects.length);
          assert.equal(row.check_identity,group.checkIdentity);
          assert.deepEqual(row.listed_names,group.listedNames);
          assert.deepEqual(row.shared_names,group.sharedNames);
          if (row.source_id==='701') {
            assert.equal(row.check_identity,true);
            assert.ok(row.listed_names.includes('Water Lane Developments'));
          }
          if (row.company==='Redbridge Homes') assert.deepEqual(row.shared_names,['Redbridge Homes']);
          for(const [field,value] of Object.entries(portfolioActivity(group.projects))) assert.equal(row[field],value);
          assert.equal(row.buyer_checks,available ? companyBuyerChecks(group.projects) : null);
          const sites=checked(await session.read('search_projects',row.search_projects));
          assert.deepEqual(sites.projects.map(p=>p.project_name).sort(),group.projects.map(p=>p.Name).sort());
          if (available) assert.equal(checked(await session.read('search_projects',row.check_buyers)).total_matches,row.buyer_checks);
          else assert.equal(row.check_buyers,null);
        }
      }
      const coverage=checked(await session.read('list_contractors',{company_check:{company}})).company_check;
      assert.equal(coverage.before_lookup.company.findings,demoResearch(team).filter(c=>c.company===company).length);
      const names=identity.workspace_focus.research_companies;
      assert.deepEqual(names,['Kitebridge Construction',alder?'Northwick Build':'Moorfield Works']);
      const research_trade=alder?'Decorating':'Roofing';
      const overview=checked(await session.read('list_contractors',{research_trade})).team_research;
      assert.deepEqual(overview.companies,[
        {company:names[0],state:'matched',title_states:[alder?'no_finding':'rejected_only','review_required']},
        {company:names[1],state:'unmatched',title_states:['no_finding','no_finding']},
      ]);
      assert.deepEqual(overview.titles,identity.workspace_focus.packages[0].roles);
      assert.equal(overview.lookup_authorised,false);
      const dated=checked(await session.read('list_contractors',{research_trade,research_since:'2020-01-01'})).team_research;
      assert.equal(dated.research_since,'2020-01-01');
      assert.deepEqual(dated.companies.map(r=>r.date_checks),[[null,{before:0,since:1,undated:0}],[null,null]]);
      assert.doesNotMatch(JSON.stringify(overview),/Casey|Alex Vale|Sam Vale|\.test|https?:/);
      const titleReview=checked(await session.read('list_contractors',{company_check:{
        company:names[0],trade:alder?'Decorating':'Roofing'}})).company_check;
      const absent=checked(await session.read('list_contractors',{company_check:{company:names[1]}})).company_check;
      assert.equal(absent.state,'unmatched');
      assert.equal(absent.before_lookup.lookup_authorised,false);
      assert.deepEqual(titleReview.title_checks.map(r=>[r.title,r.state]),alder ?
        [['Senior quantity surveyor','no_finding'],['Commercial manager','review_required']] :
        [['Buyer','rejected_only'],['Site manager','review_required']]);
      assert.doesNotMatch(JSON.stringify(titleReview),/Kitebridge|Casey|Sam Vale|Alex Vale|https?:/i);
      assert.equal(titleReview.before_lookup.lookup_authorised,false);
      assert.ok(checked(await session.read('list_locations')).returned>0);
      const brief=checked(await session.read('get_bd_brief'));
      const changed=brief.catch_up.change_checks;
      if(role==='admin'){
        assert.equal(changed.identified,alder?2:1);
        assert.deepEqual(changed.examples.map(p=>p.site_id),alder?['44','46','45']:['44']);
        const updated=changed.examples[0];
        assert.equal(updated.review_reason,'Review due');
        assert.deepEqual(updated.latest_source_change.kinds,alder?['contractor','programme']:['contact']);
        assert.equal(updated.latest_source_change.contact_authorised,false);
        const newer=checked(await session.read('get_project',{site_id:'44'}));
        assert.deepEqual(newer.latest_source_change,updated.latest_source_change);
        if(alder) for (const alter of [
          c=>c.contact_authorised=true,
          c=>c.identified=0,
          c=>c.examples[0].latest_source_change.at=c.examples[0].first_seen_at,
          c=>c.examples[0].latest_source_change.check='Call the buyer',
          c=>c.examples[0].first_seen_at=c.examples[0].last_changed_at,
          c=>c.examples[1].site_id=c.examples[0].site_id,
          c=>c.examples.reverse(),
        ]) {
          const bad=structuredClone(brief);
          alter(bad.catch_up.change_checks);
          const invalid=await openWorkspaceSession({callTool:async request=>({
            content:[{type:'text',text:JSON.stringify(request.name==='get_workspace_context'?identity:bad)}],
          })},workspace_id);
          await assert.rejects(invalid.read('get_bd_brief'),/Discard/);
        }
        if(alder) assert.equal(changed.examples[1].latest_source_change,null);
      }else if(alder)assert.deepEqual(changed.examples[0].latest_source_change.kinds,['returned']);
      else assert.equal(changed,null);
      const practice=alder?'external':'not_configured';
      assert.deepEqual(brief.source_coverage,{
        crm:{practice,record_access:'not_checked'},
        mail:{practice:'external',record_access:'not_checked'},
        tasks:{practice,record_access:'not_checked'},contact_authorised:false,
      });
      assert.deepEqual(brief.workspace_focus.channels,rules);
      assert.deepEqual(brief.workspace_focus.research_companies,names);
      const quotes=brief.daily_review.examples.filter(row=>row.quote_review_day);
      assert.deepEqual(quotes.map(r=>r.quote_award),alder?['different','pricing']:['same']);
      const flagged=checked(await session.read('search_projects',{main_contract_stage:'check'}));
      assert.deepEqual(flagged.projects.map(p=>p.site_id).sort(),alder?['46','52']:[]);
      const shared=checked(await session.read('get_project',{site_id:'46'}));
      if (alder) {
        const bidder=quotes[1].tender_bidder_check;
        assert.equal(bidder.reason,'different_names');
        assert.equal(bidder.contact_authorised,false);
        assert.equal(quotes[1].needs_review,true);
        assert.equal(quotes[1].award_research,undefined);
        assert.deepEqual(shared.tender_bidder_check,bidder);
        assert.deepEqual(flagged.projects.find(p=>p.site_id==='46').tender_bidder_check,bidder);
        assert.equal(shared.package_evidence.awarded_to,null);
        assert.doesNotMatch(JSON.stringify(bidder),/Fernwick|Phoenix/);
        const winner=quotes[0].award_research;
        assert.equal(quotes[0].awarded_to,'Westmere Build');
        assert.equal(winner.pricing_company,'different_name');
        assert.equal(winner.listed_contractor,'different_name');
        assert.deepEqual(winner.company_check,{company:'Westmere Build'});
        const args={award_site_id:quotes[0].site_id,company_check:winner.company_check};
        const answer=checked(await session.read('list_contractors',args));
        assert.equal(answer.company_check.records,1);
        assert.equal(answer.lookup_authorised,false);
        assert.doesNotMatch(JSON.stringify(answer),/Morgan Vale|Phoenix Projects|westmere\.test/);
        const project=checked(await session.read('get_project',{site_id:args.award_site_id}));
        assert.deepEqual(project.award_research,winner);
        assert.equal(project.package_evidence.priced_for,'Phoenix Projects');
      } else {
        assert.equal(shared.tender_bidder_check,undefined);
        assert.doesNotMatch(JSON.stringify([shared,brief]),/Fernwick/);
        assert.equal(quotes[0].trade_start_quarter,'2027-Q1');
        assert.equal(quotes[0].award_research,undefined);
      }
      assert.deepEqual(brief.workspace_shortlists,feed.shortlistProfile.views);
      assert.equal(brief.new_since,role==='admin'?'review':'7');
      assert.equal(brief.morning_counts.due_quotes,alder?2:1);
      const state=alder?'unavailable':'not_configured';
      const prepared=await prepareDay(client,{workspace_id,role},{state});
      assert.deepEqual(prepared.source_coverage,{...brief.source_coverage,tasks:{practice,record_access:state}});
      assert.deepEqual(prepared.sections.map(s=>s.name),identity.workspace_morning.order);
      assert.equal(prepared.sections.find(s=>s.name==='tasks').cards,null);
      assert.equal(prepared.contact_authorised,false);
      if (team==='birch' && role==='viewer') {
        const catalog=await client.listTools();
        const observed=[];
        const sample={
          getServerVersion:()=>client.getServerVersion(),
          callTool:request=>{observed.push(request.name);return client.callTool(request)},
          listTools:async()=>catalog,
        };
        for(const change of [
          c=>c.tools.pop(), c=>c.tools.push(c.tools[1]), c=>{c.nextCursor='next'},
          c=>{c.tools[1].annotations.readOnlyHint=false}, c=>{c.tools[2].annotations.destructiveHint=true},
          c=>{c.tools.find(t=>t.name==='get_bd_brief').inputSchema.required=[]},
          c=>{delete c.tools.find(t=>t.name==='get_project').inputSchema.properties.task_context_digest},
          c=>{c.tools.push({name:'write'})},
        ]) {
          const altered=structuredClone(catalog);
          change(altered);
          await assert.rejects(checkWorkspaceAgent({...sample,listTools:async()=>altered},target),rejected);
        }
        assert.deepEqual(observed,[]);
        let n=0;
        await assert.rejects(checkWorkspaceAgent({...sample,listTools:async()=>++n===1?catalog:{tools:[]}},target),rejected);
        assert.deepEqual(observed,['get_workspace_context']);
        const switching={...sample,callTool:async request=>{
          const reply=await sample.callTool(request);
          if (observed.length===3) reply.content[0].text=JSON.stringify({...identity,role:'admin'});
          return reply;
        }};
        await assert.rejects(checkWorkspaceAgent(switching,target),rejected);
        assert.ok(observed.every(name=>name==='get_workspace_context'));
      }
      const wrong=await client.callTool({name:'get_project',arguments:{site_id:'42',expected_workspace_id:other}});
      assert.equal(wrong.isError,true);
      assert.doesNotMatch(JSON.stringify(wrong),/Alder Mill|Birch Hall/);
      if(!alder) assert.equal((await client.callTool({name:'get_project',arguments:{site_id:'53'}})).isError,true);
    });
  }
}

test('the offline reader requires explicit selections and never echoes invalid arguments',()=>{
  for (const args of [[],['--brief','alder'],['--check','both','admin'],['--stdio','alder','unknown'],
    ['--brief','birch','viewer','never-use-this'],['--tasks','birch','viewer','never-use-this'],
    ['--live','birch','viewer']]) {
    const result=local(...args);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.doesNotMatch(result.stderr,/never-use/);
  }
});

test('demo inputs are separate on repeated reads, including the UK clock change',()=>{
  const at=Date.parse('2026-03-29T23:15:00Z');
  const feed=demoRegister('alder','admin',at);
  assert.equal(feed.lastImport.capturedAt,'2026-03-29T02:00:00Z');
  feed.projects[0].Contact.label='changed';
  assert.notEqual(feed.projects[6].Contact.label,'changed');
  assert.notEqual(demoRegister('alder','admin',at).projects[0].Contact.label,'changed');
  assert.throws(()=>demoRegister('other','admin'));
  assert.throws(()=>demoRegister('birch','unknown'));
  assert.throws(()=>demoResearch('other'));
});

test('offline task list shows repeated projects, restrictions and only the selected contractor',()=>{
  for (const team of ['alder','birch']) {
    const {status,stdout}=local('--tasks',team,'viewer');
    assert.equal(status,0);
    assert.match(stdout,/Fictional task list/);
    assert.match(stdout,/No contact authorised/);
    assert.equal(stdout.match(/Repeated site/g).length,2);
    assert.match(stdout,/3\. .*Repeated site.*Row 1.*callback.*2026-12-17.*same buyer/);
    assert.match(stdout,/2\. No deadline · Confirm callback window · CCS 46/);
    assert.match(stdout,/5\. No deadline · CCS 600 · No verified match/);
    assert.doesNotMatch(stdout,/undefined|https?:|@|never-use/);
    if(team==='alder'){
      assert.match(stdout,/Foundry Court.*In queue.*Assigned to another account.*Open project task/);
      assert.match(stdout,/CCS 51 · Market Yard · Do not contact/);
      assert.doesNotMatch(stdout,/Birch|Victoria Mills/);
    }else{
      assert.match(stdout,/Victoria Mills.*In queue.*Assigned to another account.*Check task status/);
      assert.match(stdout,/CCS 51 · No verified match/);
      assert.doesNotMatch(stdout,/Alder|Foundry Court|Market Yard/);
    }
  }
});

test('fictional CLI brief names overdue work, owner uncertainty, exclusions and capture gaps',()=>{
  for (const [team,role] of [['alder','admin'],['birch','viewer']]) {
    const result=local('--brief',team,role);
    assert.equal(result.status,0);
    const report=result.stdout;
    assert.match(report,/Fictional morning brief/);
    assert.match(report,/No capture today/);
    assert.match(report,/Overdue · Team action/);
    assert.match(report,/Assignment unknown/);
    assert.doesNotMatch(report,/undefined|never-use-this|https?:|@/);
    if (team==='alder') {
      assert.match(report,/Do not contact\*\* · Market Yard/);
      assert.match(report,/Changed since last review · 3/);
      assert.match(report,/Change details available for 2 of 3 older jobs/);
      assert.match(report,/Foundry Court.*Main contractor listing, Site dates/);
      assert.match(report,/New Wharf Studios.*Change details unavailable.*Hold/);
      assert.match(report,/Willow Lane School.*Site details unavailable/);
      assert.match(report,/Old Library.*Different award name/);
      assert.match(report,/New Wharf Studios.*Still pricing.*Bidder differs from listing/);
      assert.match(report,/Station Quarter.*Check date/);
      assert.doesNotMatch(report,/Birch/);
    } else {
      assert.match(report,/New projects · 3 · Updated in the same period · 0/);
      assert.doesNotMatch(report,/Changed since last review/);
      assert.doesNotMatch(report,/Which changes to check first/);
      assert.match(report,/Civic Exchange.*Same award name/);
      assert.match(report,/No CRM task list configured/);
      assert.doesNotMatch(report,/Alder|Phoenix Projects|Market Yard/);
    }
  }
});

test('manual correspondence handles mixed and unknown systems independently without disclosing account details',()=>{
  for (const crm of ['external','not_configured','unknown']) {
    for (const mail of ['external','not_configured','unknown']) {
      const result=manualSearch({crm,mail,mailbox_id:'private@example.test',crm_workspace_id:'secret'});
      assert.equal(result.contact_authorised,false);
      assert.equal(result.search.includes('your CRM'),crm==='external');
      assert.equal(result.search.includes('authorised mailbox'),mail==='external');
      assert.equal(result.search.includes('your team records'),crm!=='external');
      for (const field of ['crm','mail']) {
        assert.equal(result[field].record_access,'not_checked');
        const choice=field==='crm'?crm:mail;
        assert.equal(result[field].practice,choice);
        assert.match(result[field+'_step'],choice==='external'?/access not checked/:
          choice==='unknown'?/setup unknown/:/not configured/);
      }
      assert.doesNotMatch(JSON.stringify(result),/secret|@|https?:|mailto:/);
    }
  }
  assert.deepEqual(manualSearch({crm:'checked',mail:'example.test'}),manualSearch());
});

test('project and task reads reject swapped correspondence settings and unverified access claims',async()=>{
  const workspace_id=teams.alder;
  const workspace_focus=demoRegister('alder','admin').shortlistProfile.focus;
  const channel_review={...workspace_focus.channels,contact_authorised:false};
  for(const name of ['get_project','get_task_project_context']){
    const original=manualSearch(workspace_focus);
    for(const [site,manual_search] of [
      ['43',original],
      ['42',manualSearch(demoRegister('birch','admin').shortlistProfile.focus)],
      ['42',{...original,contact_authorised:true}],
      ['42',{...original,mail:{practice:'external',record_access:'checked'}}],
    ]){
      const lookup={reference:'CCS 42',thread_verified:false,manual_search};
      const session=await openWorkspaceSession({async callTool(request){
        const result=request.name==='get_workspace_context' ? {role:'admin',workspace_focus} :
          name==='get_project' ? {channel_review,site_id:'42',conversation_lookup:lookup} :
            {channel_review,conversation_lookup_by_site:{42:lookup}};
        return {content:[{type:'text',text:JSON.stringify({workspace_id,...result})}]};
      }},workspace_id);
      await assert.rejects(session.read(name,name==='get_project'?{site_id:site}:{site_ids:[site]}),/Discard/);
      await assert.rejects(session.confirmRole(),/Discard/);
    }
  }
});

test('read-only sessions discard mismatched, missing or permissive rules even with the original workspace ID',async()=>{
  const workspace_id=teams.alder;
  const workspace_focus=demoRegister('alder','admin').shortlistProfile.focus;
  const rules={...workspace_focus.channels,contact_authorised:false};
  for(const name of ['search_projects','get_project','get_task_project_context']){
    for(const channel_review of [undefined,{...rules,phone:'disabled'},{...rules,contact_authorised:true}]){
      const session=await openWorkspaceSession({async callTool(request){
        const extra=request.name==='get_workspace_context'?{role:'admin',workspace_focus}:{channel_review};
        return {content:[{type:'text',text:JSON.stringify({workspace_id,...extra})}]};
      }},workspace_id);
      await assert.rejects(session.read(name),/Discard/);
      await assert.rejects(session.confirmRole(),/Discard/);
    }
  }
});
