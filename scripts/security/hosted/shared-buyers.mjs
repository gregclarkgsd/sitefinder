// Same assertions for the isolated stack and the pinned Render staging service.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { openWorkspaceSession } from "../../../mcp/workspace-session.js";

const names = ["Alder Mill", "Birch Hall"];
export async function checkBuyerHistory(reader, active, selected, teams, replyEvidence=false,callEvidence=false) {
  if(callEvidence){
    const events=await reader.from("outreach_communications").select("tenant_id,direction")
      .eq("project_id","45").eq("channel","phone").order("tenant_id");
    if(!active && events.status===401) assert.equal(events.data,null);
    else assert.deepEqual(events.data,active?selected.map(t=>({tenant_id:teams[t],direction:t?"inbound":"internal"})):[]);
  }
  if(replyEvidence){
    const outcomes=await reader.from("outreach_reply_outcomes").select("tenant_id,project_id");
    if(!active && outcomes.status===401) assert.equal(outcomes.data,null);
    else assert.deepEqual(outcomes.data,active && selected.includes(1)?[{tenant_id:teams[1],project_id:"45"}]:[]);
  }
  const history = await reader
    .from("outreach_leads")
    .select("tenant_id,project_id,gmail_message_id");
  if (!active && history.status === 401) assert.equal(history.data, null);
  else {
    assert.equal(history.status, 200);
    assert.deepEqual(
      history.data
        .map((r) => [r.tenant_id, r.project_id, r.gmail_message_id])
        .sort(),
      active
        ? selected
            .flatMap((t) => [
              [teams[t], "45", replyEvidence||callEvidence?"joint-buyer-v1-held":null],
              [teams[t], "45", "joint-buyer-v1-" + (44 - t)],
            ])
            .sort()
        : [],
    );
  }
}

export async function checkBuyerSearch(t, feed, request, revision) {
  const held = String(43 + t),
    fresh = String(44 - t);
  const yard = (n) => ["Alder", "Birch"][t] + " Yard " + n;
  const forbidden = /joint-buyer-v1|@example\.test|Yard 45/i;
  assert.doesNotMatch(JSON.stringify(feed), forbidden);
  assert.deepEqual(
    feed.projects.map((p) => p.Name).sort(),
    [names[t], yard(held), yard(fresh)].sort(),
  );
  const summary = await request(t, "/mcp", 200, JSON.stringify({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: {name:"search_projects",arguments:{}},
  }));
  assert.doesNotMatch(JSON.stringify(summary), forbidden);
  const listedRows = JSON.parse(summary.result.content[0].text).projects;
  const call = async (name,args) => {
    const reply=await request(t,"/mcp",200,JSON.stringify({
      jsonrpc:"2.0", id:4, method:"tools/call", params:{name,arguments:args},
    }));
    assert.doesNotMatch(JSON.stringify(reply),forbidden);
    assert.ok(!reply.result.isError);
    return JSON.parse(reply.result.content[0].text);
  };
  const identity = await call("get_workspace_context",{});
  assert.equal(identity.workspace_id,feed.workspace);
  assert.equal(identity.role,feed.role);
  assert.deepEqual(identity.workspace_focus,feed.shortlistProfile?.focus);
  assert.deepEqual(identity.workspace_morning,feed.shortlistProfile?.morning);
  const expected_workspace_id=identity.workspace_id;
  assert.equal(identity.staging_revision,revision);
  const scope={expected_workspace_id,expected_revision:revision};
  const context=await call("get_task_project_context",{
    ...scope, site_ids:[held,"45",fresh,held],
  });
  assert.equal(context.workspace_id,feed.workspace);
  const [check,inactive,available,again]=context.results;
  assert.deepEqual(check,again);
  assert.deepEqual(inactive,{site_id:"45",matched:false});
  assert.equal(check.project,yard(held));
  assert.equal(check.contact,"Check other job");
  assert.equal(check.needs_review,true);
  assert.equal(check.last_contact,null);
  assert.equal(check.sitefinder_review,null);
  assert.equal(available.project,yard(fresh));
  assert.equal(available.contact,"No contact logged");
  assert.equal(available.needs_review,false);
  const brief=await call("get_bd_brief",{...scope,new_since:"7"});
  assert.equal(brief.workspace_id,feed.workspace);
  assert.deepEqual(brief.review.examples.map(p=>p.site_id),[held]);
  assert.equal(brief.do_not_contact.total,0);
  assert.deepEqual(brief.other_job.examples.map(p=>p.site_id),[held]);
  assert.ok(brief.new_without_contact.examples.some(p=>p.site_id===fresh));
  assert.ok(!brief.new_without_contact.examples.some(p=>p.site_id===held));
  const followUp=await call("search_projects",brief.review.search_projects);
  assert.deepEqual(followUp.projects.map(p=>p.site_id),[held]);
  for (const id of [held, fresh, "42"]) {
    const query = {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_project", arguments: { site_id: id, ...scope } },
    };
    const detail = await request(t, "/api/projects/" + id);
    const reply = await request(t, "/mcp", 200, JSON.stringify(query));
    assert.doesNotMatch(JSON.stringify([detail, reply]), forbidden);
    const item = JSON.parse(reply.result.content[0].text);
    assert.equal(item.workspace_id,expected_workspace_id);
    assert.equal(item.conversation_lookup.reference,'CCS '+id);
    assert.equal(item.conversation_lookup.thread_verified,false);
    const listed = feed.projects.find((p) => p.Id === id);
    assert.deepEqual(detail.Contact, listed.Contact);
    const match = listedRows.find(row => row.site_id === id);
    assert.equal(item.buyer_research, match.buyer_research);
    assert.equal(item.package_hold, match.package_hold);
    assert.deepEqual(item.quote_review, match.quote_review);
    if (id === "42" && t === 1) {
      assert.equal(item.buyer_research, "recheck");
      assert.match(item.package_hold, /winning contractor/);
      assert.equal(item.quote_review.award_comparison, "different");
    }
    assert.equal(item.project_contact_history, listed.Contact.label);
    assert.equal(item.needs_review, id === held);
    assert.equal(
      item.contact_logged,
      id === held ? null : id === "42" && t === 1,
    );
    assert.deepEqual(item.last_contact, listed.Contact.last ?? null);
    assert.deepEqual(item.next_action, listed.Contact.next ?? null);
  }
  for (const [contact, expected] of [
    ["new_uncontacted", t ? [fresh] : [fresh, "42"]],
    ["review", [held]],
    ["other_job", [held]],
    ["do_not_contact", []],
    ["contacted", t ? ["42"] : []],
  ]) {
    const query = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "search_projects", arguments: { contact } },
    };
    const api = await request(t, "/api/projects?contact=" + contact);
    const reply = await request(t, "/mcp", 200, JSON.stringify(query));
    assert.doesNotMatch(JSON.stringify([api, reply]), forbidden);
    const results = JSON.parse(reply.result.content[0].text).projects;
    assert.deepEqual(
      api.projects.map((p) => p.Id),
      expected,
    );
    assert.deepEqual(
      results.map((p) => p.site_id),
      expected,
    );
    if (contact === "review") {
      assert.equal(api.projects[0].Contact.label, "Check other job");
      assert.equal(results[0].project_contact_history, "Check other job");
      assert.equal(results[0].contact_logged, null);
      assert.equal(results[0].last_contact, null);
      assert.equal(results[0].next_action, null);
    }
  }
  console.log(
    "PASS shared buyer API and MCP",
    feed.role,
    yard(held),
    "held",
    yard(fresh),
    "new",
  );
}

// Unlike direct JSON-RPC assertions, run initialization, discovery and a
// complete read-only conversation using the SDK's HTTP transport.
export async function agentConversation(base, token, team, t, role, version, revision) {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  return conversation(base,token,team,t,role,version,revision,true);
}

// Never accept a caller-selected remote destination for a staging bearer.
export async function stagingConversation(token,team,t,role,revision,profiles=false) {
  assert.match(revision,/^[a-f0-9]{40}$/);
  return conversation("https://sitefinder-workspace-staging.onrender.com",token,team,t,role,undefined,revision,false,profiles);
}

async function conversation(base,token,team,t,role,version,revision,buyers,profiles=false) {
  const agent=new Client({name:"synthetic-bd",version:"1"});
  const endpoint=new URL("/mcp",base);
  const transport=new StreamableHTTPClientTransport(endpoint,{
    fetch:(url,init)=>{
      assert.equal(String(url),endpoint.href);
      return fetch(endpoint,{...init,redirect:"error",signal:AbortSignal.any([
        ...(init?.signal?[init.signal]:[]),AbortSignal.timeout(30000)
      ])});
    },
    requestInit:{redirect:"error",headers:{Authorization:"Bearer "+token,"X-SiteFinder-Workspace":team}},
  });
  try {
    await agent.connect(transport);
    const {tools}=await agent.listTools();
    assert.deepEqual(tools.map(tool=>tool.name).sort(),[
      "get_bd_brief","get_project","get_task_project_context","get_workspace_context",
      "list_contractors","list_locations","search_projects","sitefinder_status",
    ]);
    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint,true);
      assert.equal(tool.annotations.destructiveHint,false);
      if(tool.name==="get_workspace_context")continue;
      assert.equal(tool.inputSchema.properties.expected_workspace_id.type,"string");
      assert.equal(Boolean(tool.inputSchema.required?.includes("expected_workspace_id")),
        ["get_task_project_context","get_bd_brief"].includes(tool.name));
    }
    const {identity,read}=await openWorkspaceSession(agent,team,revision);
    const legacyDetail=version==="previous" || version==="restored";
    async function call(name,args) {
      // The old release has no register digest on details. Verify its
      // standalone read separately and prove a combined read stops below.
      const lookup=legacyDetail && name==="get_project" ? await openWorkspaceSession(agent,team,revision) : {read};
      const item=await lookup.read(name,args);
      const text=JSON.stringify(item);
      assert.doesNotMatch(text,t?/Alder/:/Birch/);
      assert.doesNotMatch(text,/joint-buyer-v1|@example\.test|Yard 45/);
      return item;
    }
    assert.equal(identity.role,role);
    const args={expected_workspace_id:identity.workspace_id,expected_revision:identity.staging_revision};
    const status=await call("sitefinder_status",args);
    assert.equal(status.sitefinder_url,base);
    assert.equal(status.active_projects,buyers?3:1);
    const tasks=await call("get_task_project_context",{...args,site_ids:["42"]});
    assert.equal(tasks.results[0].project,names[t]);
    assert.equal(tasks.results[0].quote_status,t?"Returned":null);
    assert.equal(tasks.results[0].quote_award,t?"different":null);
    const project=await call("get_project",{...args,site_id:"42"});
    if (legacyDetail) {
      assert.equal(project.task_context_digest,undefined);
      const mixed=await openWorkspaceSession(agent,team,revision);
      await mixed.read("search_projects");
      await assert.rejects(mixed.read("get_project",{site_id:"42"}),/Discard/);
      console.log("PASS older release refuses combined project read",version,role,names[t]);
    } else {
      assert.equal(project.task_context_digest,tasks.task_context_digest);
      console.log("PASS project detail matches task register",role,names[t]);
    }
    assert.deepEqual(tasks.call_preparation_by_site["42"],project.call_preparation);
    assert.equal(project.call_preparation.external_history,"not_checked");
    assert.equal(project.call_preparation.checks.some(check=>check.includes("bidder")),t===1);
    const brief=await call("get_bd_brief",args);
    assert.match(tasks.task_context_digest,/^[a-f0-9]{64}$/);
    assert.equal(brief.task_context_digest,tasks.task_context_digest);
    if(!buyers){
      const {stagingProfiles}=await import('../../../deploy/staging-profiles.mjs');
      const expected=profiles?stagingProfiles().workspaces[t]:undefined;
      if(expected)assert.equal(expected.workspace_id,team);
      for(const view of [identity,brief]){
        assert.deepEqual(view.workspace_morning,expected?.morning);
        assert.deepEqual(view.workspace_focus,expected?.focus);
      }
      assert.deepEqual(brief.workspace_shortlists,expected?.views);
      const checks=tasks.results[0].qualification_checks;
      if(!profiles)assert.equal(checks,undefined);
      else {
        assert.deepEqual(Object.keys(checks).sort(),['fit','history','package','site']);
        assert.equal(checks.fit,'match');
        assert.equal(checks.package,!t);
        assert.equal(checks.site,tasks.results[0].site_status==='open');
        assert.equal(checks.history,true);
      }
    }
    async function standaloneSearch(params) {
      const page=await call("search_projects",params);
      assert.equal(page.task_context_digest,brief.task_context_digest);
      return page;
    }
    if(version){
      // Verify the server changed, not just the script or the revision label.
      const plan=version!=="candidate" ? undefined : t
        ? {order:["discovery","tenders","tasks"],task_source:"not_configured"}
        : {order:["tasks","tenders","discovery"],task_source:"external"};
      assert.deepEqual(identity.workspace_morning,plan);
      assert.deepEqual(brief.workspace_morning,plan);
      assert.deepEqual(identity.workspace_focus,brief.workspace_focus);
      const channels=plan ? (t ?
        {phone:'manager_review',personal_email:'disabled',campaign:'unknown'} :
        {phone:'owner_review',personal_email:'manager_review',campaign:'disabled'}) : undefined;
      assert.deepEqual(brief.workspace_focus?.channels,channels);
      for(const result of [tasks,project])
        assert.deepEqual(result.channel_review,channels && {...channels,contact_authorised:false});
      console.log('PASS team channel restrictions',version,role,names[t]);
      assert.equal(brief.workspace_focus?.packages[0].trade,plan ? (t?"Groundworks":"Flooring") : undefined);
      assert.deepEqual(brief.workspace_focus?.research_companies,plan ? ["Fictional Firm "+t] : undefined);
      console.log("PASS team research list",version,role,names[t]);
      assert.equal(brief.workspace_focus?.mail,plan ? (t?"not_configured":"external") : undefined);
      assert.deepEqual(brief.workspace_focus?.qualification,!plan?undefined:t
        ? {before_invitation:'watch',value_rule:'none',reviewer:'account_owner'}
        : {before_invitation:'existing_lead',value_rule:'private_minimum',reviewer:'manager'});
      const flags=tasks.results[0].qualification_checks;
      if(!plan) assert.equal(flags,undefined);
      else {
        assert.deepEqual(Object.keys(flags).sort(),['fit','history','package','site']);
        assert.equal(flags.package,!t);
        assert.equal(flags.fit,'outside');
        console.log("PASS private qualification boundary",role,names[t]);
      }
      if(plan){
        const priorities=[{location:'Camden',points:t?8:2},{client_id:'10',points:t?3:5}];
        assert.deepEqual(brief.workspace_shortlists,[{name:t?'East locations':'West locations',new_since:'7',priorities}]);
        const scored=await call("get_bd_brief",{...args,new_since:"7",priorities});
        // Location and client are browser-only fixture values. The agent's
        // unmodified source must never score a missing field.
        assert.equal(scored.new_business_shortlist.scoring,'points');
        assert.equal(scored.new_business_shortlist.total,0);
        console.log("PASS scoped points and absent evidence",role,names[t]);
        assert.equal(brief.morning_counts.external_tasks,null);
        assert.equal(brief.morning_counts.team_actions,t);
        assert.equal(brief.morning_counts.undated_quotes,0);
        assert.equal(brief.morning_undated.total,0);
        assert.deepEqual(brief.daily_review.examples.map(p=>p.morning_section),t?["tasks"]:[]);
        console.log("PASS configured morning order and distinct review counts",role,names[t]);
      }
      assert.equal(Object.hasOwn(tasks.results[0],"project_type"),version==="candidate");
      assert.equal(Object.hasOwn(tasks.results[0],"site_status"),version==="candidate");
      if(plan){
        const site=tasks.results[0];
        assert.ok(["open","closed","check"].includes(site.site_status));
        assert.equal(site.site_status==="check",site.site_check_needed);
        console.log("PASS explicit task site status",role,names[t]);
      }
      const daily=brief.daily_review.search_projects;
      assert.equal(brief.daily_review.total,t);
      assert.match(daily.daily_review_digest,/^[a-f0-9]{64}$/);
      const arrivals=brief.new_projects.search_projects;
      assert.match(arrivals.discovery_digest,/^[a-f0-9]{64}$/);
      const first=await standaloneSearch({...arrivals,limit:1});
      assert.equal(first.discovery_digest,arrivals.discovery_digest);
      for(const offset of [0,1]){
        const page=await standaloneSearch({...daily,limit:1,offset});
        assert.equal(page.daily_review_digest,daily.daily_review_digest);
        assert.deepEqual(page.projects.map(p=>p.site_id),t&&!offset?["42"]:[]);
      }
    }
    const checks=brief.quote_award_checks;
    assert.equal(checks.total,t);
    assert.deepEqual(checks.examples.map(row=>row.site_id),t?["42"]:[]);
    const quotes=await standaloneSearch(checks.search_projects);
    assert.deepEqual(quotes.projects.map(row=>row.site_id),t?["42"]:[]);
    if(version) {
      const candidate=version==="candidate";
      const target=tasks.results[0].award_research;
      assert.equal(!!target,candidate && t===1);
      assert.deepEqual(project.award_research,target);
      if(t){
        assert.deepEqual(checks.examples[0].award_research,target);
        assert.deepEqual(quotes.projects[0].award_research,target);
      }
      if(target){
        assert.deepEqual(target.company_check,{company:"Fenbrook Build"});
        assert.equal(target.pricing_company,"different_name");
        const reply=await call("list_contractors",{...args,award_site_id:"42",company_check:target.company_check});
        assert.equal(reply.award_company,"Fenbrook Build");
        assert.equal(reply.task_context_digest,brief.task_context_digest);
        assert.equal(reply.contact_authorised,false);
        assert.equal(reply.lookup_authorised,false);
        assert.equal(reply.company_check.state,"unmatched");
      }
      console.log('PASS main award research',version,role,names[t]);
    }
    const list=await standaloneSearch(brief.review.search_projects);
    const site_id=String(43+t);
    assert.deepEqual(list.projects.map(row=>row.site_id),buyers?[site_id]:[]);
    if(buyers)assert.equal((await call("get_project",{...args,site_id})).project_contact_history,"Check other job");
    else assert.equal(project.project_contact_history,t?"Call logged":"No contact logged");
    if (version==="candidate") {
      const coverage=await call("list_contractors",{...args,company_check:{company:"No recorded candidates",domain:"example.test"}});
      assert.equal(coverage.company_check.state,"unmatched");
      assert.equal(coverage.company_check.records,0);
      assert.equal(coverage.company_check.decisions.pending,0);
      assert.doesNotMatch(JSON.stringify(coverage),/example\.test|https?:|fixture/i);
      const pack=brief.workspace_focus.packages[0];
      const {company_check}=await call("list_contractors",{...args,company_check:{
        company:brief.workspace_focus.research_companies[0],trade:pack.trade}});
      assert.equal(company_check.state,"unmatched");
      assert.equal(company_check.before_lookup.lookup_authorised,false);
      assert.deepEqual(company_check.title_checks.map(row=>row.title),pack.roles);
      assert.ok(company_check.title_checks.every(row=>row.state==="no_finding"));
      console.log("PASS configured title checks",version,role,names[t]);
      const summary=await call("list_contractors",{...args,research_trade:pack.trade});
      assert.deepEqual(summary.team_research,{
        trade:pack.trade,titles:pack.roles,current_crm:"not_checked",lookup_authorised:false,contact_authorised:false,
        companies:brief.workspace_focus.research_companies.map(company=>({
          company,state:"unmatched",title_states:pack.roles.map(()=>"no_finding")
        })),
      });
      console.log("PASS isolated company overview",version,role,names[t]);
      const directory=await call("list_contractors",{...args,portfolio_role:"main_contractor",task_context_digest:brief.task_context_digest});
      assert.equal(directory.lookup_authorised,false);
      const group=directory.companies.find(row=>row.company===(t?"Birch Roofing":"Alder Finishes"));
      assert.ok(group.name_match_only);
      const jobs=await standaloneSearch(group.search_projects);
      assert.equal(jobs.total_matches,group.active_projects);
      assert.ok(jobs.projects.some(p=>p.site_id==="42"));
      assert.ok(jobs.projects.every(p=>p.main_contractor===group.company));
      const gaps=await standaloneSearch(group.check_buyers);
      assert.equal(gaps.total_matches,group.buyer_checks);
      assert.ok(!gaps.projects.some(p=>p.site_id===site_id));
      console.log("PASS company group and held buyer",version,role,names[t]);
    }
    const firms=await call("list_contractors",args);
    assert.equal(firms.contractors[0].contractor,t?"Birch Roofing":"Alder Finishes");
    assert.equal(firms.contractors[0].jobs_with_returned_price,t);
    assert.equal(firms.contractors[0].jobs_still_pricing,0);
    const places=await call("list_locations",args);
    assert.ok(places.locations.some(row=>row.location===(t?"Leeds":"London")));
    console.log("PASS SDK initialize, discover and call all eight tools",role,names[t]);
  } finally {
    await agent.close();
  }
}

// A version switch rolls back code, not the team's intervening work.
async function verifyRollbackNote(base,token,team,t,role,version,request){
  const path="/api/workspace/notes/42";
  const original=t?"Birch review":"Alder review";
  const saved=original+" after change";
  const editable=role==="admin";
  const before=version==="previous" || (version==="candidate" && editable) ? original : saved;
  assert.deepEqual(await request(t,path),{note:before,canEdit:editable});
  if(version==="previous")return;
  const edit=await fetch(base+path,{
    method:"PUT",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"Bearer "+token,"X-SiteFinder-Workspace":team,
      Origin:base,"Content-Type":"application/json"},
    body:JSON.stringify({previous:editable?original:saved,
      note:version==="candidate" && editable?saved:"must not persist"}),
  });
  assert.equal(edit.status,!editable?403:version==="candidate"?204:409);
  await edit.body?.cancel();
  assert.deepEqual(await request(t,path),{note:saved,canEdit:editable});
}

// Only called from inside the network-disabled, disposable Docker stack.
export async function localBuyers({ base, client, accounts, version, replyEvidence, callEvidence }) {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const teams = [
    "20000000-0000-4000-8000-000000000001",
    "20000000-0000-4000-8000-000000000002",
  ];
  for (const [i, account] of accounts.entries()) {
    const db = client();
    const {
      data: { session },
    } = await db.auth.signInWithPassword(account);
    assert.ok(session);
    const reader = client(async () => session.access_token);
    const selected = i === 2 ? [0, 1] : [i];
    const request = async (t, path, status = 200, body) => {
      const headers = {
        Authorization: "Bearer " + session.access_token,
        "X-SiteFinder-Workspace": teams[t],
      };
      if (body)
        Object.assign(headers, {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        });
      const response = await fetch(base + path, {
        headers,
        method: body ? "POST" : "GET",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      assert.ok([status].flat().includes(response.status));
      if (status === 200) return response.json();
      assert.doesNotMatch(
        await response.text(),
        /Alder|Birch|joint-buyer-v1|@example\.test/,
      );
    };
    try {
      await checkBuyerHistory(reader, true, selected, teams, replyEvidence,callEvidence);
      if (i < 2) await request(1 - i, "/api/projects", 403);
      for (const t of selected) {
        const feed = await request(t, "/api/projects");
        assert.equal(feed.workspace, teams[t]);
        assert.equal(feed.role, i === 2 ? "viewer" : "admin");
        if(version)await verifyRollbackNote(base,session.access_token,teams[t],t,feed.role,version,request);
        await agentConversation(base,session.access_token,teams[t],t,feed.role,version);
        await checkBuyerSearch(t, feed, request);
      }
    } finally {
      assert.equal((await db.auth.signOut({ scope: "local" })).error, null);
    }
    await checkBuyerHistory(reader, false, selected, teams, replyEvidence,callEvidence);
    for (const t of selected) await request(t, "/api/projects", [401, 403]);
  }
}
