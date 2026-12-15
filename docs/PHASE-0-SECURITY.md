# SiteFinder | Phase 0 handover — 12 December 2026

**Scope update · 13 December:** [Current goal](PHASE-0-RELEASE.md#current-goal--13-december-2026).
Earlier requests for real Attio or Gmail sandboxes move to Phase 1.
The [CCS agreement](COMMERCIAL-LAUNCH.md) is a commercial launch check,
not a Phase 0 or rebuild prerequisite. Production remains separately gated.

## 13 December, 08:38 UTC · source changes, local only

After deployment 008633b. With workspace receipts enabled, do not project
an older check as current. Keep the previous date and history; no contact
name, phone or new-uncontacted match. Missing receipt also withholds
the contact. No change to storage rights or the legacy feed. Compare
against source capture, not import completion or a guessed schedule.

Reproduction: Node 22 workspace-access.test.js and mcp-date-filter.test.js
(six passing), standard workspace build. In isolated Chromium intercept
Auth, REST and API for Alder and Birch separately, job 42. Return equal
capture and detail dates; edit a team note. Advance the access response's
capturedAt by one day and leave detail behind. Within one 30-second
heartbeat the phone was hidden and draft unchanged. Close and return
PreviousSiteCheckAt instead of current details. Recheck site displayed
and reopening omitted phone. Advance both dates one more day with a
different fictional contact and no open drawer: list refreshed unaided.
Both passed; simulated data, not an external import or live role change.

## Personal register reviews

13 Dec 02:04 UTC · **read-only staging candidate, not deployed**.
Readback on staging: two tenants, two discoveries, four memberships,
zero sessions, open research runs or active workers. Neither new table
exists. [Optional projection and runbook](../scripts/security/hosted/README.md#synthetic-catch-up).
For the isolated rehearsal use local-expiry.mjs workspace setup with
register-catchup.sql immediately after register-history.sql, before bind.
Loading after bind was refused. Run surfaces.mjs research for both
worker accounts first: the Render checks require reviewed candidates;
an empty research fixture correctly stopped there. Use deploy/staging.mjs
with the read-only switch, map HTTP destinations to the disconnected
Auth/REST gateway and app; run render.mjs visit and the compiled browser
walkthrough with catchup enabled, sockets disabled. Both admins and the
shared viewer in both workspaces passed, including MCP, note reads,
research and outage recovery. Direct queries returned two imports and
one own review per admin, four imports and no reviews for the viewer.
Review inserts denied at REST and API. Cleanup: zero sessions or active
workers. Not a hosted run, timed expiry or live Realtime test.

13 Dec, local candidate. Requires [import receipts](../scripts/tenancy/import-ccs.sql)
and [personal reviews](../scripts/tenancy/register-reviews.sql) on the
full isolated schema, not a production migration. Do not enable on the
hosted synthetic projection. The API requires all three flags
SITEFINDER_WORKSPACE_HISTORY, SITEFINDER_WORKSPACE_IMPORTS and
SITEFINDER_WORKSPACE_REVIEWS set to enabled; read-only Render excludes
the feature. No CRM, delivery or project mutations. A review means that
the user acknowledged a batch, not that every row was opened.

- Reproduce on the blank network-disabled PostgreSQL 17 sf_restore
  after staging/rehearse.sh. Begin a transaction, include staging/identity.sql,
  create the restricted writer as in the catalogue exercise below, include
  the two overlays above and use the three identities, two tenants and four
  memberships from staging/isolation.sql. Seed two workspace_imports per
  contractor with distinct capture and import times. As authenticated,
  set request.jwt.claims sub independently for each identity. Each admin
  and the shared user as member could insert only their latest capture,
  read only their own receipt and join its import time. Foreign, viewer,
  older and reassignment writes denied. Removing the member discarded
  only that membership's review. Rolled back and stopped the cluster.
- Local HTTP API and MCP with simulated Auth and REST: two workspaces,
  same job IDs. Discoveries equal to the saved import, one microsecond
  later and a baseline record. Only the later discovery matched. Save
  via POST /api/workspace/register-review with the exact capturedAt from
  the current receipt: zero remaining. Wrong origin, viewer, supplied
  user ID and outdated capture rejected. Another user had no point,
  not a zero count. The register build and 10 workspace/access cases
  passed. Offline demo exercised both lists, filters and viewer controls.
- 13 Dec 01:59 UTC: exercised the real PostgREST join and GoTrue in a
  disposable network-disabled fixture, not on hosted staging. Reproduction
  for the ad hoc run: use local-expiry.mjs workspace setup; after synthetic
  history, before REST starts, include workspace_imports with authenticated
  reader columns/policy only, then the schema-only pg_dump of
  public.workspace_register_reviews from the blank sf_restore above.
  Use all three flags above only in the isolated API. For both teams
  capture/import at now minus 40/39 days. Sign in twice per admin and
  once as shared viewer. Save the same capture concurrently: both 204,
  one receipt per team, exact joined import time in both sessions,
  search_projects(new_since=review) returns one. Viewer cannot mark or
  see a personal point. Wrong team rejected. Log out locally; first bearer
  denied and second still reads. Reconnect with a later capture/import
  (20/10 minutes ago). Before saving, still one discovery; after saving,
  zero. Status private, no-store. No sessions or active workers left.
- Fresh isolated browser run, same first batch, compiled workspace,
  two signed-in Chromium pages per admin. Route the review POST via the
  fixture bridge and shorten the visible access heartbeat from 30s to
  500ms in the browser only. On page B edit job 42; mark reviewed on
  A. Both teams: update hint in B, unchanged draft, save note, close
  drawer, see saved point and the one later job under Since my review.
  Both sign-outs succeeded. No remaining sessions or active workers.
- Outstanding: hosted review schema, concurrent hosted import,
  review retention/expiry and grants
  review. A personal cutoff covers only recorded post-baseline discoveries;
  it does not prove source coverage. Current design is append-only with
  one receipt per acknowledged batch per member, deleted on removal.

## 15 December · Checking a personal review at the database

On the blank offline overlay the importer also saves a private SHA-256
digest of all active project references with each receipt. The input is
the workspace UUID, batch UUID, the word `active` and the comma-separated
stored keys in C order, separated by colons and encoded as UTF-8. This
covers older active projects omitted from a smaller update. The importer's
separate catalogue check includes inactive history.

The insert policy checks the user, membership, role and latest capture.
An after-insert trigger checks the same actor and membership, takes a
shared lock on the matching licence and verifies the current batch and
active set. The trigger reads private receipt fields with owner rights
and a fixed search path. API roles have no direct execution rights or
access to the digest. An import in progress, a superseded capture or a
different active set blocks the review. Refresh the register and check
the source before retrying. The trigger only checks project references.
The application still checks discovery, changes and contact history.

Run `bash scripts/security/hosted/offline.sh` with PostgreSQL 17 to run
the [personal review cases](../scripts/security/staging/register-integrity.sql)
inside the two-login import exercise. These cases cover real fixture
imports, missing and replaced projects, earlier receipts, a member with
viewer access elsewhere, administrators and removal of a membership.
Hosted review writes remain disabled. The isolated schema requires both
updated overlays. Existing installations need separate compatibility and
release review.

## 13 December · 00:28 UTC · register and agent catch-up

Compiled browser and in-memory MCP, synthetic responses only. For each
workspace give projects 42–48 the same site role, Quantity Surveyor.
Use yesterday for 42–47, mark 47 baseline and 48 future. Set the first
five to no contact, contacted, missing history, queued, contacted with
review hold. Search the role under New yesterday and compare the project
names with search_projects(new_since="yesterday") for each contact filter.
Both teams returned 5 total, 1 no contact, 1 queued, 2 contacted and 2
review; 1 unknown discovery and 1 unknown history across seven. Filtering
Works excluded Works Ltd in exact mode, leaving four. Workspace build
and 11 existing API/register tests passed. No hosted confirmation.

## 13 December · 00:25 UTC · changes to an open workspace

In the signed-in register the initial project response identifies the
selected workspace and role. The existing visible-page access refresh
(30 s interval, 10 s timeout) now compares both. This is not instant UI
revocation. The API checks membership on requests; if a role changes
during a project or note read its final check rejects the stale result.
No new channel, policy, privilege or extra polling interval.

Reproduction: open project 42, edit a note and leave it unsaved.
Deliver an ordinary update, then switch the current member from admin
to viewer. Expect the draft to survive the update only, the drawer to
close on the next access refresh and the reopened note to be read-only.
Restore admin and reopen. Remove membership entirely: the picker must
explain the loss and offer only the other contractor, with no open drawer.
Repeat with the workspaces reversed. Both directions passed with simulated
membership and Realtime responses, using the compiled app, real workspace
API and an accelerated refresh interval. No hosted account changes.

The isolated --workspace run separately passed both admins and both
viewer selections with no sessions or enabled workers left. It exercised
fixed roles, not a hosted role change. The final UI and API build and
workspace access suite passed. Do not deploy the role-aware client
against an older API that omits role or workspace.

## 13 December · 00:13 UTC · site details and contact readiness

The isolated importer now accepts a complete optional Detail object only
with an explicit site_details licence, matching Id and LaId and a boolean
SiteClosed. Use ISO calendar dates. The source capture time is the check
date, not the time a salesperson opened the drawer. Never infer a buyer
or outreach permission from a published name. A marker-only refresh
retains a previous snapshot only for unchanged, active, licensed records.
Unknown status or an absent, invalid or future check date routes nonclosed
records to Site checks needed, not New, no contact.

Reproduced in the isolated 17 overlay below for Alder / Southwark and
Birch / Leeds: same site 42, separate names and programme dates. With a
fresh licence, Detail was denied until site_details was enabled. Both
rejected a mismatched ID and a different area. A marker-only refresh kept
the original date and counted zero changes. Closing the site counted one
change. Changing the contractor without a snapshot cleared the contact,
programme and confirmation. Detail MarkerEmail and Contact were not stored.
No live CCS reads or consent to store real individuals.

Preview drawers: for each contractor, one unchecked site and a different
named contact on site 42. With simulated REST data the API and MCP
search_projects(site_check_needed=true) returned only the unchecked site;
new_uncontacted only the checked one. The workspace build and 23 related
tests passed. The isolated local-expiry.mjs --workspace run with the
updated register-history.sql passed admin note edits and recovery for both
teams, both read-only viewer selections, and zero sessions/active workers
at close. Separate runs, not an end-to-end hosted import. No hosted changes.

## 13 December · 21:30 UTC · reviewed history before import (offline only)

Run `bash scripts/security/hosted/offline.sh` with PostgreSQL 17 and Node 22
on PATH. [Two dedicated logins](../scripts/security/staging/import-recovery.sql)
test the same territory with opposite exclusions. Before this change the
first unreviewed batch succeeded. Now each operator must first bind an
independently reviewed list to its licence. Never infer an empty list from
missing history. The expected SHA-256 input is UTF-8: lowercase tenant UUID,
colon, then unique canonical decimal site numbers sorted as text (C collation)
joined with commas. An explicitly reviewed empty list ends at the colon.
Do not derive approval from the importer's own data. This integrity check
does not verify the operator's decision or the completeness of a real list.

Both logins saw zero new on baseline, one new, one changed and one withheld
on the delta, then no new or changed on an alias replay. Mixed batches
publish only accepted counts; the withheld count is private. Foreign,
duplicate alias, zero-padded, entirely withheld and same-count substitution
cases did not publish or advance the cursor. Six receipts, four projects,
zero leads or CRM links before rollback. This is a **pre-import** safeguard:
it does not remove earlier publications. Stop imports and reconcile existing
rows and ownership separately before changing the reviewed list. No live
history transfer, automatic creation of holds or hosted rollout.

## 15 December · Stored project references in the isolated importer

The [offline importer](../scripts/tenancy/import-ccs.sql) records a private
SHA-256 digest on each licence. The UTF-8 input is the workspace UUID,
a colon, the batch UUID, another colon and the comma-separated stored
project keys in C order. Preserve the exact stored spelling. Include
inactive sites and previous publications omitted from the current batch.
The first import expects no existing projects visible to that licence.

Before the next batch the importer checks the previous digest under the
workspace licence lock. Before issuing a receipt it also rereads the
stored references and compares them with the original set plus the new
eligible references. The [two-login rehearsal](../scripts/security/staging/import-recovery.sql)
checks a same-count substitution, missing older site, additional write
during import, access to the digest and an inactive site's return.

On a mismatch, stop and reconcile the stored history, restored references
and authorised territory with the operator. A change in the visible
territory can also change the set. Never recompute approval from an
unverified restore. The digest covers keys visible under the licence.
It cannot prove upstream completeness, earlier ownership, unchanged
project details or that every active job reached a user's screen.
It is checked at import time. No digest is published to workspace users.
This schema is for a blank offline overlay. An existing installation
would need separate review and a verified starting point.

## 15 December · Optional marker facts in the local importer

The isolated PostgreSQL 17 UTF-8 [catalogue command](../scripts/tenancy/import-ccs.sql)
accepts explicit `ProjectType` labels and `PublicationDate` calendar dates on
the marker. Each date must be valid and no later than the London day of that
batch's source capture. No date is inferred from site visits, details or
discovery. A missing or invalid optional field clears that fact on a refreshed
marker. A project omitted from a batch is left alone. Held markers and
conflicting site identifiers stop the batch before it publishes.

These facts participate in the existing marker comparison. A correction
updates the change reason and keeps the original first-seen time. As with
other changed markers, an existing detail snapshot needs fresh verification
if it is absent from the update. An unchanged replay leaves the change time
alone. A source type or date never permits outreach.

The isolated overlay keeps a separate, workspace-scoped time for the last
observed change to the listed main contractor name or ID. The timestamp
must fall after first seen and no later than the latest update. A new
project or restored legacy row starts without that time. Another field
changing later cannot overwrite it. The field contains no earlier identity.
There is no inferred history or backfill. On an older schema, only a
validated contractor change on the latest update can supply this date.
Permission errors still stop history reads.

See the [two-workspace rehearsal](../scripts/security/hosted/README.md#check-imported-changes-through-the-signed-in-workspace).
Actual feed coverage and source rights still need independent confirmation.

## 13 December · 00:07 UTC · workspace imports (historical, local only)

[Private catalogue command](../scripts/tenancy/import-ccs.sql) for the full
isolated overlay, not a Supabase migration or a change to the live importer.
No HTTP endpoint, global role, secret, worker login, schedule, detail fetch,
automatic deactivation, provider or delivery was enabled. Source rights,
retention and an approved importer identity per customer are still required.

Reproduce on a disposable network-disabled PostgreSQL 17 cluster with the
existing staging/rehearse.sh. Use the empty sf_restore overlay after its
fixture rollback. In one transaction create sf_catalogue_writer NOLOGIN
NOINHERIT NOBYPASSRLS, load the command, and create two separate test
roles. Grant only schema usage and EXECUTE on import_ccs to each.
Insert one enabled ccs_licences row per synthetic tenant, bound to the
role name and a future expiry. For the historical no-hold fixture only,
explicitly attest an empty list as above before running. Use SET SESSION AUTHORIZATION with the
fixture roles only inside this disposable database. No shared connection
or user-provided tenant selector can substitute for this binding.

- Alder / Southwark and Birch / Leeds: call import_ccs with that tenant,
  a new batch UUID, yesterday's timestamp and a JSON array containing Id
  "42", a different Name per contractor, and LaId set to its area. Both
  returned baseline=true, new=0. As operator mark site42 inactive and
  disposition dead, add distinct notes. Repeat one hour ago with site42
  renamed and an extra site 43. Both returned new=1, changed=1. Both
  retained original discovery, disposition and note. Zero leads or links.
- A foreign tenant, mixed-authority batch, old capture, duplicate alias,
  expired binding and direct importer note reads were rejected in both
  directions. Each authenticated member saw only their own two receipts.
- Browser preview: 12 / 4 fictional rows, different update counts. API and
  in-memory MCP using simulated REST responses agreed on independent
  last_import counts; a mid-read change returned 503 for automatic retry.
  Workspace build and 23 related Node tests passed. No live import or
  hosted login. This is not hosted end-to-end proof.

Hold: the small hosted schema does not implement this full projection.
Keep SITEFINDER_WORKSPACE_IMPORTS off there. Review the restricted writer
and per-login grants separately before integration, including dedicated
connections, credential rotation, expiry and revocation of retained data.
Do not deploy this script or treat the recorded batch time as a freshness SLA.

## Register catch-up and project identity — 23:59 UTC

On codex/project-register only. Open the fictional preview, select New
in last 30 days → No contact logged, then New, no contact → Yesterday.
Alder returned 2 then 1, Birch 1 then 1. The selector uses recorded
discovery, not publication or changes. Workspace list/detail responses
now project named fields; raw recipient and provider fields stay out.

Legacy importer only: replay the Deno handlers with synthetic fetch responses
and an inactive baseline row, first seen 1 August. Alternate 42 and site42
between storage and feed. Both preserved the stored key, date and baseline,
and counted zero new jobs. Both forms in one feed stopped before upsert.
Explicit null, empty, malformed or ambiguous Attio selections failed before
provider access. The existing workspace denial test and 17 related Node
tests passed. No deployment or scheduled job change. These legacy changes
do not authorise workspace imports. Reconcile both functions and the shared
helper against the live versions in the release plan before any rollout.

## Live update handling — 23:54 UTC

The synthetic note command now adds a workspace-only refresh hint in
the same transaction. No note text on the channel. While a project is
open, the register shows a pending update instead of discarding the
editor. Normal access checks, tab hiding and sign-out still clear data.
If live updates disconnect the app offers a manual refresh.

Compiled browser with simulated socket events: Alder and Birch each
ignored the other team's update, retained an edited draft on their own
update, refreshed on close, and reloaded after a socket interruption.
The separate isolated --workspace walkthrough with PostgreSQL and Auth
saved and restored each note, read both as viewer and closed all sessions.
Not an end-to-end hosted Realtime or provider result.

## Workspace file delivery — 23:52 UTC

The app, API and browser walkthrough now use the same private file route.
Hosted metadata only: two known objects, one private limited bucket, zero
Storage policies, four memberships, no open sessions, workers or jobs.
Run the [workspace operator](../scripts/security/hosted/README.md) with
separate approval for a hosted proof. With synthetic auth and storage
responses, the real route returned only the explicitly selected file,
denied the opposite contractor and in-flight revocation, and discarded
swapped file bodies. Seven existing session and API tests passed. No
hosted login, file download, storage policy change or deployment.

## Project register handoff — 23:44 UTC

Local on codex/project-register; not part of PR #24. Dedicated workspace
entry redirects to sign-in. Due work is oldest first, with name and role
search. For note edits the app uses a separate, default-off command and
[synthetic extension](../scripts/security/hosted/workspace-note.sql).
After npm run build:workspace, the existing local-expiry.mjs --workspace
walkthrough saved, reopened and restored each admin's team note on site
42. Both viewer selections had no editor. Recovery passed; zero sessions
or workers left enabled. Hosted tests stay read-only for notes. No hosted
note extension applied. Standard build job on codex/workspace-build-ci
is separate and unpushed. Release remains on hold.

## Research decisions — 23:37 UTC

Members and admins can now confirm a research decision via the existing
workspace command. The drawer explains blocked approvals; no provider
write is authorised. Build and 11 tests in workspace-access.test.js and
src/registerSafety.test.js passed. Preview: an ineligible record was
disabled; approving Alder's fictional candidate did not change Birch's
same-ID record. Hosted aggregate read: eight approved records per tenant
with matching tasks. The hosted walkthrough now expects results, unlike
the isolated empty-research walkthrough. No hosted decision made or
hosted app test performed. Still awaiting approvals.

## Workspace follow-ups and isolation — 23:35 UTC

The app now sorts first seen by timestamp within the day. Project history
summarises last contact and the earliest recorded team or email action.
Closed, held and suppressed projects stay out of the fresh call list.
No new sends, subscriptions, CRM writes or production edits. MCP adds
action_due_by, last_contact and next_action. Preview: four due actions in
Alder and one in Birch. Build passed. The isolated signed-in walkthrough
used real GoTrue, PostgREST and PostgreSQL: project 42 showed no contact
for Alder and a logged call for Birch for both admins and the shared
viewer in each. Correct notes, outage recovery, empty research and logout
passed; zero active sessions or workers at finish. Not hosted proof.

Read-only hosted staging: two workspaces, four memberships, two projects,
two notes, no sessions or enabled workers, no first_seen_at or outreach
tables. [Staging history](../scripts/security/hosted/register-history.sql)
not applied. The hosted walkthrough, account rotations, provider access
and publishing the new branch remain separate approvals. Release HOLD.

## Signed-in register recovery — 23:22 UTC

The new app now loads team notes separately from project data, clears
records during outages and retries transient project/access failures.
It subscribes only to workspace refresh hints and reloads under user
authority. Expired and rejected requests are not retried as outages.
The [isolated walkthrough](../scripts/security/hosted/README.md#offline-first)
passed all four routes through the compiled UI: both contractor admins
and the shared viewer in each workspace. Each opened its own note on
project 42, recovered from an injected 503 without losing the project
search, loaded the empty research view and signed out. Zero remaining
sessions or active workers. WebSockets blocked in this walkthrough;
the new UI's live resubscription and hosted sign-in remain unverified.
No hosted edits, providers, deployments or release.

## Workspace app — 23:18 UTC

Local branch codex/project-register at 4b80062; not on the reviewed PR or
Render. [Workspace app instructions](../mini-crm/README.md). Build passed.
The compiled sign-in page loaded on loopback using the staging URL and
publishable key only. Read-only staging totals: two test workspaces, four
memberships, five synthetic accounts, two project 42 records, two notes
and no sessions. No account changes. The new app sign-in still needs an
approved three-human-fixture password rotation, a walkthrough for both
admins and the shared viewer, logout and idle verification. The 23:01
browser run used the earlier register, not the new app.

Fictional preview: Alder company drawer to three projects; role filter to
three surveyors; contact gaps to three jobs. Switched to Birch and saw
its own contacts. Opened candidate evidence in both; Alder's candidate
was absent after switching. The UI does not claim a research candidate
is assigned to a site. MCP synthetic exercise: first-seen order, contact
filter, role, missing contact and unknown history; five focused Node tests passed.
Neither exercise is a provider or live tenant test. No approval to push,
deploy, backfill, run external integrations or onboard customers.

## Approved rerun — 23:01 UTC

[#24 at f6a7a25](https://github.com/gregclarkgsd/sitefinder/actions/runs/49037312492)
passed all four checks (142 Node, 141 worker, Deno and 83 pgTAP).
Staging only: applied synthetic_session_token_expiry at 20261212225824,
verified function source, fixed search path and restricted execute grants.
No warning/error security advisor results. Ran the hosted operator check
per its README. Both contractor logins passed RLS, API, MCP, files, worker
review and reconnect. Two refresh events per contractor, zero foreign.
Viewer lost Alder only, then restored after logout. Chromium passed search,
drawer, offline/online and viewer switching on the loopback register.
Using the active viewer in a transaction, valid simulated expiry showed
two projects; missing, null, string, current-second and past expiry denied
projects, notes and memberships. Not a timed hosted JWT expiry.
Interrupting the browser harness left a viewer session; rotating only that
synthetic viewer password closed it. Final readback: four memberships, two
private files, 16 synthetic candidates (14 before), no sessions, active
workers, open jobs or storage policies. No production or provider changes.
The [release hold](PHASE-0-RELEASE.md) still applies.

**Applied and verified:** Site Finder production permissions fixes, including restrict_client_table_privileges (20261212192646). Leaked-password protection enabled and verified on the existing plan. No app release, schema history repair, second tenant, outreach activation or automatic backfill.

## Release comparison — 22:47 UTC

**Hold.** [Release plan and exact source comparison](PHASE-0-RELEASE.md):
ten active functions, two missing from #24, no exact sender rollback in
either reviewed branch. Read-only version/name check still matches the
29-record before state. No ledger or configuration changes. The local
preflight now checks SQL bytes and rejects non-baseline files in frozen
mode; gateway tests require an explicit flag in each local section.
142 Node tests, app build and isolated hosted-policy rehearsal passed.
These follow-ups are not in remote CI at 03f0057.

## Concurrent startup — 22:43 UTC

**Hold.** [Two fresh local stacks passed](PHASE-0-STAGING.md#concurrent-realtime-startup--local-only-2243-utc)
after reproducing and addressing an early connection refusal. Hosted
evidence still pending. The last remote checks apply only to 03f0057.

## Browser and subscription checks — 22:38 UTC

**Hold.** [Local browser and Realtime checks](PHASE-0-STAGING.md)
passed for both contractors after session isolation and test-runner
changes. One earlier Realtime cold-start failure remains unexplained.
139 app tests and build passed. Hosted repeat and further PR update await
approval; no production or provider actions. The release gates below
remain open.

## Token lifetime — 22:21 UTC

**Hold.** Local real-token tests reproduced a brief post-expiry direct
read of an own-workspace row, not a foreign row. The [staging-only fix
and test evidence](PHASE-0-STAGING.md#real-token-expiry--local-only-2221-utc)
are local pending review. No staging or production update. The green PR
below does not cover this or the register follow-ups. The hosted rerun
requires approval and a verified idle synthetic project.

## Review push and local follow-up — 22:06 UTC

[Draft #24](https://github.com/gregclarkgsd/sitefinder/pull/24) now has the
walkthrough fixes at 03f0057. [All four checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49031915926)
passed, including the clean reset and 83 database checks. Existing workflow
only. No merge, deployment, production replay or integration changes.

The [workspace continuity follow-up](PHASE-0-STAGING.md#register-continuity--2206-utc)
is local only. Do not treat the green PR as proof of these later changes.

## Signed-in walkthrough and local retest — 22:00 UTC

Production, read-only: the register, default filters and one project drawer
loaded after sign-in. Contact, source, programme and the Attio link were
visible; the external record was not opened. No saves, CRM activity or sends.
The live list showed 1,445 active projects. The completed 02:00 import
recorded 1,444, three new, five changed and zero detail errors. These are
different snapshots. A count difference alone does not identify a missing
project. Render reported a stale marker cache despite a healthy listener.

Local only: preserve a good snapshot on bad feeds, signal staleness, order
and count paged reads, show newest known discovery first, recompute calendar
estimates independently of CRM sync, and disable outreach on incomplete
history or suppression reads. Check prior email activity at approval and
send claim. Discovery is not a source publication date; programme estimates
are not site progress. The changes do not reconcile other contact channels.

129 Node tests, app build, 141 worker tests, Edge type checks, three Deno
tests and both offline database rehearsals passed. Draft #24 at 69c375c
passed all four existing checks, **before** the local walkthrough fixes.
New review push and expanded workflow permission are separate decisions.
No deployment. Check the 13 December 02:00 UTC scheduled run read-only,
then compare the cache and schedule timestamps with the completed run.
Do not manually trigger a sync to prove success.

## Clean install fix — 12 December 2026

**Review only; no production replay.** [PR #24](https://github.com/gregclarkgsd/sitefinder/pull/24)
retains the existing CI workflow. Expanded tests also run locally.
The [bootstrap](../supabase/migrations/20261212192645_bootstrap_ccs_import_access.sql)
is deliberately ordered one second before the existing privilege assertion.
It grants the service role the required reads, writes to the three feed
tables and inserts for the invoker queue trigger. No client grants, RLS
changes, default privileges, jobs or edits to applied SQL. Already provisioned
upgrades return unchanged. Missing access with existing users, feed or
checked business rows, tenants or cron jobs aborts for manual review.
This is an importer baseline, not an audit of every worker or provider.

Run `node scripts/security/fresh-replay.mjs` with locked dependencies and
Docker. The disposable copy uses the checked-in SQL without injection,
disables automatic exposure, runs start/reset, lists migrations, checks
error-level security advisors and pgTAP, and rolls back a synthetic import.
Use `bash scripts/security/hosted/offline.sh` with native PostgreSQL 17 to
check upgrade grants, restore, isolation and concurrent claims, and
`bash scripts/security/hosted/ci.sh` for offline staging policies.

Local retest: CLI 2.110.0 started and reset with 32 paired versions,
zero error-level security advisor findings and 83 passing pgTAP checks.
The synthetic import and same-ID update produced one lead, zero
communications, and no remaining fixture rows or cron jobs after rollback.
Both offline suites passed, including the existing-install no-op and failure
on missing UPDATE, four concurrent claimants, and both synthetic contractors.
122 Node tests and the app build passed. This is not hosted release proof.

Keep the 30-version [history repair](SUPABASE-MIGRATION-REPAIR.md)
separate from both pending versions. An out-of-order local file is not
permission to push schema or mark it applied on production.

### Prior failure — 21:29 UTC

**Hold.** [PR #24](https://github.com/gregclarkgsd/sitefinder/pull/24)
uses the existing workflow. The expanded CI definition is on the local
security branch only, pending workflow authorisation. At 6705bda the app,
worker and Deno jobs passed; the unmodified database replay failed.
Do not merge, deploy or mark the ledger repaired.

The pinned CLI 2.110.0 (Postgres image 17.6.1.143) created tables without
inherited service access. The migration at 20261212192646 correctly stopped
on ccs_projects. The earlier 2.117.0 / 17.6.1.167 local path inherited broad
grants, explaining the different result. Pin the runner; do not enable
automatic table exposure as a workaround. See [Supabase grant guidance](https://supabase.com/docs/guides/api/securing-your-api).

The former temporary SQL injection was removed. The historical SET LOCAL
warning during CLI replay remains; do not assume that timeout was enforced.
Keep the original CI job as a release gate.

Production cron and the last completed sync were checked read-only; that run
predates the fix. Check the 13 December 02:00 UTC run separately.
[Sandbox steps](PHASE-0-SANDBOX.md) await separate approval.

## Readiness decision — 20:03 UTC

**No second tenant or deployment yet.** The repeat production check saw
10/10 tables with RLS and required reads, zero structural grants to browser
roles and no signed-in writes to the three import-controlled tables. The last
successful import (02:00:32 UTC) predates the change. The migration guard
matched the expected before-state: 29 remote and 30 baseline local versions,
plus the pending membership migration. No history repair performed.

At 20:02 UTC, [Site Finder → Authentication → Email](https://supabase.com/dashboard/project/oihmehqrwdvajzyxvuhz/auth/providers?provider=Email)
showed “Prevent use of leaked passwords” enabled after saving and reopening
the panel. The security advisor no longer returned auth_leaked_password_protection.
No plan change or other authentication setting change. No production signup
or password reset was performed.

### Hosted test — 21:03 UTC

[Two synthetic contractors passed](PHASE-0-STAGING.md#project-ui-and-reconnect-checkpoint--2103-utc)
using real staging Auth, PostgREST, Realtime and private test files with
loopback API, MCP, shared read-only project components and two scoped research
workers. Subscription revocation and explicit reconnect passed.
Direct file downloads were removed after a same-user logout failure.
No production deployment, CRM writes or outreach. Staging signup closed,
test sessions and worker bindings closed. The hosted setup is not the full
application or an approved migration target.

### Worker isolation — 21:10 UTC

Both local worker fixtures rejected foreign approvals, unlabelled manifests,
same-ID domain substitutions and an approval change during the claim. No
live providers tested. Sandbox permissions are outstanding.

### Foreground session renewal · 13 December 01:10 UTC

Local signed-in build only. A changed access token previously cleared the
picker and editor on every renewal. The browser uses the Supabase
[session ID](https://supabase.com/docs/guides/auth/sessions) for UI continuity
only. The [auth callback](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)
does not issue queries. Membership and the selected role are re-read
separately. Missing session identity forces a fresh picker. No change to
token lifetime, server authorisation, DB grants or browser storage.

Reproduction: build the standard workspace UI, intercept all browser
requests with synthetic responses and block sockets. For both admins sign
in with a 110-second fixture session, open project 42, edit a note and
advance the browser clock 31 seconds. Return a new token for the same
user and session, hold /api/workspace/access and verify the editor is
hidden. Release matching role and workspace. Both drafts survived and
the explicit save used the new token once. Repeat with downgrade (Alder),
removal (Birch), different session ID for the same user (Alder), or a
mismatched access response (Birch): no draft or save survived.

For delayed responses advance 24 seconds before opening the drawer, then
7.5 seconds with the request outstanding. Return 401 from the old request
after renewal. Alder's detail GET retried with fresh credentials. Birch's
note PUT was not replayed; the app showed the unconfirmed result, re-read
the note and kept the draft. These are browser/SDK scenarios with mocked
transport; live expiry, Realtime and storage are separate gates.

### Workspace picker recovery · 13 December 01:29 UTC

The signed-in picker now reads current memberships before displaying the
choices after a switch. It clears on hide/offline, cancels superseded reads,
refreshes while visible every 30 seconds and retries interrupted reads.
No automatic fallback to another contractor. The selected board uses its
own role heartbeat and verification on token renewal. This is not instant
revocation: server-side checks on every request remain essential.

Reproduce with the standard compiled workspace bundle and intercepted
browser requests: return both synthetic memberships, choose one, drop it
before switching and confirm only the other is offered. Restore, then hide
and hold the next tenant list, hide again, remove the membership and release
the stale response after the new one. Toggle offline and online. Return an
empty tenant list on the next poll, then restore both on the following poll.
Revoke the selected role at /api/workspace/access (403), then return 401 on
the next directory poll. Both directions passed: no stale choice, no
automatic project load and final sign-out. These changes were simulated.

Separately, `node scripts/security/hosted/local-expiry.mjs --workspace`
with local Auth, PostgREST and real workspace API in a network-disabled
Docker stack passed both admin and both viewer selections, note access,
outage recovery, research and logout. Zero sessions or active worker
bindings remained. No hosted update or password rotation.

### Remaining release gates

1. [13 December production feed readback](PHASE-0-RELEASE.md): the import
   completed with zero detail errors. Stale cache recovered on a signed-in
   list read. One overnight project absent from the later source. Repeat signed-in
   reads after any approved release. Do not run an import manually or trigger outreach.
2. Keep provider access disabled. Retain simulated checks for both contractors.
   Real Attio and Gmail tests are Phase 1 integration gates, not Phase 0
   prerequisites. Do not use GSD accounts or buy test seats.
3. Confirm historical ownership, authorised workspace scope, a masked recovery
   rehearsal with explicit approval, quarantine and reconciliation. No
   production data in this synthetic project.
4. Resolve the migration ledger, Edge source and environment differences,
   service credentials and provider scopes in a reviewed release plan.
   No repair or database push authorised.
5. [Hosted read-only walk](PHASE-0-RELEASE.md) passed on 008633b at 09:49 UTC:
   direct/API/MCP expiry, renewal and logout, plus Chromium private file,
   note, research and recovery for all four selections. Zero sessions,
   active workers or open runs afterwards. The [hosted browser interruption](../scripts/security/hosted/README.md#hosted-browser-interruption-and-worker-exercise)
   passed both directions using the loopback client, in-flight revocation,
   real hosted Realtime and synthetic workers. At 12:18 UTC the deployed
   ace4abb client also passed both directions after correcting an initial
   marker ordering assumption. See the release record for precise coverage.
   Revalidate the final production candidate separately.

### Checking the workspace register against an import

The workspace importer writes every accepted site as active. Older
publications can remain visible. Before applying any search filter or
saving a personal review, compare the full active count with the latest
accepted batch. A smaller register needs investigation. A larger one can
be legitimate. If the receipt or its counts change during the read,
refresh before reviewing. Leave the saved review point in place.

The browser and agent require the row count, unfiltered coverage total
and response total to agree on a full register read. Repeated site numbers
including aliases such as 42 and site42 invalidate the list. The browser
clears the list and offers a manual retry for a failed integrity check.
These checks cannot detect one valid site replacing another with the same
counts. They cannot demonstrate that the original feed was complete.
Reconcile the source and any deliberate removals separately. Do not run
another import to investigate a gap.

### Checking a legacy feed difference locally

The [stored import comparison](../scripts/security/import-counts.sql)
returns counts from a single database snapshot. It requires separate
permission on a live source. The [local exercise](../scripts/security/rehearse-import-counts.mjs)
uses disposable PostgreSQL 17 tables with fictional data and no network
listener. Run it with `node scripts/security/rehearse-import-counts.mjs`.

1. Treat missing results, `visible=false` or a null receipt as unresolved.
   The check looks for one completed, internally consistent run since
   the most recent expected 02:00 UTC slot. It also checks for unfinished
   or overlapping runs. Confirm the actual schedule separately.
2. Compare the receipt total with both active counts. Check missing keys
   in both directions even when totals agree. Investigate noncanonical
   references, numeric aliases and differing dates or closure flags.
   The join uses the original stored references and never merges aliases.
3. Check receipt and active detail errors, unknown closures and observations
   outside the run. An error or timing difference needs investigation.
   A stored match alone cannot establish source publication time, the
   contents of the later marker feed or what a signed-in user saw.
   Compare those separately under their own access permissions. Never
   trigger an import to settle a discrepancy.

The signed-in legacy Projects screen checks the entire target list against
the active import in both directions. The review point stays put if the
receipt, feed, active records or active schedule disagree. A stored ID of
`42` and a listed ID of `site42` flag a reference check even though the
number is the same. Never transfer history on that evidence. Repeated or
invalid references stop the comparison. Inactive rows are outside this check.

The unfiltered legacy `/api/projects` read includes `scheduleComparison`.
Legacy MCP `sitefinder_status` and `search_projects` expose the same counts
as `target_schedule_comparison` for the entire target area, even if the
search returned no matches. These fields stay off public health responses
and workspace reads. A null comparison means unavailable. A stale read
cannot establish a match.

- `matched` and `markersOnly` cover the target marker list.
- `scheduleOnly` counts active schedule entries missing from the entire
  marker file. `outsideTarget` counts active schedule entries still in that
  file but outside the legacy area. Neither establishes closure.
- `markersReadAt` and `scheduleReadAt` are separate cache read times in
  Unix milliseconds. Compare them with the source publication time and
  nightly run separately. A cache read does not date the source.

The server compares existing schedule and marker caches. The legacy
browser can additionally compare its authorised project history. Agents
receive no additional access to that history. Run
`node --test legacy-feed.test.js server-access.test.js` for fictional
examples. Live production counts and a signed-in read after any approved
release remain separate requirements under gate 1.

## Immediate containment

- Supabase recorded [harden_legacy_access](../supabase/migrations/20261212190930_harden_legacy_access.sql) at version 20261212190930. Stored SQL matched the local script after normalisation. Never replay to align timestamps, install #23 alongside this fix or run a blanket database push.
- The four legacy batch tables had anonymous and authenticated grants. Twelve older tables had anonymous read policies. Five reporting views used owner permissions. The current app does not reference these names. The 24-hour edge-log sample found no corresponding legacy REST paths, scratch names, or GraphQL requests; this cannot rule out earlier activity, direct connections, indirect access, or other clients. Preserve logs and have the data owner assess historic access separately. No customer data needed in this repo.
- Production readback: zero public tables with RLS disabled (was four), zero anonymous writes, public schedule read retained. No browser grants on 21 quarantined objects; service reads retained on all 21. Five views use invoker rights and four trigger functions have pinned paths. No error-level security advisor findings. No business rows changed by this migration.
- Follow up: review GraphQL visibility (schedule and signed-in surfaces), extension placement and intentional policy-free tables. Review historic access separately.
- Both scheduled jobs unchanged. Last confirmed successful import preceded the fix (02:00 UTC). Signed-in reads passed. Verify the next scheduled import and stale Render marker cache without triggering outbound actions. A passing health endpoint is not an end-to-end test.
- If an authorised consumer fails: stop that consumer and inspect its access requirements. Roll forward with a narrowly scoped server role or private wrapper, never reinstate broad anonymous grants. No business rows are modified. Keep the capture of original grants and policy definitions in restricted operational records, not client assets.

## Reproduction and release gates

The offline fixture under scripts/security (excluding hosted/) is for a **disposable, blank PostgreSQL 17 cluster only**. It bootstraps client roles, checks the clean and legacy layouts, repeats the migration, asserts grants/view behaviour, tests schedule visibility and a service write, and rolls back. See CI for the container command. The local native PostgreSQL fixture passed. See [staging results](PHASE-0-STAGING.md) for the subsequent offline restore, pgTAP and Deno runs. The isolated Docker database reset applied all 31 migrations, installed no jobs and passed 80 pgTAP checks.

Local checkpoint: 121 app tests and 141 worker tests passed. Both builds passed. Full npm audits passed at the earlier clean-install checkpoint with lifecycle scripts disabled; no dependencies changed in the [worker isolation follow-up](PHASE-0-STAGING.md#research-worker-file-isolation--local-synthetic). CI runs Node 22; verify there too. The worker pins css-what 8.1.0 for both selector paths; retain the HTML/XML crawler tests when updating that override.

## Rebuild baseline

- Branch codex/phase-zero-security from cf6d8a0. Includes only the history and drift-guard commits from PR #11; the PR's Edge Function changes remain separate. New local guard changes are not deployed; see the Edge environment release blocker in the staging notes. Five non-cron SQL files match the stored statements after trimming surrounding whitespace and trailing semicolons. Two cron versions intentionally contain only comments and SELECT 1. Never enable outbound mail as a side effect of replay.
- The read-only before-state check recognised 29 remote entries, 30 baseline files and the security migration already paired. Twenty old version mappings and one local-only schedule entry remain; see [migration history](SUPABASE-MIGRATION-REPAIR.md). The guard now rejects duplicate future versions. This is not a repaired ledger or full schema equivalence test.
- Preserve local cab5aa3 (NexaCRM), the separate iCloud edits and human-copy worktree. Keep vendor archives/keys out of Git. Do not combine the #8 scheduled send path or replace the inactive scheduled-job files. No merges or branch deletions.
- [Workspace membership](TENANCY.md) adapted from #12 is pending; the separate revoke-only change is live at 20261212192646. Local PostgreSQL tests passed. No legacy business data was assigned or migrated.
- Next gate: keep hosted testing synthetic and outbound jobs disabled. The [offline rehearsals](PHASE-0-STAGING.md) include a limited synthetic legacy transfer. A masked restore requires separate approval. Test #12/#13 tenant model against both upgrade and clean builds, explicit ownership assignment, dual memberships, revoked access and tenant-bound web/API/MCP/workers. No customer two until all pass. GSD is workspace one; geography, trade and targeting belong to workspace profiles.
