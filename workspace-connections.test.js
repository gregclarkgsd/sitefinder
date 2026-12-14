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

for (const n of [1, 2]) {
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
