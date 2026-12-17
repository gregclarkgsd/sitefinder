// Authenticated smoke run against the dedicated read-only Render service.
// No arbitrary origin, saved session, provider access, writes or operator key.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { stageURL } from "./prepare.mjs";
import { agentConversation, stagingConversation, checkBuyerHistory, checkBuyerSearch } from "./shared-buyers.mjs";
import {checkProfile,checkTaskRows,matchesProfileMode} from "./profile-checks.mjs";
import { londonDay } from "../../../src/projectInbox.js";

export const base = "https://sitefinder-workspace-staging.onrender.com";

// Use claims only to schedule the probes and compare session continuity.
// Auth, RLS and the actual endpoints decide whether each bearer works.
function timing(session) {
  const { sub, session_id, exp } = JSON.parse(
    Buffer.from(session.access_token.split(".")[1], "base64url"),
  );
  assert.ok(
    sub === session.user.id &&
      typeof session_id === "string" &&
      session_id.length > 0,
  );
  assert.ok(Number.isSafeInteger(exp) && exp === session.expires_at);
  return { sub, session_id, exp };
}

async function timedVisit({ login, probe, verify, logout }) {
  const actors = [];
  const controller = new AbortController();
  const stop = () => controller.abort();
  const { signal } = controller;
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    for (const i of [0, 1, 2]) {
      signal.throwIfAborted();
      const actor = await login(i);
      actors.push(actor);
      actor.claims = timing(actor.original);
      await probe(i, actor.original, true);
    }
    assert.equal(new Set(actors.map((a) => a.claims.sub)).size, 3);
    const deadline = Math.max(...actors.map((a) => a.claims.exp)) * 1000 + 4000;
    const remaining = deadline - Date.now();
    assert.ok(remaining > 0 && remaining <= 65 * 60000);
    console.log(
      "CHECK waiting for natural expiry until",
      new Date(deadline).toISOString(),
    );
    await delay(remaining, undefined, { signal });
    await verify();
    const denied = async () => {
      for (const { i, original } of actors) {
        signal.throwIfAborted();
        await probe(i, original, false);
      }
    };
    await denied();
    for (const actor of actors) {
      signal.throwIfAborted();
      const { data, error } = await actor.db.auth.refreshSession({
        refresh_token: actor.original.refresh_token,
      });
      assert.ok(
        !error &&
          data.session &&
          data.session.access_token !== actor.original.access_token,
      );
      actor.current = data.session;
      const renewed = timing(actor.current);
      assert.ok(
        renewed.sub === actor.claims.sub &&
          renewed.session_id === actor.claims.session_id,
      );
      assert.ok(
        renewed.exp > actor.claims.exp && renewed.exp * 1000 > Date.now(),
      );
      await probe(actor.i, actor.current, true);
    }
    await denied();
  } finally {
    const results = await Promise.allSettled(actors.map(logout));
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    assert.ok(
      results.every((r) => r.status === "fulfilled"),
      "Verify staging session cleanup",
    );
  }
  for (const { i, current } of actors) await probe(i, current, false);
  assert.ok(actors.every((a) => a.current.expires_at * 1000 > Date.now()));
  signal.throwIfAborted();
  await verify();
  console.log(
    "PASS natural expiry, renewal, old bearer denial and logout for both admins and both viewer selections",
  );
}

const staging = stageURL("ezkqrrufvstfvbtrdjao");
const readerFor = origin => (path, init = {}) =>
  fetch(origin + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(75000),
  });

const get = readerFor(base);

export function verifyTarget(options) {
  return verifyService(options, get);
}

export async function verifyService({ url, key, revision, files = false, profiles=false }, get) {
  assert.equal(url, staging);
  assert.match(revision, /^[a-f0-9]{40}$/);
  const read = async path => {
    const response=await get(path);
    assert.equal(response.status,200);
    return response.json();
  };
  const status = await read("/health");
  assert.deepEqual(status, {
    ok: true,
    mode: "workspace",
    workspaceUI: "ready",
    markerCacheStatus: "disabled",
    stagingRevision: revision,
  });
  const config = await read("/workspace/config");
  assert.ok(
    matchesProfileMode(config,profiles) && config.url === staging &&
      typeof config.stagingEntry === 'string' && /^\/workspace\/assets\/[\w.-]+\.js$/.test(config.stagingEntry) &&
      typeof config.stagingCatchup === 'boolean' &&
      (!profiles || (files === true && config.stagingCatchup === true)) &&
      config.key === key &&
      config.stagingRevision === revision &&
      config.syntheticFile === files &&
      config.temporaryConnections === false,
  );
  const page=await get('/workspace/');
  assert.equal(page.status,200);
  const scripts=[...(await page.text()).matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)];
  assert.ok(scripts.length===1 && scripts[0][1]===config.stagingEntry,'Check the staging workspace entry script');
  assert.equal((await get("/api/projects")).status, 401);
  return config.stagingCatchup === true;
}

export function visit(options) {
  return exercise(options, get, "Render");
}

export async function visitCandidate({ ref, key, accounts, teams, revision, profiles=false, buyers=false, updates=false }) {
  const { startCandidate } = await import("./local-api.mjs");
  const options = {url:stageURL(ref), key, accounts, teams, revision, files:true, catchup:true, profiles,buyers,updates};
  const local = await startCandidate(ref, key, revision, profiles);
  try {
    assert.match(local.base, /^http:\/\/127\.0\.0\.1:\d+$/);
    const read = readerFor(local.base);
    assert.equal(await verifyService(options, read), true);
    if (buyers || updates) {
      const {visitBrowser} = await import("./workspace-browser.mjs");
      await visitBrowser({...options,ref,candidate:{base:local.base,revision}});
      assert.equal(await verifyService(options, read), true);
    }
    await exercise(options, read, "Loopback + hosted staging", local.base);
  } finally {
    await new Promise(resolve => local.server.close(resolve));
  }
}

async function exercise({
  url,
  key,
  accounts,
  teams,
  catchup = false,
  files = false,
  expiry = false,
  sdk = false,
  profiles = false,
  buyers = false,
  updates = false,
  revision,
}, get, target, candidateBase) {
  assert.equal(url, staging);
  assert.equal(accounts.length, 3);
  const verify = async () =>
    assert.equal(await verifyTarget({ url, key, revision, files, profiles }), true);
  if (expiry) {
    assert.ok(files && catchup);
    await verify();
  }
  const names = ["Alder Mill", "Birch Hall"];
  const labels = ["No contact logged", "Call logged"];
  const rpc = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    // The fixed synthetic jobs age out of relative windows. Verify access
    // independently of the day this walkthrough happens to run.
    params: { name: "search_projects", arguments: { limit: 5 } },
  });
  const detailRpc = JSON.stringify({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: "get_project", arguments: {site_id: "42"} },
  });
  const worklist = { action_due_by: londonDay(Date.now()), related_activity: true };
  const worklistPath = "/api/projects?" + new URLSearchParams(worklist);
  const worklistRpc = JSON.stringify({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "search_projects", arguments: worklist },
  });
  const directoryRpc = JSON.stringify({
    jsonrpc: "2.0", id: 4, method: "tools/call",
    params: { name: "list_contractors", arguments: {} },
  });
  const identityRpc = JSON.stringify({
    jsonrpc: "2.0", id: 7, method: "tools/call",
    params: { name: "get_workspace_context", arguments: {} },
  });
  const briefRpc = t => JSON.stringify({
    jsonrpc: "2.0", id: 5, method: "tools/call",
    params: { name: "get_bd_brief", arguments: {expected_workspace_id: teams[t],expected_revision:revision} },
  });
  const taskRpc = t => JSON.stringify({
    jsonrpc: "2.0", id: 6, method: "tools/call",
    params: { name: "get_task_project_context", arguments: {expected_workspace_id:teams[t],expected_revision:revision,site_ids:["site42","999999","42"]} },
  });
  const client = (accessToken) =>
    createClient(url, key, {
      accessToken,
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (u, init) => {
          assert.equal(new URL(u).origin, staging);
          return fetch(u, {
            ...init,
            redirect: "error",
            signal: AbortSignal.timeout(15000),
          });
        },
      },
    });
  const probe = async (i, session, active) => {
    const headers = { Authorization: "Bearer " + session.access_token };
    const request = async (t, path, status = 200, body = rpc) => {
      const h = { ...headers };
      if(path.startsWith('/api/')) h['X-SiteFinder-Revision']=revision;
      if (t !== null) h["X-SiteFinder-Workspace"] = teams[t];
      const mcp = path === "/mcp";
      if (mcp)
        Object.assign(h, {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        });
      const response = await get(path, {
        headers: h,
        ...(mcp ? { method: "POST", body } : {}),
      });
      if(path.startsWith('/api/'))assert.equal(response.headers.get('x-sitefinder-revision'),revision);
      assert.ok([status].flat().includes(response.status));
      if (status !== 200) {
        assert.doesNotMatch(
          await response.text(),
          /Alder Mill|Birch Hall|Synthetic (alpha|beta)|Alder review|Birch review|Fenbrook|Hillmere|Robin Vale|Tender bulletin/i,
        );
        return;
      }
      if (!mcp) assert.match(response.headers.get("cache-control"), /no-store/);
      return response.json();
    };
    const selected = i === 2 ? [0, 1] : [i];
    if (catchup) {
      const reader = client(async () => session.access_token);
      if (buyers) {
        await checkBuyerHistory(reader, active, selected, teams);
      }
      if (updates) {
        const reviews=await reader.from('workspace_register_reviews').select('tenant_id');
        if (!active && reviews.status===401) assert.equal(reviews.data,null);
        else {
          assert.equal(reviews.status,200);
          assert.deepEqual(reviews.data.map(row=>row.tenant_id),active && i!==2 ? [teams[i]] : []);
        }
      }
      const rows = await reader.from("project_package_evidence").select("tenant_id,stage");
      if (!active && rows.status === 401) assert.equal(rows.data, null);
      else {
        assert.equal(rows.status, 200);
        assert.deepEqual(rows.data.map(r => [r.tenant_id,r.stage]).sort(),
          active ? selected.map(t => [teams[t],["Tender","Live"][t]]).sort() : []);
      }
    }
    if (expiry || catchup) {
      // Never let the SDK silently substitute a refreshed token for this read.
      const reader = client(async () => session.access_token);
      const rows = await reader.from("ccs_projects").select("tenant_id");
      if (active) {
        assert.equal(rows.status, 200);
        assert.deepEqual(
          rows.data.map((r) => r.tenant_id).sort(),
          selected.flatMap((t) => Array(buyers ? 4 : 1).fill(teams[t])),
        );
      } else {
        if (rows.status === 401) assert.equal(rows.data, null);
        else {
          assert.equal(rows.status, 200);
          assert.deepEqual(rows.data, []);
        }
      }
    }
    if (!active) {
      for (const t of selected) {
        await request(t, "/api/projects", [401, 403]);
        if (updates) await request(t, "/api/projects?updated_since=review", [401,403]);
        if (catchup) await request(t, "/api/projects?quote_review=all", [401, 403]);
        if (catchup) await request(t, "/api/projects?quote_award=different", [401, 403]);
        if (files) await request(t, "/api/workspace/file", [401, 403]);
        if (expiry || catchup) {
          await request(t, worklistPath, [401, 403]);
          await request(t, "/mcp", [401, 403], worklistRpc);
          await request(t, "/mcp", [401, 403], directoryRpc);
          await request(t, "/mcp", [401, 403], identityRpc);
          await request(t, "/mcp", [401, 403], briefRpc(t));
          await request(t, "/mcp", [401, 403], taskRpc(t));
          await request(t, "/mcp", [401, 403], detailRpc);
          for (const path of [
            "/api/projects/42",
            "/api/workspace/access",
            "/api/workspace/notes/42",
            "/api/workspace/research",
            "/mcp",
          ])
            await request(t, path, [401, 403]);
        }
      }
      return;
    }
    const denied = i === 2 ? null : 1 - i;
    await request(denied, "/api/projects", 403);
    if (catchup) await request(denied, "/api/projects?quote_review=all", 403);
    if (catchup) await request(denied, "/api/projects?quote_award=different", 403);
    if (catchup) {
      await request(denied, worklistPath, 403);
      await request(denied, "/mcp", 403, worklistRpc);
      await request(denied, "/mcp", 403, directoryRpc);
      await request(denied, "/mcp", 403, identityRpc);
      await request(denied, "/mcp", 403, briefRpc(denied ?? 0));
      await request(denied, "/mcp", 403, taskRpc(denied ?? 0));
    }
    await request(denied, "/mcp", 403);
    await request(denied, "/mcp", 403, detailRpc);
    await request(denied, "/api/projects/42", 403);
    if (files) await request(denied, "/api/workspace/file", 403);
    for (const t of selected) {
      if (expiry)
        assert.equal((await request(t, "/api/projects/42")).Name, names[t]);
      if (files) {
        const file = await request(t, "/api/workspace/file");
        assert.deepEqual(file, {
          text: ["Synthetic alpha", "Synthetic beta"][t],
        });
      }
      const feed = await request(t, "/api/projects");
      assert.equal(feed.workspace, teams[t]);
      assert.equal(feed.role, i === 2 ? "viewer" : "admin");
      const access = await request(t, "/api/workspace/access");
      const profile=checkProfile(feed,access,t,profiles);
      if (buyers) {
        if (candidateBase) await agentConversation(candidateBase,session.access_token,teams[t],t,feed.role,undefined,revision);
        await checkBuyerSearch(t, feed, request,revision);
        continue;
      }
      assert.equal(feed.projects.length, 1);
      assert.equal(feed.projects[0].Name, names[t]);
      assert.equal(feed.projects[0].Contact.label, labels[t]);
      if (catchup) {
        const receipt = feed.lastImport;
        const changed = updates && t===1;
        assert.equal(receipt.added, changed ? 0 : 1);
        assert.equal(receipt.changed, changed ? 1 : 0);
        assert.equal(receipt.importedAt, changed ? feed.projects[0].LastChangedAt : feed.projects[0].FirstSeenAt);
        assert.equal(access.capturedAt, receipt.capturedAt);
        assert.equal(access.reviewedThrough, receipt.reviewedThrough);
        const identity = await request(t, "/mcp", 200, identityRpc);
        assert.deepEqual(JSON.parse(identity.result.content[0].text), {
          workspace_id:teams[t], role:feed.role, staging_revision:revision, supports_partial_discovery:true,
          ...(profile && {workspace_morning:profile.morning,workspace_focus:profile.focus}),
          workspace_name:t ? "Birch Roofing (synthetic)" : "Alder Finishes (synthetic)",
        });
        for(const wrong of [briefRpc(1-t),taskRpc(1-t)]) {
          const failure = (await request(t,"/mcp",200,wrong)).result;
          assert.equal(failure.isError,true);
          assert.match(failure.content[0].text,/Workspace changed/);
          assert.doesNotMatch(failure.content[0].text,/Alder|Birch/);
        }
        const briefing = await request(t, "/mcp", 200, briefRpc(t));
        assert.ok(!briefing.result.isError);
        const text = briefing.result.content[0].text;
        assert.ok(!text.includes(names[1-t]));
        assert.doesNotMatch(text, /@|gmail_message_id|Alder review|Birch review/i);
        const brief = JSON.parse(text);
        assert.equal(brief.staging_revision,revision);
        const stale = JSON.parse(briefRpc(t));
        stale.params.arguments.expected_revision=(revision[0]==='a'?'b':'a').repeat(40);
        const rejected=(await request(t,"/mcp",200,JSON.stringify(stale))).result;
        assert.equal(rejected.isError,true);
        assert.match(rejected.content[0].text,/release changed/);
        assert.doesNotMatch(rejected.content[0].text,/Alder|Birch/);
        assert.equal(brief.workspace_id,teams[t]);
        assert.equal(brief.new_since, i === 2 ? "7" : "review");
        assert.equal(brief.captured_at, receipt.capturedAt);
        assert.match(brief.task_context_digest,/^[a-f0-9]{64}$/);
        if(updates){
          const args={expected_workspace_id:teams[t],expected_revision:revision,updated_since:'review'};
          if (i!==2) {
            args.discovery_digest=brief.updated_since_review.search_projects.discovery_digest;
            args.task_context_digest=brief.task_context_digest;
            assert.match(args.discovery_digest,/^[a-f0-9]{64}$/);
          }
          const api=await request(t,'/api/projects?updated_since=review',i===2 ? 503 : 200);
          const check=JSON.parse(worklistRpc);
          check.params.arguments=args;
          const rpc=(await request(t,'/mcp',200,JSON.stringify(check))).result;
          if(i===2){
            assert.equal(brief.updated_since_review,undefined);
            assert.equal(rpc.isError,true);
          } else {
            const expected=changed ? [[names[t],receipt.importedAt]] : [];
            assert.equal(brief.new_projects.total,1-t);
            assert.equal(brief.updated_since_review.total,t);
            assert.deepEqual(brief.updated_since_review.search_projects,args);
            assert.deepEqual(brief.updated_since_review.examples.map(p=>[p.project,p.last_changed_at]),expected);
            assert.deepEqual(api.projects.map(p=>[p.Name,p.LastChangedAt]),expected);
            assert.deepEqual(JSON.parse(rpc.content[0].text).projects.map(p=>[p.project_name,p.last_changed_at]),expected);
          }
        }
        if (i !== 2) assert.equal(brief.new_without_contact.total, 1-t);
        assert.equal(brief.contacted.total, t);
        assert.equal(brief.sitefinder_reviews_due.total, t);
        assert.equal(brief.daily_review.total, t);
        const daily = brief.daily_review.search_projects;
        assert.match(daily.daily_review_digest,/^[a-f0-9]{64}$/);
        assert.deepEqual(daily,{expected_workspace_id:teams[t],expected_revision:revision,daily_review:worklist.action_due_by,
          daily_review_digest:daily.daily_review_digest,task_context_digest:brief.task_context_digest});
        const fromApi = await request(t,'/api/projects?daily_review='+daily.daily_review);
        assert.deepEqual(fromApi.projects.map(p=>p.Name),t ? [names[t]] : []);
        for (const offset of [0,1]) {
          const page = JSON.parse(rpc);
          page.params.arguments = {...daily,offset,limit:1};
          const response = await request(t,'/mcp',200,JSON.stringify(page));
          assert.ok(!response.result.isError);
          const data = JSON.parse(response.result.content[0].text);
          assert.equal(data.total_matches,t);
          assert.equal(data.daily_review_digest,daily.daily_review_digest);
          assert.equal(data.task_context_digest,brief.task_context_digest);
          assert.deepEqual(data.projects.map(p=>[p.project_name,p.daily_review]),
            fromApi.projects.slice(offset,offset+1).map(p=>[p.Name,p.DailyReview]));
        }
        assert.deepEqual(brief.daily_review.examples.map(row=>[row.project,row.reasons.map(r=>r.label)]),
          t ? [[names[t],['Team action']]] : []);
        assert.equal(brief.quotes_due.total, 0);
        assert.equal(brief.quotes_undated.total, t);
        assert.deepEqual(brief.buyer_checks.examples.map(p=>p.project), [names[t]]);
        if (t) assert.equal(brief.buyer_checks.examples[0].buyer_check, "recheck");
        const linked = await request(t,"/mcp",200,taskRpc(t));
        const context = JSON.parse(linked.result.content[0].text);
        assert.equal(context.workspace_id,teams[t]);
        assert.deepEqual(Object.keys(context.call_preparation_by_site),['42']);
        assert.deepEqual(Object.keys(context.conversation_lookup_by_site),['42']);
        const lookup=context.conversation_lookup_by_site['42'];
        assert.equal(lookup.reference,'CCS 42');
        assert.equal(lookup.thread_verified,false);
        assert.deepEqual(Object.keys(context.other_jobs_by_site),['42']);
        const others=context.other_jobs_by_site['42'];
        if (context.results[0].main_contractor_id === null) assert.equal(others,null);
        else {
          assert.equal(others.total,0);
          assert.deepEqual(others.search_all_including_current,{
            task_context_digest:context.task_context_digest,
            expected_workspace_id:teams[t],expected_revision:revision,main_contractor_id:context.results[0].main_contractor_id,
          });
        }
        const preparation = context.call_preparation_by_site['42'];
        assert.equal(preparation.external_history, 'not_checked');
        assert.match(preparation.team_questions[0],t ? /different bidder/ : /another tender round/);
        assert.doesNotMatch(preparation.team_questions.join(' '),/Alder|Birch|Fenbrook|Hillmere|@/);
        assert.equal(preparation.checks.some(reason=>reason.includes('bidder')),t===1);
        checkTaskRows(feed,brief,context);
        assert.equal(context.results[0].priced_for, t ? "Hillmere Projects" : null);
        assert.equal(context.results[0].awarded_to, t ? "Fenbrook Build" : null);
        const query = JSON.parse(rpc);
        const item = feed.projects[0].Package;
        assert.deepEqual(feed.projects[0].Contact.quoteReview,
          t ? {source:"package",at:null} : undefined);
        await request(t, "/api/projects?quote_review=invalid",400);
        await request(t, "/api/projects?quote_review=all&quote_review=due",400);
        for (const quote_review of ["all","due","overdue","today","upcoming","undated"]) {
          const included = t && ["all","undated"].includes(quote_review);
          const list = await request(t,"/api/projects?quote_review="+quote_review);
          assert.deepEqual(list.projects.map(p=>p.Name), included ? [names[t]] : []);
          assert.equal(list.total,list.projects.length);
          query.params.arguments = {quote_review};
          const response = await request(t,"/mcp",200,JSON.stringify(query));
          const rows = JSON.parse(response.result.content[0].text).projects;
          assert.deepEqual(rows.map(p => [p.project_name,p.quote_review.source,
            p.quote_review.team_date,p.quote_review.timing,p.package_evidence.priced_for]),
            included ? [[names[t],"package",null,"No date","Hillmere Projects"]] : []);
        }
        const stage = ["tender","live"][t];
        const start = ["unknown","2027-Q2"][t];
        assert.equal(item.trade, ["Decorating","Roofing"][t]);
        assert.equal(item.check_contractor, t === 1);
        assert.equal(item.awarded_to, t ? "Fenbrook Build" : null);
        assert.equal(item.priced_for, t ? "Hillmere Projects" : null);
        assert.equal(item.trade_start_quarter, t ? start : null);
        const detail = await request(t,"/api/projects/42");
        assert.deepEqual(detail.Package,item);
        assert.deepEqual(detail.Contact,feed.projects[0].Contact);
        assert.equal(detail.Name,names[t]);
        for (const field of ["Client","ClientId","MainContractor","MainContractorId","LaId",
          "SiteStartDate","SiteEndDate","FirstSeenAt","DiscoveredAfterBaseline","SiteDetailsCheckedAt"])
          assert.equal(detail[field],feed.projects[0][field],field);
        const directory = await request(t,"/mcp",200,directoryRpc);
        const firms = JSON.parse(directory.result.content[0].text);
        assert.deepEqual(firms.contractors,[{
          contractor: t ? "Birch Roofing" : "Alder Finishes",
          main_contractor_id:null, name_match_only:true,
          active_projects:1, jobs_with_contact:t, buyer_checks:1,
          jobs_with_returned_price:t, jobs_still_pricing:0, jobs_needing_review:0,
          locations:[t ? "Leeds" : "London"],
        }]);
        await request(t,"/api/projects?trade_start_quarter=2027-Q5",400);
        await request(t,"/api/projects?buyer_research=invalid",400);
        await request(t,"/api/projects?quote_award=lost",400);
        await request(t,"/api/projects?action_due_by=2027-02-29",400);
        // register-history.sql: Birch alone has a dated team action,
        // distinct from its undated package quote. No other job exists.
        const next = feed.projects[0].Contact.next;
        if (t === 1) {
          assert.equal(next.label,"Team action");
          assert.ok(Date.parse(next.at) < Date.now());
        } else assert.equal(next,undefined);
        await request(t,"/api/projects?quote_award=different&quote_award=same",400);
        for (const [args,match] of [
          [{action_due_by:worklist.action_due_by},t===1],
          [{action_due_by:"2000-01-01"},false],
          [{related_activity:true},false],
          [worklist,false],
          [{quote_award:"different",quote_review:"undated"},t===1],
          [{quote_award:"same"},false],
          [{buyer_research:"needs_check"},true],
          [{buyer_research:"recheck"},t === 1],
          [{buyer_research:"recorded"},false],
          [{main_contract_stage:stage,trade_start_quarter:start},true],
          [{main_contract_stage:"check"},t === 1],
          [{trade_start_quarter:["2027-Q2","unknown"][t]},false],
        ]) {
          const subset = await request(t,"/api/projects?" + new URLSearchParams(args));
          assert.deepEqual(subset.projects.map(p => p.Package),match ? [item] : []);
          query.params.arguments = args;
          const result = await request(t,"/mcp",200,JSON.stringify(query));
          const rows = JSON.parse(result.result.content[0].text).projects;
          assert.deepEqual(rows.map(p => p.package_evidence),match ? [item] : []);
          if(args.quote_award)assert.deepEqual(rows.map(p=>p.quote_review.award_comparison),
            match ? [args.quote_award] : []);
        }
        // The two hosted sites have no confirmed programme dates.
        assert.equal(feed.projects[0].SiteEndDate, null);
        for (const quarter of ["unknown", "2027-Q1"]) {
          const subset = await request(t, "/api/projects?site_finish_quarter=" + quarter);
          assert.deepEqual(subset.projects.map(p => p.Name), quarter === "unknown" ? [names[t]] : []);
          query.params.arguments = { site_finish_quarter: quarter };
          const result = await request(t, "/mcp", 200, JSON.stringify(query));
          const rows = JSON.parse(result.result.content[0].text).projects;
          assert.deepEqual(rows.map(p => [p.project_name, p.site_finish_quarter]),
            quarter === "unknown" ? [[names[t], null]] : []);
        }
        for (const args of [{}, { contact: "new_uncontacted" }, { contact: "new_uncontacted", new_since: "review" }]) {
          query.params.arguments = {
            buyer_research: "all",
            ...args,
          };
          const response = await request(t, "/mcp", 200, JSON.stringify(query));
          const shortlist = "/api/projects?" + new URLSearchParams(query.params.arguments);
          if (args.new_since && i === 2) {
            assert.equal(response.result.isError, true);
            await request(t,shortlist,503);
            continue;
          }
          const buyers = JSON.parse(response.result.content[0].text);
          const expected = args.contact && t === 1 ? [] : [names[t]];
          assert.deepEqual((await request(t,shortlist)).projects.map(p=>p.Name),expected);
          assert.equal(buyers.total_matches, expected.length);
          assert.deepEqual(buyers.projects.map((p) => p.project_name), expected);
          assert.ok(buyers.projects.every((p) => t ? p.buyer_research === "recheck" :
            ["possible", "other", "missing"].includes(p.buyer_research)));
        }
        query.params.arguments = { new_since: "review" };
        const reply = await request(t, "/mcp", 200, JSON.stringify(query));
        if (i === 2) {
          assert.equal(receipt.reviewedThrough, undefined);
          assert.equal(reply.result.isError, true);
        } else {
          assert.ok(Number.isFinite(Date.parse(receipt.reviewedThrough)));
          assert.equal(receipt.reviewedThrough === feed.projects[0].FirstSeenAt, t === 1);
          const report = JSON.parse(reply.result.content[0].text);
          assert.equal(report.total_matches, t === 0 ? 1 : 0);
          assert.deepEqual(
            report.projects.map((p) => p.project_name),
            t === 0 ? [names[t]] : [],
          );
        }
      }
      const note = await request(t, "/api/workspace/notes/42");
      assert.deepEqual(note, {
        note: ["Alder review", "Birch review"][t],
        canEdit: false,
      });
      const research = await request(t, "/api/workspace/research");
      assert.equal(research.canReview, false);
      assert.ok(
        research.results.length &&
          research.results.every(
            (c) => c.domain === ["alder.test", "birch.test"][t],
          ),
      );
      const message = await request(t, "/mcp");
      const result = JSON.parse(message.result.content[0].text);
      assert.deepEqual(
        result.projects.map((p) => [p.project_name, p.project_contact_history]),
        [[names[t], labels[t]]],
      );
      if (catchup) {
        const lookup=JSON.parse(detailRpc);
        lookup.params.arguments.expected_workspace_id=teams[t];
        lookup.params.arguments.expected_revision=revision;
        const reply = await request(t,"/mcp",200,JSON.stringify(lookup));
        const detail = JSON.parse(reply.result.content[0].text);
        const listed = result.projects[0];
        assert.equal(detail.workspace_id,teams[t]);
        assert.equal(result.workspace_id,teams[t]);
        assert.equal(detail.site_id, "42");
        assert.equal(detail.package_hold, t ? "Check the winning contractor and buyer before drafting." : null);
        assert.equal(detail.quote_review?.award_comparison, t ? "different" : undefined);
        assert.equal(detail.contact_logged, t === 1);
        assert.equal(detail.outreach_pending,false);
        for (const field of ["project_name","buyer_research","package_hold","quote_review","outreach_pending",
          "project_contact_history","last_contact","next_action","package_evidence"]) {
          assert.deepEqual(detail[field], listed[field], field);
        }
      }
      console.log(
        "PASS " + target + ":",
        feed.role,
        names[t],
        labels[t],
        research.results.length,
        "research rows, notes and MCP",
      );
    }
  };
  const login = async (i) => {
    const db = client();
    const { data, error } = await db.auth.signInWithPassword(accounts[i]);
    assert.ok(!error && data.session);
    return { db, original: data.session, current: data.session, i };
  };
  const logout = async ({ db }) =>
    assert.ok(!(await db.auth.signOut({ scope: "local" })).error);
  if (expiry) return timedVisit({ login, probe, verify, logout });
  for (const i of accounts.keys()) {
    const actor = await login(i);
    try {
      if (sdk) {
        assert.ok(!candidateBase && catchup && files && !buyers && !updates && target==="Render");
        for(const t of i===2?[0,1]:[i]){
          await verify();
          await stagingConversation(actor.current.access_token,teams[t],t,i===2?"viewer":"admin",revision,profiles);
        }
      } else await probe(i, actor.current, true);
    } finally {
      await logout(actor);
    }
    await probe(i, actor.current, false);
  }
  if(sdk)await verify();
}
