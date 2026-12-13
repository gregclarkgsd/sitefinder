// Authenticated smoke run against the dedicated read-only Render service.
// No arbitrary origin, saved session, provider access, writes or operator key.
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { stageURL } from "./prepare.mjs";

export const base = "https://sitefinder-workspace-staging.onrender.com";
const staging = stageURL("ezkqrrufvstfvbtrdjao");
const get = (path, init = {}) =>
  fetch(base + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(75000),
  });

export async function verifyTarget({ url, key, revision, files = false }) {
  assert.equal(url, staging);
  assert.match(revision, /^[a-f0-9]{40}$/);
  const status = await (await get("/health")).json();
  assert.deepEqual(status, {
    ok: true,
    mode: "workspace",
    workspaceUI: "ready",
    markerCacheStatus: "disabled",
    stagingRevision: revision,
  });
  const config = await (await get("/workspace/config")).json();
  assert.ok(
    config.url === staging &&
      config.key === key &&
      config.stagingRevision === revision &&
      config.syntheticFile === files &&
      config.temporaryConnections === false,
  );
  assert.equal((await get("/api/projects")).status, 401);
  return config.stagingCatchup === true;
}

export async function visit({ url, key, accounts, teams, catchup = false, files = false }) {
  assert.equal(url, staging);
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
  for (const [i, login] of accounts.entries()) {
    const db = createClient(url, key, {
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
    const { data, error } = await db.auth.signInWithPassword(login);
    assert.ok(!error && data.session);
    const headers = { Authorization: "Bearer " + data.session.access_token };
    const request = async (t, path, status = 200, body = rpc) => {
      const h = { ...headers };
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
      assert.ok([status].flat().includes(response.status));
      if (status !== 200) return;
      if (!mcp) assert.match(response.headers.get("cache-control"), /no-store/);
      return response.json();
    };
    try {
      const denied = i === 2 ? null : 1 - i;
      await request(denied, "/api/projects", 403);
      await request(denied, "/mcp", 403);
      if (files) await request(denied, "/api/workspace/file", 403);
      for (const t of i === 2 ? [0, 1] : [i]) {
        if (files) {
          const file = await request(t, "/api/workspace/file");
          assert.deepEqual(file, {text: ["Synthetic alpha", "Synthetic beta"][t]});
        }
        const feed = await request(t, "/api/projects");
        assert.equal(feed.workspace, teams[t]);
        assert.equal(feed.role, i === 2 ? "viewer" : "admin");
        assert.equal(feed.projects.length, 1);
        assert.equal(feed.projects[0].Name, names[t]);
        assert.equal(feed.projects[0].Contact.label, labels[t]);
        if (catchup) {
          const receipt = feed.lastImport;
          assert.equal(receipt.added, 1);
          assert.equal(receipt.importedAt, feed.projects[0].FirstSeenAt);
          const access = await request(t, "/api/workspace/access");
          assert.equal(access.capturedAt, receipt.capturedAt);
          assert.equal(access.reviewedThrough, receipt.reviewedThrough);
          const query = JSON.parse(rpc);
          query.params.arguments = { new_since: "review" };
          const reply = await request(t, "/mcp", 200, JSON.stringify(query));
          if (i === 2) {
            assert.equal(receipt.reviewedThrough, undefined);
            assert.equal(reply.result.isError, true);
          } else {
            assert.ok(Number.isFinite(Date.parse(receipt.reviewedThrough)));
            assert.equal(receipt.reviewedThrough === receipt.importedAt, t === 1);
            const report = JSON.parse(reply.result.content[0].text);
            assert.equal(report.total_matches, t === 0 ? 1 : 0);
            assert.deepEqual(report.projects.map(p => p.project_name), t === 0 ? [names[t]] : []);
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
          result.projects.map((p) => [
            p.project_name,
            p.project_contact_history,
          ]),
          [[names[t], labels[t]]],
        );
        console.log(
          "PASS Render:",
          feed.role,
          names[t],
          labels[t],
          research.results.length,
          "research rows, notes and MCP",
        );
      }
    } finally {
      assert.ok(!(await db.auth.signOut({ scope: "local" })).error);
    }
    await request(i % 2, "/api/projects", [401, 403]);
    if (files) await request(i % 2, "/api/workspace/file", [401, 403]);
  }
}
