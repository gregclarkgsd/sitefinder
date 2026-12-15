# Try the workspace agent locally

These examples use the same fictional projects, trade packages, company
research and morning settings as the offline register. They run on Node
with the repository dependencies installed. No keys, network connection
or workspace login are required.

From the repository root run any of these commands.

```sh
node mcp/demo.js --check alder viewer
node mcp/demo.js --brief alder admin
node mcp/demo.js --brief birch viewer
node mcp/demo.js --tasks alder viewer
node mcp/demo.js --tasks birch viewer
```

| Selection | Fictional company | Demo workspace ID |
| --- | --- | --- |
| alder | Alder Finishes | de000000-0000-4000-8000-000000000001 |
| birch | Birch Roofing | de000000-0000-4000-8000-000000000002 |

Choose either `viewer` or `admin`. Both use the same eight read-only tools.
An administrator has a sample saved review. A viewer sees a seven-day
discovery window. Alder has an external task list that is unavailable
in the example. Birch works without a CRM. The same site number can
refer to a different fictional job in each workspace.

The `--tasks` examples check a fixed manual list in the private caller.
CCS 44 appears twice. Check its assignment before considering a follow-up.
CCS 51 is blocked in Alder and has no verified match in Birch. CCS 600
has no match in either workspace. The examples use fixed December 2026
dates, so the labels change with the team day. Never pass a real list
on the command line. See [manual checks](PREPARE-DAY.md#check-the-same-manual-list-in-a-private-agent).

In the offline register open **Morning brief** with the same team and
role. Compare the projects in each section. Check the quote recipient
and the award on Old Library, the pricing stage on New Wharf Studios
and the separate roofing start quarter on Civic Exchange. Decisions and
personal review changes in a browser tab stay there. Reopen the demo
for the initial state. Restart an agent after the UK day changes.

## Use an isolated MCP client

For an authorised local test client that supports stdio, use the Node
executable and the absolute path to `mcp/demo.js`, followed by
`--stdio`, a team and a role as separate arguments. For example, the
following process waits for a client speaking the MCP protocol.

```sh
node mcp/demo.js --stdio birch viewer
```

The process serves one fictional selection for its lifetime. It ignores
SiteFinder URL, token and workspace environment settings. Use a fresh
process for a different team. The server name is `sitefinder-offline-demo`.
Successful tool results include `offline_demo: true`. No customer,
mailbox, CRM or live agent account is connected. Keep demo output
separate from actual work.

Start with `get_workspace_context`. Check the ID above and the intended
role. Repeat that ID as `expected_workspace_id` on subsequent reads.
Try the following prompt in an already authorised test client.

> Using only the fictional Birch Roofing workspace as a viewer, show
> today's priorities in the team's preferred order. Check site 42,
> including the trade and contact history. Show which quote reviews need
> a team check. Keep missing CRM history explicit. Take no external action.

## Check an already authorised SDK connection

[checkWorkspaceAgent](../mcp/agent-readiness.js) is a point-in-time
diagnostic. Supply the expected workspace ID and role from the independent
connection mapping, the full approved staging revision when applicable,
and the expected mode. Do not use the server response to pick that
mapping. For example, a separately authorised staging caller can use

```js
const receipt = await checkWorkspaceAgent(client, {
  workspace_id: verifiedWorkspaceId,
  role: verifiedRole,
  staging_revision: approvedCommit,
  offline_demo: false,
});
```

It checks the server identity, tool list, read-only declarations and
workspace identity twice around the selection. It reads no project or
external task records. A missing tool, unexpected tool, incompatible
workspace field, role change or release mismatch stops the check.
A pass confers no permission. Continue to verify the role and release
with [the workspace session](../mcp/workspace-session.js) on subsequent
reads. Discard results on disconnect or drift. Actual client setup,
delegated sign-in, provider access and hosted verification remain separate.
