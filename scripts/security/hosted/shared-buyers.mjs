// Same assertions for the isolated stack and the pinned Render staging service.
import assert from "node:assert/strict";

const names = ["Alder Mill", "Birch Hall"];
export async function checkBuyerHistory(reader, active, selected, teams) {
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
              [teams[t], "45", null],
              [teams[t], "45", "joint-buyer-v1-" + (44 - t)],
            ])
            .sort()
        : [],
    );
  }
}

export async function checkBuyerSearch(t, feed, request) {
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
  for (const id of [held, fresh, "42"]) {
    const query = {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_project", arguments: { site_id: id } },
    };
    const detail = await request(t, "/api/projects/" + id);
    const reply = await request(t, "/mcp", 200, JSON.stringify(query));
    assert.doesNotMatch(JSON.stringify([detail, reply]), forbidden);
    const item = JSON.parse(reply.result.content[0].text);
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

// Only called from inside the network-disabled, disposable Docker stack.
export async function localBuyers({ base, client, accounts }) {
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
      await checkBuyerHistory(reader, true, selected, teams);
      if (i < 2) await request(1 - i, "/api/projects", 403);
      for (const t of selected) {
        const feed = await request(t, "/api/projects");
        assert.equal(feed.workspace, teams[t]);
        assert.equal(feed.role, i === 2 ? "viewer" : "admin");
        await checkBuyerSearch(t, feed, request);
      }
    } finally {
      assert.equal((await db.auth.signOut({ scope: "local" })).error, null);
    }
    await checkBuyerHistory(reader, false, selected, teams);
    for (const t of selected) await request(t, "/api/projects", [401, 403]);
  }
}
