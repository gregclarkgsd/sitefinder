import { test } from "node:test";
import assert from "node:assert/strict";
import { sandboxConnections } from "./workspace-connections.js";

// Only injected transports. No HTTP, real credentials or external accounts.
const stage = "https://ezkqrrufvstfvbtrdjao.supabase.co";
const team = n => "20000000-0000-4000-8000-00000000000" + n;
const uuid = n => "50000000-0000-4000-8000-00000000000" + n;
const clientId = uuid(3);
const config = {
  attioApp: { clientId, clientSecret: "synthetic-client-secret" },
  [team(1)]: { attio: { workspace: uuid(1) } },
  [team(2)]: { attio: { workspace: uuid(2) } },
};
const allowed = async () => true;
const start = Date.UTC(2026, 0, 1);
const expiry = start + 10_000;

test("An administrator-configured grant reports only its own known lifetime", async t=>{
  t.mock.timers.enable({apis:["Date"],now:start});
  let reads=0;
  const accounts={
    [team(1)]:{attio:{workspace:uuid(1),tokenId:uuid(4),token:"synthetic-first-token"}},
    [team(2)]:{attio:{workspace:uuid(2),tokenId:uuid(5),token:"synthetic-second-token"}},
  };
  const connections=sandboxConnections(stage,accounts,async url=>{
    assert.equal(new URL(url).pathname,"/v2/self");
    reads++;
    return Response.json({active:true,token_type:"Bearer",iss:"attio.com",token_level:"workspace",
      workspace_id:uuid(1),client_id:uuid(4),aud:uuid(4),exp:expiry/1000,scope:"record_permission:read"});
  });
  const verify=()=>connections.verify(team(1),"attio","session",allowed);
  const remaining=()=>connections.configuredRemaining(team(1),"attio");
  assert.equal(remaining(),undefined);
  assert.deepEqual(connections.available(team(1),"session"),["attio"]);
  assert.equal((await verify()).verified,true);
  assert.equal(remaining(),10000);
  assert.equal(connections.configuredRemaining(team(2),"attio"),undefined);
  assert.equal(connections.configuredRemaining(team(1),"gmail"),undefined);
  assert.equal(connections.configuredRemaining(team(1),"invalid"),undefined);
  t.mock.timers.setTime(expiry);
  assert.equal(remaining(),0);
  assert.deepEqual(connections.available(team(1),"session"),[]);
  assert.deepEqual(connections.available(team(2),"session"),["attio"]);
  assert.equal(await verify(),null);
  assert.equal(reads,1);
});

const google = {clientId:"fixture.apps.googleusercontent.com",clientSecret:"synthetic-google-client-secret"};
const mailbox = n => ({subject:"123456"+n,address:"team"+n+"@example.test"});
test("Provider secrets cannot be shared with public IDs, clients or other grants", async () => {
  const settings = {
    google,
    [team(1)]: {attio:{workspace:uuid(1),tokenId:uuid(4),token:"synthetic-attio-token"}},
    [team(2)]: {gmail:{...mailbox(2),refreshToken:"synthetic-google-refresh"}},
  };
  const start = input => sandboxConnections(stage,input,async()=>assert.fail("unexpected HTTP"));
  assert.ok(start(settings));
  for (const token of [uuid(1),uuid(4),team(2),google.clientId,google.clientSecret,
    settings[team(2)].gmail.refreshToken,mailbox(2).address]) {
    const input=structuredClone(settings);
    input[team(1)].attio.token=token;
    assert.throws(()=>start(input),/Sandbox verification unavailable/);
  }
  assert.throws(()=>start({...config,google:{...google,clientSecret:config.attioApp.clientSecret}}),
    /Sandbox verification unavailable/);
  const calls = [];
  const connections = sandboxConnections(stage, settings, async url => {
    calls.push(new URL(url).pathname);
    return Response.json({token_type:"Bearer", expires_in:300,
      access_token:settings[team(1)].attio.token,
      scope:"openid email https://www.googleapis.com/auth/gmail.metadata"});
  });
  assert.deepEqual(await connections.verify(team(2),"gmail","owner",allowed),
    {provider:"gmail",verified:false});
  assert.deepEqual(calls,["/token"]);
});

for (const n of [1,2]) {
  test("Grant "+n+": reject a provider credential from the other workspace before identity reads",async()=>{
    const other=3-n;
    const shared="synthetic-configured-refresh-"+other;
    const settings={...config,google,
      [team(other)]:{gmail:{...mailbox(other),refreshToken:shared}},
      [team(n)]:{...config[team(n)],gmail:mailbox(n)}};
    for (const [provider,access,refresh] of [
      ["attio",shared],["attio",google.clientSecret],["gmail",shared,"synthetic-refresh"],
      ["gmail","synthetic-access",shared],["gmail","synthetic-access","synthetic-access"],
    ]) {
      const calls=[];
      const connectors=sandboxConnections(stage,settings,async url=>{
        calls.push(new URL(url).pathname);
        return Response.json({token_type:"Bearer",expires_in:300,access_token:access,
          refresh_token:refresh,scope:"openid email https://www.googleapis.com/auth/gmail.metadata"});
      });
      const pairing=provider==="gmail"?connectors.pairing:connectors.attioPairing;
      const {url,cookie}=pairing.start(team(n),"owner","https://localhost");
      const state=new URL(url).searchParams.get("state");
      assert.ok(pairing.receive({state,code:"synthetic"},cookie));
      assert.equal(await pairing.finish(team(n),"owner",allowed),false);
      assert.deepEqual(calls,[provider==="gmail"?"/token":"/oauth/token"]);
      assert.deepEqual(connectors.available(team(n),"owner"),[]);
      assert.deepEqual(connectors.available(team(other),"other"),["gmail"]);
    }
  });
}

function fixture(n, onRead = () => {}, exp = expiry / 1000) {
  const calls = [];
  const connections = sandboxConnections(stage, config, async (url) => {
    const path = new URL(url).pathname;
    calls.push(path);
    const data = onRead(path);
    switch (path) {
      case "/oauth/token":
        return Response.json({ access_token: "synthetic-access-" + n });
      case "/v2/self":
        return Response.json({
          workspace_id: uuid(n), client_id: clientId, aud: clientId, exp: typeof exp === "function" ? exp() : exp,
          token_type: "Bearer", iss: "attio.com", token_level: "workspace",
          active: true, scope: "record_permission:read object_configuration:read",
        });
      case "/v2/objects/companies/records/query":
      case "/v2/objects/people/records/query":
        return Response.json({ data: data ?? [] });
      default:
        throw Error("Unexpected provider request");
    }
  });
  const pairing = connections.attioPairing;
  const id = team(n);
  const actor = "owner-" + n;
  const { url, cookie } = pairing.start(id, actor, "https://localhost");
  const state = new URL(url).searchParams.get("state");
  assert.equal(pairing.receive({ state, code: "synthetic" }, cookie), true);
  return {
    calls, connections, pairing, id, actor,
    finish: (check = allowed) => pairing.finish(id, actor, check),
    compare: (check = allowed) => connections.verify(id, "attio", actor, check, true),
  };
}

test("Concurrent pairings cannot borrow a pending grant; cancellation releases it",async()=>{
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  const calls=[];
  const connections=sandboxConnections(stage,config,async url=>{
    const path=new URL(url).pathname;
    calls.push(path);
    if(path==="/oauth/token") return Response.json({access_token:"synthetic-shared-token"});
    if(path!=="/v2/self") throw Error("Unexpected operation");
    entered.resolve();
    await resume.promise;
    return Response.json({workspace_id:uuid(2),client_id:clientId,aud:clientId,exp:null,
      token_type:"Bearer",iss:"attio.com",token_level:"workspace",active:true,scope:"record_permission:read"});
  });
  const p=connections.attioPairing;
  const begin=n=>{
    const {url,cookie}=p.start(team(n),"owner"+n,"https://localhost");
    assert.ok(p.receive({state:new URL(url).searchParams.get("state"),code:"fiction"},cookie));
    return p.finish(team(n),"owner"+n,allowed);
  };
  const first=begin(1);
  await entered.promise;
  try {
    assert.equal(await begin(2),false);
    assert.deepEqual(calls,["/oauth/token","/v2/self","/oauth/token"]);
    connections.releaseSession("owner1");
  } finally {
    resume.resolve();
  }
  assert.equal(await first,false);
  assert.equal(await begin(2),true);
  assert.equal(await begin(1),false);
  assert.equal(p.disconnect(team(2),"owner2"),true);
  assert.equal(await begin(2),true);
  connections.releaseSession("owner2");
});

function records(n) {
  const companyId = "abc00000-0000-4000-8000-000000000004";
  return {
    companies: [{
      id: { workspace_id: uuid(n), record_id: companyId },
      values: { domains: [{ domain: "example.test", active_until: null }] },
    }],
    people: [{
      id: { workspace_id: uuid(n), record_id: uuid(5) },
      values: {
        email_addresses: [{ email_address: "same@example.test", active_until: null }],
        company: [{
          target_object: "companies", active_until: null,
          target_record_id: n === 1 ? companyId.toUpperCase() : uuid(6),
        }],
      },
    }],
  };
}

function mailFixture(n, lifetime, configured = false) {
  const id = team(n), actor = "owner-" + n;
  const token = "synthetic-refresh-" + n;
  const mailbox = i => ({ subject: "123456" + i, address: "team" + i + "@example.test" });
  const config = {
    [team(1)]: { gmail: mailbox(1) }, [team(2)]: { gmail: mailbox(2) },
    google: { clientId: "fixture.apps.googleusercontent.com", clientSecret: "synthetic-client-secret" },
  };
  if (configured) config[id].gmail.refreshToken = token;
  const calls = [];
  const connections = sandboxConnections(stage, config, async url => {
    const path = new URL(url).pathname;
    calls.push(path);
    const { subject: sub, address: email } = mailbox(n);
    if (path === "/token") return Response.json({
      token_type: "Bearer", access_token: "synthetic-access-" + n, expires_in: 60,
      refresh_token: token, refresh_token_expires_in: lifetime(),
      scope: "openid email https://www.googleapis.com/auth/gmail.metadata",
    });
    if (path === "/v1/userinfo") return Response.json({ sub, email, email_verified: true });
    if (path === "/gmail/v1/users/me/profile") return Response.json({ emailAddress: email });
    throw Error("Unexpected provider request");
  });
  const { pairing } = connections;
  if (!configured) {
    const { url, cookie } = pairing.start(id, actor, "https://localhost");
    const state = new URL(url).searchParams.get("state");
    assert.equal(pairing.receive({ state, code: "synthetic" }, cookie), true);
  }
  return {
    calls, available: () => connections.available(id, actor),
    finish: (check = allowed) => pairing.finish(id, actor, check),
    verify: (check = allowed) => connections.verify(id, "gmail", actor, check),
    remaining: () => pairing.remainingMs(id, actor),
  };
}

for (const n of [1, 2]) {
  test("Gmail " + n + ": retain earliest refresh deadline across checks", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const limits = [120, undefined, 10, 600];
    const f = mailFixture(n, () => limits.shift());
    assert.equal(await f.finish(), true);
    assert.equal(f.remaining(), 120_000);
    assert.equal((await f.verify()).remainingMs, 10_000);
    assert.equal((await f.verify()).remainingMs, 10_000);
    t.mock.timers.setTime(expiry);
    assert.deepEqual(f.available(), []);
    assert.equal(await f.verify(), null);
    assert.equal(f.calls.length, 12);
  });

  test("Gmail " + n + ": expiry during membership check prevents next profile read", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = mailFixture(n, () => 10);
    assert.equal(await f.finish(async () => {
      if (f.calls.at(-1) === "/v1/userinfo") t.mock.timers.setTime(expiry);
      return true;
    }), false);
    assert.deepEqual(f.calls, ["/token", "/v1/userinfo"]);
    assert.deepEqual(f.available(), []);
  });

  test("Gmail " + n + ": an expired identity check is not proof, but the grant can refresh", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = mailFixture(n, () => undefined);
    assert.equal(await f.finish(), true);
    assert.equal(f.remaining(), 1_800_000);
    const stale = await f.verify(async () => {
      if (f.calls.length === 9) t.mock.timers.setTime(start + 60_000);
      return true;
    });
    assert.equal(stale.verified, false);
    assert.equal((await f.verify()).verified, true);
  });

  test("Gmail " + n + ": reject bad lifetimes; respect configured mailbox expiry", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    for (const value of [0, -1, null, "60", 2.5, Number.MAX_SAFE_INTEGER]) {
      const f = mailFixture(n, () => value);
      assert.equal(await f.finish(), false);
      assert.deepEqual(f.calls, ["/token"]);
    }
    const f = mailFixture(n, () => 10, true);
    assert.equal((await f.verify()).verified, true);
    t.mock.timers.setTime(expiry);
    assert.deepEqual(f.available(), []);
    assert.equal(await f.verify(), null);
    assert.equal(f.calls.length, 3);
    const limits = [120, undefined, 0];
    const paired = mailFixture(n, () => limits.shift());
    assert.equal(await paired.finish(), true);
    assert.equal((await paired.verify()).verified, false);
    assert.deepEqual(paired.available(), []);
    assert.equal(await paired.verify(), null);
    assert.equal(paired.calls.length, 7);
  });

  test("Attio " + n + ": same email, independent employer evidence", async () => {
    const rows = records(n);
    const f = fixture(n, path => rows[path.split("/")[3]], null);
    assert.equal(await f.finish(), true);
    const result = await f.compare();
    assert.equal(result.verified, true);
    assert.deepEqual(result.comparison, {
      company: "exact", person: "exact", employer: n === 1 ? "linked" : "conflict",
    });
    const failed = { provider: "attio", verified: false };
    const person = rows.people[0];
    const ref = person.values.company[0];
    ref.target_record_id = [ref.target_record_id];
    assert.deepEqual(await f.compare(), failed);
    ref.target_record_id = ref.target_record_id[0];
    person.id.record_id = [person.id.record_id];
    assert.deepEqual(await f.compare(), failed);
    f.connections.releaseSession(f.actor);
  });

  test("Attio " + n + ": stop before people on invalid company identity", async () => {
    const rows = records(n);
    const f = fixture(n, path => rows[path.split("/")[3]], null);
    assert.equal(await f.finish(), true);
    const company = rows.companies[0];
    const id = company.id.record_id;
    const duplicate = structuredClone(company);
    duplicate.id.record_id = id.toUpperCase();
    for (const companies of [
      [company, duplicate],
      [{ ...company, id: { workspace_id: uuid(n), record_id: [id] } }],
      [{ ...company, id: { workspace_id: uuid(3 - n), record_id: id } }],
    ]) {
      rows.companies = companies;
      assert.deepEqual(await f.compare(), { provider: "attio", verified: false });
      assert.equal(f.calls.at(-1), "/v2/objects/companies/records/query");
    }
    f.connections.releaseSession(f.actor);
  });

  test("Attio " + n + ": consent cannot outlive the provider grant", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = fixture(n);
    assert.equal(await f.finish(), true);
    assert.equal(f.pairing.remainingMs(f.id, f.actor), expiry - start);
    assert.equal(f.pairing.remainingMs(f.id, "other"), undefined);
    t.mock.timers.setTime(expiry);
    assert.deepEqual(f.connections.available(f.id, f.actor), []);
    assert.equal(f.pairing.status(f.id, f.actor), "ready");
  });

  test("Attio " + n + ": a shorter identity deadline survives subsequent reads", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    let until = null;
    const f = fixture(n, undefined, () => until);
    assert.equal(await f.finish(), true);
    until = expiry / 1000;
    const check = await f.connections.verify(f.id, "attio", f.actor, allowed);
    assert.equal(check.verified, true);
    assert.equal(f.pairing.remainingMs(f.id, f.actor), 10000);
    assert.equal(check.remainingMs, 10000);
    until = null;
    t.mock.timers.setTime(start + 2000);
    assert.equal((await f.compare()).remainingMs, 8000);
    const count = f.calls.length;
    t.mock.timers.setTime(expiry);
    assert.equal(await f.compare(), null);
    assert.equal(f.calls.length, count);
    assert.deepEqual(f.connections.available(f.id, f.actor), []);
  });

  test("Attio " + n + ": expiry during people lookup discards the result", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = fixture(n, path => {
      if (path.includes("/people/")) t.mock.timers.setTime(expiry);
    });
    assert.equal(await f.finish(), true);
    assert.deepEqual(await f.compare(), { provider: "attio", verified: false });
    assert.equal(f.calls.at(-1), "/v2/objects/people/records/query");
  });

  for (const event of ["expiry", "disconnect", "revocation", "outage"]) {
    test("Attio " + n + ": " + event + " during final comparison check", async t => {
      t.mock.timers.enable({ apis: ["Date"], now: start });
      const f = fixture(n);
      assert.equal(await f.finish(), true);
      let rePair;
      const result = f.compare(async () => {
        if (!f.calls.at(-1)?.includes("/people/")) return true;
        if (event === "outage") throw Error("membership unavailable");
        if (event === "expiry") t.mock.timers.setTime(expiry);
        if (event === "disconnect") {
          f.pairing.disconnect(f.id, f.actor);
          rePair = f.pairing.start(f.id, f.actor, "https://localhost");
        }
        return event !== "revocation";
      });
      if (event === "outage") await assert.rejects(result, /membership unavailable/);
      else if (event === "revocation") assert.equal(await result, false);
      else {
        assert.deepEqual(await result, { provider: "attio", verified: false });
        assert.equal(rePair, undefined);
        assert.ok(f.pairing.start(f.id, f.actor, "https://localhost"));
      }
      f.connections.releaseSession(f.actor);
    });
  }

  test("Attio " + n + ": expired during final membership check never pairs", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = fixture(n);
    assert.equal(await f.finish(async () => {
      if (f.calls.at(-1) === "/v2/self") t.mock.timers.setTime(expiry);
      return true;
    }), false);
    assert.deepEqual(f.connections.available(f.id, f.actor), []);
  });

  test("Attio " + n + ": no provider expiry still respects owner and local cap", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const f = fixture(n, undefined, null);
    assert.equal(await f.finish(), true);
    assert.equal(f.pairing.remainingMs(f.id, f.actor), 30 * 60_000);
    assert.equal(await f.connections.verify(f.id, "attio", "other", allowed, true), null);
    assert.deepEqual(f.calls, ["/oauth/token", "/v2/self"]);
    assert.deepEqual((await f.compare()).comparison, {
      company: "none", person: "none", employer: "unknown",
    });
    f.connections.releaseSession(f.actor);
    assert.equal(await f.compare(), null);
  });

  test("Gmail " + n + ": identity only; reject the other test mailbox", async () => {
    const account = i => ({
      gmail: {
        subject: "123456" + i, address: "team" + i + "@example.test",
        refreshToken: "synthetic-refresh-" + i,
      },
    });
    let profile = n;
    const calls = [];
    const connections = sandboxConnections(stage, {
      [team(1)]: account(1), [team(2)]: account(2),
      google: { clientId: "fixture.apps.googleusercontent.com", clientSecret: "synthetic-client-secret" },
    }, async (url, opts) => {
      const path = new URL(url).pathname;
      calls.push(path);
      const { subject: sub, address: email, refreshToken } = account(n).gmail;
      if (path === "/token" && opts.body.get("refresh_token") === refreshToken)
        return Response.json({
          token_type: "Bearer", access_token: "synthetic-access-" + n, expires_in: 3600,
          scope: "openid email https://www.googleapis.com/auth/gmail.metadata",
        });
      if (path === "/v1/userinfo") return Response.json({ sub, email, email_verified: true });
      if (path === "/gmail/v1/users/me/profile")
        return Response.json({ emailAddress: account(profile).gmail.address });
      throw Error("Unexpected provider request");
    });
    const verify = () => connections.verify(team(n), "gmail", "owner-" + n, allowed);
    assert.equal((await verify()).verified, true);
    profile = 3 - n;
    assert.deepEqual(await verify(), { provider: "gmail", verified: false });
    const expected = ["/token", "/v1/userinfo", "/gmail/v1/users/me/profile"];
    assert.deepEqual(calls, [...expected, ...expected]);
    profile = n;
    const afterProfile = async () => calls.length < 3 * expected.length;
    assert.equal(await connections.verify(team(n), "gmail", "owner-" + n, afterProfile), false);
    assert.equal((await verify()).verified, true);
  });
}
