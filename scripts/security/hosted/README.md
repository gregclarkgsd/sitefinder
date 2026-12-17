# Hosted isolation test (synthetic only)

From the repository root, Node 22. No project link, production snapshot,
provider connection, invitations, scheduled work or website deployment.
Never run the hosted steps in CI or against a project with real users.

## Fictional team verification

For a local rehearsal, build the standard workspace first. With the
existing local Docker images, run `node scripts/security/hosted/local-expiry.mjs --staging-profiles`
to exercise the launcher, API and agent client with profiles off and on.
Use `--staging-browser` instead for the four signed-in browser selections
with profiles on. The latter needs Playwright and a local Chromium browser.
These modes use disposable authentication, local database fixtures and
simulated file bytes. The revision is a placeholder. Neither verifies a
hosted deployment or natural expiry.

Only with separate approval for the specific hosted operation, append
`--profiles` last to its existing operator arguments when expecting
`synthetic-v1`. Supported operations include a pinned candidate, combined
Render UI walkthrough with catch-up and files, Render SDK with both flags,
viewer setup with files and revision-pinned reconnect checks. A candidate
still uses hosted accounts. This option selects the fixed profiles for a
local candidate or checks the expected mode on Render. It cannot configure
Render. Omit the option for default settings. Use the corresponding
revision's verifier when restoring an earlier release.

**14 December, 00:02 UTC.** Synthetic staging only:
[synthetic_finite_worker_dates](finite-worker-dates.sql), version
20261214000223 applied and validated. Do not replay. Both existing workers
were expired before and after. This rejects infinite timestamps, not an
arbitrarily long finite grant. Continue using only the 30-minute operator
window. The fresh overlay includes the same constraint. The isolated
`bash scripts/security/hosted/ci.sh` checks both forms and rebind/close.

**13 December, 23:21 UTC.** Staging only: applied
[synthetic_finite_account_dates](finite-account-dates.sql), version
20261213232126. Do not replay. The fresh schema already uses the new
definition. The local network-disabled `bash scripts/security/hosted/ci.sh`
recreates the old account check and exercises the guarded upgrade before
worker binding. Keep the previous body for comparison only; don't restore
an account rule that permits an unbounded confirmation date.

## Hosted agent client · isolated synthetic staging only

After the normal signed-in walkthrough and removal of shared-buyer test
rows, confirm the idle two-project, zero-lead baseline with no sessions,
active workers or open runs. With the same three synthetic password
rotation approvals, use the client matching the deployed release:

    node scripts/security/hosted/operator.mjs render <40-character-SHA> --catchup --files --sdk

This separate pass pins the Render origin and revision and uses the SDK's
Streamable HTTP transport, not a live Claude or ChatGPT account. It verifies
initialisation, read-only tool discovery, calls to all eight tools, workspace
and role on the two admin and two viewer selections, and denial following
logout. No real CRM, mailbox or directory connections. Confirm idle counts
independently at the end. Do not combine with the temporary buyer data,
browser, expiry, or changed-site exercises.

## Sign-in during a version change

After building the standard workspace, use
`node scripts/security/hosted/local-startup.mjs` with the local Playwright
and Chromium setup below. The browser intercepts all requests. Only a
loopback app supplies the scripts and settings. No account signs in.

On the dedicated staging host, the browser must match its loaded script
to `stagingEntry` from the current configuration before it displays the
form. A missing release, wrong project, pairing enabled or incomplete
profile configuration also stops startup. Reload after the release has
settled. Check the project, build and deployment if the warning persists.

The Render operator checks the entry path against the served HTML before
rotating synthetic accounts for a pinned deployment. Keep the separate
file checksum checks. A matching path alone cannot prove file contents.
Use the previous build's verifier when restoring an older revision that
lacks this field. This check does not replace authentication or access
control, and older tabs still require a reload.

## Agent release checks · no hosted login

After the standard workspace build, run
`node scripts/security/hosted/release-session.mjs`. The real workspace
HTTP routes and SDK use a disposable loopback listener. Auth, memberships,
register rows and API version changes are simulated. Both fictional teams
must reject missing and old pins on briefings and reject missing or
changed response versions. On a first morning without a team order,
check that the private task list sends only distinct project numbers
and discards the selection when a contact restriction changes.
No database, Docker or Render connection.
This does not replace the hosted checks below. The current verifier expects
a server with revision-aware agent tools; use the matching verifier from
the prior commit when checking a rollback to an older server.

For a release transition use Node 22.15+ and
`node scripts/security/hosted/release-session.mjs --rollback` after building
the workspace. Requires local Git history. [Release pair](release-pair.mjs)
loads the server modules of f33eba7 and committed HEAD with Node module
hooks. Both share installed dependencies, current UI files (not exercised)
and fictional responses. For each workspace switch the same endpoint
old → new → old. Reject interrupted and mixed-version reads, old daily
digests and stale shortlist pages. Verify a new session can restart.
This does not rehearse database, UI or hosting changes.

For an offline export with an independent bare repository, use a
private scratch index and supply the recovered repository and source
paths explicitly. First verify the Git history, trusted head, unpacked
files and dependencies. The verifier reads the two server revisions
from Git. Uncommitted server changes are outside the exercise.

```sh
cd "$recovered_source"
export GIT_DIR="$recovered_repository" GIT_WORK_TREE="$PWD"
export GIT_INDEX_FILE="$new_private_directory/check.index"
test ! -e "$GIT_INDEX_FILE" &&
  test "$(git rev-parse HEAD)" = "$verified_revision" &&
  git read-tree HEAD &&
  git diff --exit-code HEAD -- &&
  node scripts/security/hosted/release-session.mjs --rollback
```

Use absolute paths in a dedicated shell. The verifier resolves the
repository before the application loads its isolated settings. The
application receives no Git path or credentials from this check.

## Personal register views · disposable fixture only

Build the fictional preview with `npm --prefix mini-crm run demo`, then run
`node scripts/security/hosted/calendar-preview.mjs` with the browser
prerequisites below. It compares rolling and fixed ranges over both UK
clock changes in a browser set to a different time zone. A project first
seen and then changed within the same week must appear only under new
arrivals for that week. All network requests outside the demo are refused.

The isolated `--workspace` runner loads [local-register-views.sql](local-register-views.sql)
and enables the private preference endpoint on its loopback API. Both
admins save, encounter a stale second session, sign out, restore filters
and order on a phone layout and confirm removal. The viewer retains
temporary filters. Both administrators reopen Yesterday as a rolling
period. No view contents are sent to the agent or saved in browser storage.

Run `node scripts/security/hosted/local-expiry.mjs --private-views` for
direct PostgREST and API checks in a separate disposable fixture. It
changes the fictional viewer to member in Alder only, checks same-team
privacy and stale sessions, removes the membership, verifies cascading
removal and restores the original viewer. The hosted schema, launch
settings and read-only staging behaviour are unchanged. Both SQL files
are fixtures and must stay outside the migration and deployment paths.

With all clients signed out the same runner performs the
[private view recovery exercise](local-view-recovery.sql). It reads a
SHA-256 digest and then the three fictional lists separately, checks
their filter shape and owners and passes the data in memory to one
transaction. An existing list keeps its revision. A missing list
receives a new one. A newer decision, including an empty list, stops
the batch. The runner also checks that removing and recreating the
same membership cannot reinstate a list from its previous start date.
Fresh sign-ins compare actual criteria and reject pre-restore edits.

Only the disposable fixture simulates loss. Keep every test isolated
from live records. The [recovery limits](../../../docs/PHASE-0-RECOVERY.md#personal-register-views)
still apply.

### Reopen personal views with an earlier release

Run `node scripts/security/hosted/local-expiry.mjs --view-rollback` from
a Git checkout with the same offline dependencies as `9db6a53`. This adds
a switch to the earlier server before the recovery exercise. For browser
coverage set `SF_TEST_VIEW_DIST` to that revision’s independently rebuilt
standard `mini-crm/dist` directory. The runner checks the eight files
against the pinned digest and uses the verified bytes in memory.

The earlier reader rejects an unmodified list with a date shortcut.
The [local SQL exercise](local-view-fallback.sql) checks for an idle
fixture and the original digest before each switch. It temporarily
moves the original table out of the API schema with row policies in
force. A read-only view resolves each shortcut on the UK day of the
read, keeps explicit dates and ordering and supplies temporary revisions.
Reopen the list after midnight in the old app. Edits are unavailable
during this interval. An old tab cannot use a temporary revision to
overwrite the current list after the original table is back.

This is a test fixture only. The runner has no hosted destination.
It exercises the previous personal-view reader, not the staging service,
which has no persistent private views enabled. Never run the SQL against
a hosted database.

## Open tabs during deployment · disposable fixture only

Run `SF_STANDARD_UI=1 npm run build:workspace`, then
`node scripts/security/hosted/local-expiry.mjs --workspace` with the Docker
and browser prerequisites below. After the normal walkthrough, both admins
get a simulated version conflict on a drawer note; both viewer selections
get a successful note without a revision header (older server). All four
must send the configured version, clear the workspace, sign out and require
a reload. The browser intercepts the synthetic hostname locally. This is
not a hosted rollback. Older tabs opened before this change must be reloaded
manually. The header is a consistency check, not an access credential.

## First morning · disposable fixture only

Run `node scripts/security/hosted/local-expiry.mjs --first-morning` after
the standard workspace build. This uses the isolated staging launcher
without the optional synthetic profiles. Verify the unconfigured date
view, task access warning, personal order, reset and workspace switch
for the two administrators and shared viewer. A manual list with two
rows for CCS 42 must open the correct company's project and keep the
unmatched row separate. Switching companies must clear the list.
No hosted change is needed.

## Identical workspace names · disposable fixture only

After a standard workspace build, run
`node scripts/security/hosted/local-expiry.mjs --workspace-names`
with the local Docker and browser prerequisites. Only the isolated
database gives both contractors the same name. Each administrator must
see one company. The shared viewer must see both workspace codes and
open the correct project and team note in each workspace on mobile
and desktop. Both companies have project 42. The previous company
must disappear when returning to the picker. Keep the hosted seed
and existing test accounts unchanged.

## Server rollback · disposable fixture only

Run `node scripts/security/hosted/local-expiry.mjs --rollback-agent`
with the local Docker images below, root dependencies installed, Git
history and a committed candidate. No operator, hosted key or network.
The [runner](rollback-agent.mjs) loads server files from the pinned
staging revision (f33eba7, shared with the release-session test) and HEAD into separate directories inside the
temporary Node container. It requires the same dependency manifests and
uses the same installed modules, fixture database and Auth service. It
does not build the UI or simulate a change of runtime or DB schema.

1. Start the previous server. Check both teams as admin and viewer,
   including API, eight MCP tools, contact holds and private notes.
2. Start the candidate. Verify task and discovery digests, including
   retrieval of the first page. Check daily paging on both versions.
   Both servers must supply the shared briefing digest. Verify that only
   the new server exposes the optional project type in task context.
   After restoring, require the original response shape again. Each admin
   replaces their own fictional note; viewers can read but cannot edit.
   This uses the local notes overlay, not a staging write permission.
3. Restart the previous server. Require the updated notes to survive,
   stale admin writes to fail (409), viewer writes to fail (403) and
   exactly one refresh per team. Check the database contents and zero
   sessions and active workers between runs. Tear down the fixture.

**At any revision switch:** discard partial worklists and cursors,
reconnect the agent, discover the tools again, confirm the workspace and
start a fresh brief. The old server does not provide the new continuity
checks. Never combine pages across versions. This is not a Render
rollback, an Edge rollback or authorisation for either one.

## Changed sites · two fictional contractors

Offline first: `bash scripts/security/hosted/rehearse.sh` uses a disposable
PostgreSQL instance. Never run register-updates-test.sql on a hosted project.
This exercise models the original synthetic schema without last_changed_at;
it is not a production migration or a way to infer changes from check dates.

Hosted: only after approval and verification of a staging revision supporting
updated_since and discovery_digest. Use only Site Finder Staging, not a
customer project. Require the original idle two sites, four import receipts,
two personal reviews and no change column, shared-buyer overlay or active
sessions. Stop on drift. First rehearse register-updates.sql with install
true then false in one transaction ending in ROLLBACK. Then:

1. Apply the install statement once. Confirm the fifth receipt is Birch's
   fictional change and the temporary column carries the fixture tag.
2. With the same browser setup as below, use
   `node scripts/security/hosted/operator.mjs candidate <full-clean-HEAD> --updates`
   for the local server against hosted fixtures, then
   `node scripts/security/hosted/operator.mjs render-ui <same-SHA> --catchup --files --updates`
   for deployed proof. Do not combine with expiry or shared buyers.
   Alder: one new, zero changed. Birch: zero new, one changed. Neither
   shared viewer selection has an admin's review point.
3. Even on failure, verify sign-out, then run register-updates.sql with
   install set to false. Confirm four receipts, no temporary column,
   original reviews and zero sessions. If guards fail, retain the evidence
   for inspection; never force removal or cascade.

## Shared buyer history · two fictional contractors

For the local reply variant run `node scripts/security/hosted/local-expiry.mjs --reply-evidence`
with the browser prerequisites below. Only the disposable stack adds the
reply fields and child table. All four old sends have receipts. A partial
reply on Alder's lead and a linked outcome alone for Birch must hold the
same jobs as below, without carrying the hold into the other workspace.
Check both admins and both viewer selections via the SDK, API and browser.
Expect two projects, no leads, sessions or active workers after cleanup.
Do not install this overlay on a hosted database.

For the isolated agent path only (Node 22 and the offline Docker images
listed below), run `node scripts/security/hosted/local-expiry.mjs --shared-buyers-agent`.
The SDK client initialises a Streamable HTTP connection and verifies the
eight read-only tool schemas, then calls each tool under each admin and
both viewer selections. The same Auth, PostgREST, history and MCP checks run in
the full `--shared-buyers` walkthrough. Confirm the workspace before
reading linked tasks. The inactive ID must stay unresolved, the repeat
must stay in place, and only the held job may appear in the briefing's
review filter and follow-up search. Verify opposite outcomes across
contractors and restore the baseline. The agent-only command does not
open a browser or prove hosted behaviour, OAuth consent or a CRM link.

With Node 22, the standard workspace build and the Playwright/Chromium
setup below, run `node scripts/security/hosted/local-expiry.mjs --shared-buyers`.
This is a network-disabled, disposable stack with real Auth, PostgREST and
workspace endpoints. The same two fictional emails appear on inactive site
45 in both teams. Only one old send in each team has a receipt. Alder Yard
43 and Birch Yard 44 need review; reverse the numbers for the fresh jobs.
Neither job inherits the other site's activity. Compare the active list,
contact filters, project details and both MCP tools under each admin and
both viewer selections. Verify sign-out, then restore two projects and no
leads. The isolated browser alone overlays a fictional programme, then a
late opt-out, new award, quote, change of contractor, same-name client
reassignment or revised finish quarter on the fresh job. Each change must
remove the draft preview on reopening. Reassignment hides the old company
and site contact pending refresh.

Before scheduling a hosted run, use `bash scripts/security/hosted/ci.sh`
on Node 22 with Docker and the local postgres:17 image. This runs the
actual insert and cleanup on a private, network-disabled database. Six
separate transactions alter a follow-up, send time, project disposition,
site date, membership or dependent delete action. Each must fail and leave
all eight projects and four leads in place. Only the original, unchanged
fixture may be removed. Recheck the two project / zero lead baseline.
This does not exercise hosted Auth, network access, or browser state.

Hosted is separate. Only on idle, approved synthetic staging, with install
and cleanup access confirmed together, run [shared-buyers.sql](shared-buyers.sql)
as one statement, never as a migration. First rehearse install and removal
inside a rolled-back transaction. Confirm 2 projects, 0 leads, no sessions,
active workers or open runs; after install expect 8 projects and 4 leads.
Use `node scripts/security/hosted/operator.mjs render-ui <approved-40-character-sha> --catchup --files --shared-buyers`.
This is an additional targeted run, not a replacement for the normal walk.
Even if it fails, confirm sign-out and run the same SQL with only
`install constant boolean := false;` changed. Use the same reviewed file
for setup and removal; its timestamps assume UTC for both operations.
Verify the original counts in a separate request. An expired confirmation
is not proof of execution. Check state and arrange both operations again
before any committed install; never loosen checks to force a cleanup.
If a guard fails stop and inspect; do not remove unfamiliar data or bypass
the guard. No production, CRM, Gmail, emails or background jobs.

## Provider return walkthrough

With approved rotation of the three synthetic human passwords, confirm
idle staging, five fixture users, two admin and two viewer memberships.
Use the standard compiled workspace bundle, operator CLI access,
Playwright on NODE_PATH, SF_TEST_CHROMIUM and OpenSSL 3+ on PATH.

```sh
node scripts/security/hosted/operator.mjs pairing-fixture
```

This starts a fresh process and Chromium profile per provider. Only the
ephemeral localhost certificate key is trusted for this run. No change
to machine trust. The browser intercepts each consent page and follows
the return redirect; the server intercepts token, identity and fixed
company/person comparison requests. Only the Attio fixture enables the
comparison option. Its transport checks the two exact filters, pagination,
token and query order. The Gmail run exercises the in-tab inbox only.
Real staging calls limited to operator setup, Auth, workspace membership
and project reads. No provider registration, credential or network access
is needed. Realtime is deliberately disconnected. Do not use real accounts.

Expect each admin to decline, reject the other identity, approve its own
fixture, verify and disconnect. The viewer should see neither connect
action, comparison or inbox in either workspace. Expect a linked employer
in Alder and a conflict in Birch despite the same fictional email, with
comparison hidden before pairing and after disconnect. A saved draft must
not count as contact, a reply counts only on the first job and flags
the other for review ("Check other job"), and an opt-out
blocks both jobs with or without an earlier reply. The Attio fixture also
pairs each admin again and shortens the grant during verification (Alder)
or comparison (Birch). Expect automatic return to Connect and removal of the
comparison, without a manual disconnect. Require six 303 returns for Gmail,
eight for Attio and three sign-outs per provider. Verify zero sessions, active worker bindings
and pending runs on exit. If interrupted, reconcile before repeating.

## Deployed Render service

See the [release record](../../../docs/PHASE-0-RELEASE.md) for the latest
tested revision. The combined walkthrough with --catchup --files checks
both synthetic projects under missing or unverified site finish. For valid
and malformed date cases use the offline finish-preview fixture.

**Earlier: 13 Dec 2026 12:13 UTC.** The combined Render walkthrough
passed on ace4abb8d8a14a01f69dbf44ccef3f3518399dc6 with --catchup --files.
No timed expiry flag in this run. See the [release record](../../../docs/PHASE-0-RELEASE.md).

**Earlier: 13 Dec 2026 09:49 UTC.** The [timed combined run](#natural-expiry-during-the-combined-walkthrough)
passed on 008633b6e77299a6a38b81f7c406282dce549426. All three flags
enabled, one rotation per human. Both admins and both viewer selections
passed natural expiry, renewal, original token denial and logout, then the
separate Chromium walkthrough. The operator resumed after the scheduled
deadline. Readback: zero sessions, active workers or pending runs; four
memberships intact. Do not repeat without approval.

### Unfinished research

Each synthetic bind.sql window requires no sessions, no active worker
bindings and **no** queued, running, paused or stopping jobs. Both worker
accounts get new binding IDs. Prior runs remain visible to their teams
but not to replacement workers. close.sql also rejects nonterminal jobs.

The API accepts an exact repeat of a workspace final run.status with a
completion timestamp (up to six fractional digits). After a conditional
update affects no row, re-read only the selected bound worker's matching
immutable result under RLS. Compare outcome, timestamp, every count and
failure text, never update the completed row. A conflict is not success.
On ambiguous delivery, inspect the saved outcome and the private run
files separately; do not report the job failed solely because a reply
or local completion manifest is missing.

If interrupted, stop the operator and check the selected tenant, run,
binding, status, task progress, evidence, expiry and sessions. Do not
renew an existing claim. Only on the dedicated synthetic project, after
all sessions close and the assignment expires, an authorised operator can
retire **one inspected** claim using retire-claim.sql. In the same
transaction set LOCAL sf_retire.tenant, sf_retire.run, sf_retire.binding
to the exact UUIDs and sf_retire.status to its observed running, paused
or stopping state. Record the operator and reason privately. A mismatch
must abort; inspect again instead of relaxing the checks. Confirm the
failed run, preserved partial evidence, closed unfinished tasks and
operator event before reopening the window. No automatic retry or
provider activity. A new job requires a fresh authorised queue action.
Unclaimed jobs require the existing human stop action, not this script.

Run bash scripts/security/hosted/ci.sh for the disposable, rollback-only
rehearsal; it uses the actual scripts including mismatches and repeat
closure. Never run the rehearsal against hosted infrastructure.

### Worker evidence receipts

After token-expiry.sql and before enabling either synthetic worker, apply
evidence-receipts.sql **once** to the idle synthetic staging project only.
Deploy the matching server only after checking the RPC is present. No
backfill, change to the legacy ingest path or upgrade of an in-flight run.
For a rollback, close workers, verify no open runs, and restore the prior
app first. Leave receipt history intact. Do not drop or replay the schema.

The invoker RPC retains existing worker RLS. Only the same running claim
can repeat the same normalized evidence. The event key is run + sequence
(zero is reserved); candidate key is run + external ID, with workspace,
binding and all submitted fields checked. The digest excludes generated
timestamps but covers a supplied event timestamp. No human decision is
overwritten. Do not use this as a retry mechanism for claims, final run
status, CRM writes or email sends. No ordinary user can inspect receipts.

Rehearse with bash scripts/security/hosted/rehearse.sh (rollback on a
failed write and changed binding) and node scripts/security/hosted/local-expiry.mjs
(both workers, simultaneous submissions, altered evidence, cross-team,
rechecked approval, closed runs and logout). Hosted check variants below
require the RPC too; use separate idle windows and restore between them.

### Hosted browser interruption and worker exercise

**Render variant, 13 Dec 12:18 UTC:** after the same idle checks and
worker binding below, append the exact 40-character deployed SHA to
either reconnect command. Use a separate clean run per direction. Example:

```sh
node scripts/security/hosted/operator.mjs check --reconnect ace4abb8d8a14a01f69dbf44ccef3f3518399dc6
```

This pins Render health, configuration, browser, viewer project, file
and MCP requests. No build folder needed in this mode. The interrupted
socket belongs to the deployed browser; the active subscription is a
second viewer session. Worker actions and the controlled in-flight file
delay remain on the operator's loopback API using hosted Supabase.
The published file endpoint is tested before and after revocation,
not delayed in transit. Restore and close after each direction.
Both directions passed on ace4abb. An earlier attempt received both
initial markers in reverse order before any removal. The operator now
waits for each receipt separately and confirms the removed side's
marker on an independent owner subscription.

13 Dec, 11:12–11:19 UTC. Hosted Supabase, **loopback** app/API from
86d9135, no Render deployment implied. Use the operator preflight, bind,
verification, restore and close procedure below for each direction.
Build with `SF_STANDARD_UI=1 npm run build:workspace` and use the same
Chromium and Playwright environment as the workspace walkthrough. Replace
the check command with one of:

- `node scripts/security/hosted/operator.mjs check --reconnect` (remove Alder)
- `node scripts/security/hosted/operator.mjs check --reconnect-birch` (remove Birch)

These interrupt the isolated viewer browser's actual Realtime connection
with a project open. A second viewer session stays subscribed. Require
database readiness on reconnect, access denial, removal of the drawer
and old workspace choice, and successful access to the other project.
The verifier also withholds the selected private file during revocation.
Check the remaining viewer membership is the expected one before restoring;
restore-viewer.sql infers the missing side and requires both admins.
No simultaneous operators or shared human sessions.

Both directions passed. First combined Alder attempt stopped on a marker
sequence assertion before removal; no evidence for which marker or why.
Confirmed all four memberships, zero sessions and zero pending jobs before
rerun with additional diagnostics. Retain the failed attempt; the rerun
is not proof of reliable delivery. The app independently rechecks access.
Final state: two tenants, two original notes, four memberships, two private
objects, no sessions, live workers or open runs, 24 total runs (16 before
this series; four attempts including the initial non-browser test).

### Historical baseline

13 Dec 2026 00:55 UTC. After the hosted idle checks below, the
approved synthetic_register_history migration was applied on staging.
Readback: four RLS tables, member read policies, no anonymous reads
or authenticated writes, two dated jobs and one fictional call. The
security advisor returned one informational RLS-without-policy notice,
no warnings or errors. Signup disabled; email auto-confirm off.

The standard workspace browser walkthrough using the loopback API and
hosted staging passed both admins and both selections for the viewer,
including private files, project list recovery, research and team notes.
The separate **deployed** API and MCP run used:

```sh
node scripts/security/hosted/operator.mjs render dd4df8e93454418af636f20bdaebc0f942096336
```

Only with approval: rotates all three synthetic human passwords.
It pins the service, staging project, public key and approved revision.
Both admins and the dual viewer saw the expected #42 job: Alder Mill
with no contact, Birch Hall with a logged call. Matching team note,
eight research rows per team, no edit/review controls advertised.
Foreign admin selections and ambiguous viewer selections denied on
both interfaces. Old bearer denied after each logout. Final hosted
readback: four memberships, two projects, one call, zero leads, sessions,
active workers or queued/running research runs. Not a real email test.

### Combined Render walkthrough

13 Dec 07:37 UTC: exit 0 on 5c17ff17ad4d70a5443363b7a388250d63b81854,
render-ui --catchup --files. One rotation each for the two synthetic
admins and private viewer. The previous viewer password no longer works.
Both admins and both viewer selections passed project, personal cutoff,
note, research (eight results per team), MCP, private file and browser
recovery checks. Wrong admin and unselected viewer reads denied; project
and file access denied after logout. No provider connection or delivery.
Post-run: two contractors, four memberships, two projects, two private
fixtures, four import receipts and two reviews. Zero sessions, active
workers, queued/running research runs or Storage policies.

Only with explicit approval to rotate all three synthetic human passwords,
including any private viewer login. Use the Playwright and SF_TEST_CHROMIUM
setup below. Run **instead of** the separate render command, supplying the
reviewed full SHA, after confirming idle staging and no other operators:

```sh
node scripts/security/hosted/operator.mjs render-ui <approved-40-character-sha>
```

This shares one rotation between the API/MCP run and Chromium. The browser
uses the deployed workspace, not a local server. The runner checks the
target revision and public configuration, exercises both admins and both
viewer selections, interrupts project reads, checks research and disabled
connections and signs out. No provider credentials. Inspect
staging for residual sessions and jobs afterwards, including on failure.

13 Dec: the browser sequence passed for all four selections against the
dd4df8e public app files/config with Auth, Realtime and workspace data
simulated. No credential rotation in that earlier rehearsal.

### Synthetic catch-up

**Applied once on staging: 20261213073405.** Confirmed two RLS tables,
two authenticated read policies, SELECT only and expected row counts.
Security and performance advisors returned informational findings only.
Do not reapply. The [fixture](register-catchup.sql) is a separate
read-only projection, not the full offline importer or writable reviews
schema. Only on ezkqrrufvstfvbtrdjao, after register-history.sql, before
worker activation and with no active sessions. Confirm fingerprint and
fresh approval before applying once in a transaction. Expect four
workspace_imports and two workspace_register_reviews rows, RLS on both,
only authenticated SELECT, no client writes. Review advisors and grants.
Never combine with the offline schema or apply to production.

After [explicit opt-in](../../../deploy/README.md#optional-catch-up-demonstration)
and separate approval for three synthetic password rotations (including
the private viewer), use this **instead of** the other Render walkthroughs:

```sh
node scripts/security/hosted/operator.mjs render-ui <approved-40-character-sha> --catchup
```

The flag requires the opt-in before any password change. As Alder admin
expect one job since review, as Birch admin zero, and as viewer no
personal cutoff in either workspace. Each still has job 42 under All
projects. No Mark reviewed, no note edits, no dispatch. Check sessions,
jobs and worker expiry on exit. The test does not create import receipts.

### Private staging files

This requires separate approval for the [staging function and Render
switch](../../../deploy/README.md#private-file-bridge), and the usual
approval to rotate all three synthetic human passwords. When both
projections are approved, combine the exercises into a **single** run:

```sh
node scripts/security/hosted/operator.mjs render-ui <approved-40-character-sha> --catchup --files
```

Omit --catchup when that projection is absent. The file flag must match
the hosted configuration before any password changes. For the separate
viewer setup command append --files only if the service enables files.
The signed-in browser opens Connections → Open test file as each admin
and in each shared viewer selection. Expect only Synthetic alpha in
Alder, Synthetic beta in Birch. Check close clears the text. The API also
checks unselected viewer, opposite admin, no-store and logged-out access.
Do not enable client Storage policies, signed URLs, uploads or real files.

### Natural expiry during the combined walkthrough

Operator-only; this option is not needed in the deployed bundle. With
explicit approval for the combined walkthrough **including the wait**
and the same three synthetic password rotations, use this instead:

```sh
node scripts/security/hosted/operator.mjs render-ui <approved-40-character-sha> --catchup --files --expiry
```

Start with idle synthetic staging, the approved Render revision, and
both projections enabled. Leave the machine awake. The three API sessions
overlap; wait once until four seconds after the last original token expires
(maximum requested wait 65 minutes). Do not change the Auth lifetime or
enable worker bindings. The operator verifies the deployment/config before
login, after the wait and after logout. A cold service may need to wake.

Expect direct project reads, detail, register, access, notes, research,
test files and MCP to work only in authorised selections. Original tokens
must fail after expiry and stay denied after explicit same-session renewal.
Renewed tokens must work, then be denied after logout while still in date.
Chromium then runs the regular walkthrough using the same passwords. This
is **not** a timed browser, worker or subscription test. Verify zero
sessions, active workers and pending runs on exit, even after interruption.
If cleanup is uncertain, stop and reconcile before repeating or rotating.

## Offline first

- The compiled workspace app uses the real password form, session listener,
  workspace picker, project API, note drawer and research view. After
  `npm --prefix mini-crm ci` and `npm run build:workspace`, run
  `node scripts/security/hosted/local-expiry.mjs --workspace` with Playwright
  available to Node and SF_TEST_CHROMIUM set to its installed browser.
  This uses the disposable Docker stack below, not hosted credentials.
  Only ephemeral synthetic passwords and tokens enter the temporary browser.
  The page uses a request bridge to the isolated Auth, REST and API processes;
  static files are intercepted too. No external traffic or socket delivery.
  Expected: two admin and two viewer workspaces, each with the correct
  project 42 and team note, an interrupted list request, hidden records,
  automatic recovery preserving search, and a real empty research list.
  Sign-out leaves no active sessions or worker bindings. This is not a
  hosted walkthrough, a Realtime test or a browser token-expiry test.

- `node scripts/security/hosted/local-expiry.mjs` runs a disposable real-token
  test (about a minute). Requires local Docker via Unix socket, installed
  Node dependencies and cached images: postgres:17 and public.ecr.aws/supabase/
  gotrue:v2.196.0, postgrest:v14.15 and postgres-meta:v0.99.0 (Node only).
  No pulls. Four containers share a network-disabled loopback namespace;
  no ports are published. The runner mounts selected source and dependencies
  read-only. It creates fresh users, credentials and two projects numbered
  42, runs both research workflows, holds five original tokens through their
  30-second lifetime, checks denial, refreshes, checks the original tokens
  again and signs out. It checks identity, task matching and brief access for
  both roles; worker accounts must not be able to use those tools.
  The file handler uses real Auth lookups and RLS with simulated Storage.
  The admin signs out
  between the two membership checks; no bytes should be released.
  Expect zero sessions and enabled workers. On abnormal
  termination inspect only the printed random stack prefix for cleanup.
  This is not the hosted gateway, browser, Storage or Realtime.

- `node scripts/security/hosted/local-expiry.mjs --realtime` runs a separate
  outage test. Also cache public.ecr.aws/supabase/postgres:17.6.1.167
  (for wal2json) and public.ecr.aws/supabase/realtime:v2.130.0. An empty
  cluster runs the platform's own Realtime bootstrap. Three humans and
  two workers have 300-second tokens. Complete both synthetic research
  workflows; verify viewer reads via API, MCP, research and the fixture file
  handler before and after removal. The local gateway drops all three
  human sockets, holds them disconnected through a viewer membership
  removal during a simulated Storage read, then allows the SDK
  to reconnect on its existing channels. Expect a channel error for each
  interrupted socket, then both channel and database acknowledgement,
  scoped INSERT markers and rechecked project visibility. It signs out,
  restores the viewer, closes the first worker grants, issues fresh
  bindings and repeats with the other membership removed. Both completed
  runs remain in the database; the new bindings must see neither. After
  each reconnect, check that no briefing tool accepts a pin for the
  previous contractor in the remaining workspace.
  This exercises the Node SDK and local database, not a hosted outage or
  replay of missed changes. No commands affect the host network.

- `node scripts/security/hosted/local-expiry.mjs --concurrent` starts the
  same three subscriptions together instead of warming replication with
  the first admin. Only the first direction per invocation is a cold start.
  Both modes require the pinned Realtime image to finish seeding and the
  final server's /healthcheck to return HTTP 200 with body ok. A listener
  on the port during bootstrap is not enough. Before inducing the outage
  require three joins, database readiness, correct marker IDs and no
  channel errors. After the deliberate interruption, expect three errors
  and automatic recovery, not manual resubscription. An upstream connection
  refusal before the interruption is a startup failure, not a pass.

- `node scripts/security/hosted/local-expiry.mjs --browser` runs the React
  register in an ephemeral Chromium context with two tabs. Requires the
  first test's images and an existing local Playwright installation
  (tested with 1.63.0). If outside the checkout, set NODE_PATH to its
  node_modules directory and SF_TEST_CHROMIUM to a local headless Chromium
  executable. No package download or project link. All page requests are
  intercepted. Static assets come from an in-memory Vite build; the fixture
  passes reads and login choices by pipe to real local Auth, REST and
  workspace API handlers. No Docker ports are published. Allow two minutes.
  For each admin expect a stale viewer tab denied, a drawer opened before
  expiry, the register and selector cleared at expiry, a denied detail read
  and explicit logout. The test does not refresh the short-lived JWT.
  Also run `node --test browser-session.test.js` for stale and pending file
  responses using a loopback HTTP double, not actual Storage.

- Run `node scripts/security/hosted/company-refresh.mjs` from the repository
  root with the same Chromium and Playwright setup as the browser walkthrough.
  It uses an in-memory fictional preview with browser requests blocked.
  An invalidation while viewing each company's portfolio must hide stale
  activity and buyer actions, permit refresh and allow the company to reopen.
  This simulates the notification, not a hosted Realtime connection.

- For local browser failure testing, run `node scripts/security/hosted/local-register.mjs`
  from the repository root. Use the printed loopback URL in one tab, with
  one simulated session. It runs the same React entry point with fixed test
  responses only. The server stops after ten minutes; Ctrl-C stops it sooner.
  It never signs in to Supabase or reads provider settings.
  1. Choose Shared viewer, then Alder. Search London. Set Slow detail, click
     Alder Mill and switch to Birch before two seconds have passed. Return to
     Normal and open Birch Hall. Only the Birch detail should appear, even
     after the delayed response. Both projects have ID 42.
  2. For each workspace, select Deny detail, search the correct city and
     open the record. Expect an empty disabled search box, no table or drawer
     and an access warning instead of a zero count. Select Normal and refresh.
  3. For each admin, select their workspace, search London or Leeds and open
     the record. Emulate offline for this tab only. Verify the error state
     above, restore the connection and verify a fresh list with no search or
     drawer. Do not change the host network or use a production tab.
  4. With a drawer open, select Expire access and leave the tab visible.
     The next 30-second check should clear the register and selector. Return
     to Normal, sign out and stop the server. Simulated 401s are not Auth expiry.

- `bash scripts/security/hosted/ci.sh` renders the two SQL sections and
  rehearses them in a network-disabled PostgreSQL 17 container. Requires Docker.
  Alternatively run `bash scripts/security/hosted/rehearse.sh` natively with
  PostgreSQL 17 tools on PATH. Local doubles model Auth session ownership and
  expiry; they are not a hosted session test.
- `bash scripts/security/hosted/offline.sh` runs the separate legacy and
  membership scenarios, fresh and restored staging, provider simulations,
  shared-queue concurrency and worker contract on a private local socket.
  It disconnects before the workspace undo and before the receipt commit
  in separate transactions, checks for partial data, then retries cleanly.
  Optionally set SF_PGTAP_SQL to a reviewed pgTAP SQL installation script.
  On exit the offline script stops the native cluster and verifies the
  temporary directory identity before disposing of this run's files.

### Check imported changes through the signed-in workspace

With the native tools above and the offline browser prerequisites for
`--workspace`, run these commands from the repository root in Bash.

```bash
set -o pipefail
sample=$(SF_REGISTER_SAMPLE=1 bash scripts/security/hosted/offline.sh |
  sed -n 's/^CHANGED_SAMPLE://p') &&
  printf '%s\n' "$sample" | node scripts/security/hosted/local-expiry.mjs --imported-changes
```

The native rehearsal ages a fictional baseline by 45 days. It imports a
contractor change and a name change for site 7000 under separate logins.
The same two jobs carry distinct project types and source publication
dates. The restored users' filtered rows go through the register and agent tools.
The local browser database adds a fictional returned quote for Alder alone.
The listed name still matches the bidder. The contractor ID changed
and a later import changed the project type and publication date. Check
that the contractor warning survives before any award, the newest update
shows only the later reasons and Birch sees none of that quote.
Only the two fixed examples with their original import times and change
categories pass to the second, network-disabled database. The signed-in
browser checks both administrators and each workspace of the shared viewer
through the local API, including the type filter and separate publication
and discovery dates. The browser bridge forwards those responses unchanged.
No hosted setup, source service or production accounts are involved.

## Repeat on the existing staging project only

**Already applied:** `token-expiry.sql` was added at 20261212225824
after the original three staging migrations. Check the recorded versions
and function definition before any rerun. Do not reapply it. Verify the expiry
predicate and restricted execute grants. Do not change the
hosted JWT lifetime. The normal verifier's logout is not a timed expiry test.

The only target is Site Finder Staging (ezkqrrufvstfvbtrdjao). Verify the
three original migrations and the [expiry checkpoint](../../../docs/PHASE-0-SECURITY.md),
signup disabled, auto-confirm off, five synthetic identities, no open jobs
or Auth sessions, four human memberships and no storage policies. Do not run
concurrent checks. Operator requires an authorised Supabase CLI session on
a private machine. Never print credentials or put them in files or arguments.

**Before Render, optional hosted-data check:** with the same idle preflight
and authorisation to rotate the three human fixture passwords, use
`node scripts/security/hosted/operator.mjs candidate <full-clean-HEAD-sha>`
from the repository root, after building the standard workspace bundle.
The app runs on a random loopback port; Auth, the database and the two
operator-bridged private files are hosted on synthetic staging. The signed-in
reads compare project 42 in the list, API detail, MCP search and get_project
for both admins and both viewer selections, including the award mismatch,
contact and quote review. Verify denial after logout and the idle counts
again. Use only with the normal two-project baseline. This does not exercise
the browser, Render deploy, Edge file bridge, timed expiry or extra buyer
fixtures. Repeat render-ui on the deployed revision separately.

**Optional candidate with shared buyers:** only on the approved synthetic
database, use the [same idle checks, rolled-back rehearsal, guarded install
and mandatory cleanup](#shared-buyer-history--two-fictional-contractors).
Use the standard build from that clean HEAD, Playwright and Chromium.
Between install and removal run
`node scripts/security/hosted/operator.mjs candidate <full-clean-HEAD-sha> --shared-buyers`.
This checks hosted Auth, PostgREST and private objects via the loopback
file reader, the local API and MCP (including SDK discovery and calls),
and the read-only browser on that same loopback server. No Render or
hosted Edge proof. Remove the fixture and verify idle counts even if it
fails. Never leave these rows installed for a later Render run.

If a test browser exits with a stranded session, first independently
confirm the sole session belongs to that exact run, matching fixture,
creation time and browser. Do not proceed on ambiguity. Only with
approved synthetic account rotation, run
`node scripts/security/hosted/operator.mjs recover-browser <alpha|beta|viewer>`
for that test user. This rotates its password and signs out all sessions
for that one synthetic account using Auth. Confirm zero sessions from a
fresh read before running guarded removal. Never delete Auth rows manually.

**New compiled UI, separate approval required:** build with `npm run build:workspace`
and use trusted Playwright and Chromium paths as above. After the preflight
and explicit permission to rotate just the three human test passwords, run
`node scripts/security/hosted/operator.mjs workspace`. Do not use this for
normal sign-in. The loopback child gets ephemeral synthetic logins, uses
the staging publishable key, and can request only the two operator-held
file fixtures. No provider settings. Both admins and the shared viewer
must see the correct note, approved synthetic buyer and private file,
recover from a project outage, and sign out. The staging browser only
reads research records. Confirm zero hosted sessions and jobs afterwards, even on
failure. The browser permits staging sockets; an open socket does not prove
delivery or renewal. In this walkthrough /api/workspace/file is enabled
only for the loopback synthetic operator (SITEFINDER_WORKSPACE_FILES=synthetic).
It uses normal workspace auth and rechecks membership after the Storage read.
The test wrapper no longer supplies a substitute route or app configuration.
Only the parent has the Storage key. Normal launches have no file reader.
On 13 December the compiled standard UI passed against hosted staging
with --history for both admins and the viewer in each workspace. The API
ran on loopback. This is separate from testing a Render deployment.

### Package evidence

Only on the dedicated synthetic staging project ezkqrrufvstfvbtrdjao,
after register-history.sql, apply package-evidence.sql once atomically
while idle, before deploying the package-enabled revision. It adds no
production migration or writer. One tracked trade per project and workspace.
Local rehearsal: build:workspace with SF_STANDARD_UI=1, then
node scripts/security/hosted/local-expiry.mjs --workspace. After deployment
use the approved render-ui operator with the exact SHA and --catchup --files.
Assert direct RLS, list/detail, search_projects, browser and logout for
both admins and the viewer in each selection. On rollback restore the
previous app revision; leave the unused read-only projection in place.

Project 42 is a decorating tender in Alder and a live main contract in
Birch with a different quote recipient, a named buyer and Q2 2027 trade
start. Filter main_contract_stage (tender/live/check/unknown) and
trade_start_quarter (YYYY-Qn/unknown) separately from site_finish_quarter.
The quote is not a team callback, an award of our package or a send action.

**Optional synthetic history:** register-history.sql is a read-only client
projection of a subset of the tenant schema, not a sender or production
migration. The isolated --workspace walkthrough loads it after token expiry
and before activating workers. It leaves the same two project IDs and adds
fictional dates and a call for Birch. Alder has no contact even though its
marker matches a Birch suppression. Staging has this extension at
20261213004922. Do not reapply it. For this schema append
--history to the approved workspace operator or workspace-app command.
Never use the history flag to imply the real CRM history has been imported.

1. For a manual browser check, run `node scripts/security/hosted/operator.mjs browser`.
   Open the temporary loopback URL in one private tab only. Append `register`
   after the trailing slash for the actual React table and drawer, or use the
   base address for the direct access/file checks. The harness shares
   one server-side test session and rotates only the three human fixture
   passwords. Reads require the current login revision, not merely the
   loopback address. Replacing a login invalidates previous revisions.
   Try each admin against both companies, the viewer against both,
   rapid switching, then sign out. With the viewer, open Alder Mill and
   change to Birch while the drawer loads: only Birch Hall should remain.
   Check that the search, project details and selection reset when changing
   accounts. With each admin, open project 42, go offline, then reconnect.
   Check the list clears and reloads with only that team's record and no
   drawer. Hide and restore the tab; confirm a new list request. Leave it
   visible for 30 seconds and check the workspace access read. A failed
   check must clear the register. Sign out before switching pages. Stop
   the harness, confirm no sessions.
2. For automated verification, execute bind.sql against the confirmed staging
   project using the restricted operator. This enables only the two known
   synthetic workers for 30 minutes. Run
   `node scripts/security/hosted/operator.mjs check`. It rotates the five
   fixture passwords in memory. The child receives a publishable key and
   synthetic logins by pipe, not the operator key. Its private-file test uses
   a fixed two-object reader in the parent. No arbitrary object paths.
3. The verifier edits then restores two notes, creates refresh hints,
   completed research runs and approved **synthetic** candidates, removes
   the viewer from Alder during a subscription, reconnects and signs out.
   The operator withholds a validated Alder Storage reply while the
   synthetic admin removes the viewer. Require a 403 without file contents
   after release and 200 for Birch. The barrier times out closed: if it
   fails, inspect membership before trying to restore. This tests the
   loopback API against staging, not the deployed Render/Edge path.
   Confirm both authors and notes,
   zero sessions and open runs, three memberships, viewer still in Birch.
   With only that viewer's verified UUID substituted for {viewer}, run
   restore-viewer.sql. Run close.sql to expire the two bindings. Verify
   four memberships, zero live bindings, sessions and open jobs. On failure
   inspect actual state before retrying; do not force a reset.
4. Retain fixture audit rows. No provider actions or real research.
   Do not run prepare, migrations, seed, or a full database push to repeat.

## Rebuild review only

The historical sequence was prepare.mjs output, three confirmed test users
(alpha, beta, viewer), seed.sql with reviewed UUIDs, expand.mjs output,
operator prepare for the private fixtures and two bot accounts, and
file-gate.sql. The expansion included a direct Storage read policy that was
subsequently removed. Never leave it in place or allow access before applying
the file gate. No hosted rebuild is authorised here. bootstrap.sql, assert.sql,
platform-test.sql and session-test.sql are local-only.
