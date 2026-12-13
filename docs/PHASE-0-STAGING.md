# Phase 0 security and isolation — 12 December 2026

**Hold tenant two.** Production changes limited to approved security settings. Local staging uses PostgreSQL 17.10,
stubbed Auth identities and synthetic fixtures. No hosted branch, production backup,
secrets, real customer records or provider calls were used in those fixtures.

## Combined revocation — 13 December 2026 09:52 UTC · isolated only

`node scripts/security/hosted/local-expiry.mjs --concurrent` on Node 22,
network-disabled Docker (see [runbook](../scripts/security/hosted/README.md#offline-first)).
For each removal direction the same five sessions exercised both worker
claims, synthetic candidate review and the shared viewer's project,
research and file reads. During each outage the viewer lost one membership
after the file handler authorised the request but before its simulated
Storage response returned. Both responses were empty 403s. All six human
socket reconnects completed automatically. The original viewer token saw
only the remaining company's markers, database row, file, research, API
and MCP results. Both restores passed; no sessions, enabled worker
bindings or test containers remained. No live Storage, hosted account,
browser or provider in this run. Not a production release decision.

09:54 UTC · prepared a [hosted operator barrier](../scripts/security/hosted/file-barrier.mjs)
for the next approved five-account run. Rehearsed locally using Node 22
fork IPC with a two-response parent and the real synthetic file route
bound to loopback. Return the expected fixture on the first request,
then wrap the second with revokeDuringFile. With a mock membership
removed on acknowledgement, observed 200 then 403 without content.
With an incorrect second fixture the check failed and the membership
was not changed. No hosted worker window opened.

## Concurrent Realtime startup — local only, 22:43 UTC

The new [concurrent test](../scripts/security/hosted/README.md#offline-first)
started all three subscriptions together. Before the fix one stack passed,
then all three upstream sockets in another returned ECONNREFUSED before
the first marker. No induced outage yet. The Realtime v2.130.0 entrypoint
seeds before launching the final server; the earlier HTTP probe allowed
any status below 500 during bootstrap. The reproduced failure was a local
listener availability issue, not proof of a hosted fault. The earlier
unclassified run cannot be diagnosed retrospectively with certainty.

Now require the final server startup marker and a successful /healthcheck
with body ok, then verify per-client database readiness and actual inserts.
Two consecutive fresh, network-disabled stacks passed after this change.
Both revocation directions per stack: four outages, 12 automatic reconnects.
Exact marker IDs and tenant order matched, including no viewer events for
the removed contractor after reconnect. Four memberships restored, zero
sessions or live bindings on each run. No leftover fixture containers.
140 Node tests passed. This is not a reliability guarantee or hosted test.

## Realtime retest — local only, 22:38 UTC

One cold start returned CHANNEL_ERROR on all three sockets before the
first marker. No outage had been induced. Cause not established. A fresh
run passed. The harness now verifies the first subscriber receives a real
INSERT before opening the other channels and reports redacted service error
categories on failure. Both removal directions passed after that change,
including all three simultaneous automatic reconnects in each direction.
This serialises startup only; it does not prove concurrent cold-start
reliability, and a future initial connection failure still fails the run.

## Browser expiry and account replacement — local only, 22:35 UTC

The [two-tab Chromium test](../scripts/security/hosted/README.md#offline-first)
uses the read-only React staging register and an isolated local GoTrue,
PostgREST and Node workspace API. A previous tab could address the harness's
single replacement session. Fixture reads and logout now require the
original login revision, and the session is rechecked after reading the
response body. Passwords and Supabase tokens stay out of the browser.
The final test made no external page requests after removing a Google Fonts
import from the shared stylesheet. Local Inter/system fonts remain.

For both teams, the old viewer tab was denied after an admin signed in.
Real 30-second token expiry cleared the open drawer, table, populated
search and workspace selector. Observed clearance within 479 ms for Alder
and 192 ms for Birch, measured by browser assertions, not a timing guarantee.
Detail rereads were rejected and sign-out succeeded. Zero sessions and live
worker bindings remained. Local file-response tests covered stale revisions
and late bodies with an HTTP double. 139 Node tests, build and five-user
token lifecycle passed. This is not evidence for deployed browser Auth,
background timer precision, hosted Storage, or the pending staging rerun.

## Automatic subscription recovery — local only, 22:29 UTC

The [network-disabled rehearsal](../scripts/security/hosted/README.md#offline-first)
exercises real Auth, PostgREST, PostgreSQL logical replication and Realtime.
An initial run joined channels but missed markers. Both local and hosted
test helpers now await the database subscription as well as channel join.
The updated hosted helper has **not** been run on staging.

Two runs dropped the TCP sockets for both admins and the shared viewer.
While disconnected, an admin removed the viewer from Alder in the first
run, Birch in the second. All six connections recovered without manually
resubscribing. For each run, each admin received two own markers before
and two after, the viewer four before and two for the remaining workspace
after. Exact IDs and order matched. Each re-read returned just the expected
tenant for project 42. The separate admin subscription and foreign insert
checks also passed. Restored four memberships, zero remaining sessions
and enabled workers. No ports or external providers.

This is SDK and database evidence, not hosted browser recovery. It does
not guarantee delivery during outages. The read-only register separately
refetches on browser reconnect; it is not driven by these subscriptions.

## Real token expiry — local only, 22:21 UTC

The [offline expiry rehearsal](../scripts/security/hosted/README.md#offline-first)
uses GoTrue, PostgREST and PostgreSQL with the staged schema and real app
routes. No hosted migrations, project links, browser sessions or external
services. Storage tables are stubs. This does not certify hosted behaviour.

Before the fix, API and MCP refused expired tokens but the first direct
PostgREST project query still returned Alder's **own** row about 3.5 seconds
after the last token expired. That assertion halted the run. This is not
evidence of a cross-tenant read or a measured grace-period duration.

The separate [staging proposal](../scripts/security/hosted/token-expiry.sql)
checks numeric JWT expiry against each statement's start in addition to
session ownership and lifetime. It has not been applied to a hosted project.
Local SQL tests rejected missing, invalid and past timestamps. With five
real 30-second tokens, both admins, shared viewer and two workers passed
the relevant direct reads before expiry, denial afterwards, renewal and
denial after logout while renewed tokens were still in date. A second
pass verified the original tokens could not read again after renewal.
Both project
lists, detail, access, MCP searches and research workflows passed. Cleanup
verified zero sessions and enabled workers. No production change.

## Local browser rehearsal — 22:10 UTC

The [loopback rehearsal](../scripts/security/hosted/README.md#offline-first)
uses the staging React entry point with synthetic HTTP responses, no Auth
or database. Both records have ID 42. The shared viewer had no default;
opening Alder then selecting Birch during a delayed detail read showed
only Birch detail and cleared the search. A denied detail request originally
left the city in the search and claimed zero projects. Both now clear the
search and show unavailable, then refresh correctly. Each admin saw only
their own option and an empty placeholder. Offline emulation in the test
tab removed the drawer and list. Reconnecting fetched the correct workspace
with the drawer closed. The visible register cleared on a simulated 401 at
the next periodic check for both contractors. Signed out and stopped server.

135 local tests and the app build passed, including a stalled-list timeout
and late-response test for both workspaces. This is not a test of hosted
expiry, production, or Realtime reconnect. No hosted accounts changed.

## Register continuity — 22:06 UTC

**Local only.** Both contractor fixtures passed delayed and cancelled reads,
tab hide/restore, reconnect, incorrect workspace, expiry, access denial,
service failure and a hanging access check. The read-only register clears
the drawer, list and search on interruption. It fetches anew on return and
checks the selected workspace after 30 seconds of visibility (10-second
response timeout). Browser timers may be delayed. This does not provide
instant removal or erase data already received. Release still needs real
browser and hosted expiry tests, including Realtime recovery.

The API tests cover short pages, duplicates, premature end, foreign rows
and revocation after 500 rows. Preview responses recheck membership and
member/admin permission after reading the preview. No send route added.
Run `node --test workspace-access.test.js src/workspaceRegister.test.js`.
133 Node tests, app build and standalone register bundle passed.

Read-only staging check: three expected migration versions, two workspaces,
two projects, five synthetic identities, four memberships, RLS on 10/10
public tables. Zero sessions, open jobs, live worker bindings or Storage
policies. No accounts changed. The verifier includes the new access route;
its hosted rerun is outstanding. Follow the [runbook](../scripts/security/hosted/README.md).

## Research worker file isolation — local, synthetic

Reproduce with Node 22 in `services/research-worker`: `npm run check` and
`npm run build`. The CLI fixture runs against loopback with no provider keys.
See [workspace provisioning](../services/research-worker/README.md#run-one-reviewed-sitefinder-queue-request).

- Reproduced the snapshot writer dropping the workspace ID; the reader
  rejected its own output. Fixed the writer and round-tripped synthetic
  Attio and Pipedrive exports for Alder and Birch with identical people data.
  Opposite-workspace and legacy consumers rejected the scoped files.
- Both contractors accepted their own reviewed pilots and company identity
  mappings, and refused missing or foreign workspace labels. Eight negative
  CLI preflights (queue or cleanup, missing or foreign, both contractors)
  made zero HTTP requests. Each valid empty queue made one scoped claim.
- Changing a valid same-workspace approval during claim stopped each run
  before research. The worker compares the original three manifest digests
  on re-read and the captured company bytes against the claimed targets.
  Scoped workers require an explicit HTTPS crawler contact page and no
  longer inherit GSD's default worker or crawler name.
- Labels and digests are not signatures. They do not verify the provider
  account, reviewer authority, rights to raw company imports, or ownership
  of a configured contact page. No real provider or website contacted.

## Project UI and reconnect checkpoint — 21:03 UTC

- The read-only register now uses the same React table and drawer as the main
  project page. Staging Auth stayed server-side in the loopback harness.
  Each admin had just their own workspace option and saw their own project
  42, contractor and location in both the table and drawer. The viewer
  received both options with no automatic selection. Switching with the
  drawer open cleared it; London returned zero Birch rows and Leeds one.
  Rapid Alder/Birch/Alder finished on Alder, with the search reset. Switching
  accounts or signing out cleared project state. No deployed UI was changed.
- An active viewer subscription received both contractors' markers. Removing
  Alder blocked its next marker while Birch continued. After an explicit
  disconnect and new channel the viewer again received only Birch. Both
  admins still saw exactly their own two markers. This tests INSERT events,
  not automatic outage recovery or reauthorisation of other event types.
- Five real logins passed the full hosted verifier. Final totals after
  repeating: 14 completed synthetic research runs, 14 approved candidates,
  both notes restored, four memberships, zero active sessions, open jobs
  or enabled worker bindings. No provider credentials or calls.
- The legacy app now keys state by signed-in user, ignores historic browser
  note/save keys, stores local preview changes separately, cancels obsolete
  loads and does not show sample projects on cloud errors. Previous browser
  keys are **not deleted**; review retention separately. 121 app tests and
  the build passed, including both editable and read-only component rendering.
- Limit: the staging UI does not prove the deployed legacy login, all direct
  database queries, web session expiry, or safe handoff for active writes.
  Keep the legacy SPA disabled on workspace servers until these are covered.
  See [browser steps](../scripts/security/hosted/README.md).

## Expanded hosted checkpoint — 20:54 UTC

**Two contractors passed the tested staging paths. Production remains on hold.**
This was the separate Frankfurt project below, plus local server code in
workspace mode. No real contractor data, CRM mutations or messages.

| Boundary | Evidence | Limit |
| --- | --- | --- |
| Projects | Both admins saw only their own project 42 and note. Company/location filters, edits, author checks, API list/detail and MCP searches passed. | Test schema, not production records. |
| Access | Five real staging logins. Shared viewer required explicit selection. Revoking Alder denied subsequent note, API, MCP and file reads there; Birch still worked. Both admins and workers lost access after logout. | Local simulations denied expired sessions, wrong owners and unassigned accounts (including attempts to self-enrol with either contractor). Not a timed JWT expiry test. |
| Browser | Loopback harness showed each admin only their own list, detail and file. Shared viewer could switch, rapid switching kept the final selection, logout denied reads. | Single test session, not the deployed UI. The legacy bundle remains unavailable in workspace mode. |
| Realtime | Two markers received per admin, zero foreign. Foreign inserts denied. Only workspace_refresh is published; no project data. | Does not test all reconnection or in-flight cases. |
| Research | Two scoped workers processed the same company identifier with different domains. Denied wrong targets, foreign claims, human claims, second claims, worker project reads and foreign or viewer approval. Own approvals never authorised CRM writes. | Synthetic ingest through real handlers, no live crawling. |
| Providers | Both contractors passed offline Attio and Gmail previews, claims, wrong dispatcher rejection, callback and receipt replay checks. | [Rollback fixture](../scripts/security/staging/both-providers.sql), not live provider integration. |

**File finding and correction.** After sign-out the same direct URL returned
the caller's own synthetic file for both companies, even with a zero cache
lifetime. Fresh URLs and listings were denied. No cross-company read was
observed; cause and previously cached URL invalidation are unproven.
Removed direct Storage access. The local test endpoint checks session and
membership before and after a fixed-object server read, returns private,
no-store and discloses no URLs. In repeated tests with new sessions direct
access failed, including identical and fresh paths after logout. This is a
test gate, not approval to enable general uploads or downloads.

**In-flight reads.** Workspace list and detail handlers recheck the selected
membership immediately before returning data. Local tests for both companies
simulate loss of membership during a read, including after 500 rows, and a
second membership appearing mid-request when none was explicitly selected.
No buffered project rows were returned in these cases. Not a guarantee after
response transmission begins.

Staging-only additions after the initial baseline:
20261212203509 synthetic_sessions_worker_storage_refresh and
20261212204331 synthetic_private_file_gate. Overlapping note policies
split and two indexes added. Ten public tables with RLS. GraphQL disabled
in the extension list and by API response. Security and performance advisors:
information only (private targets intentionally without a client policy,
unused indexes and Auth connection allocation). Final check: five users,
four memberships, both notes restored, 12 completed synthetic runs and 12
approved test candidates across repeated trials; zero active bindings, open
runs, Auth sessions or Storage policies. [Runbook](../scripts/security/hosted/README.md).

## Hosted synthetic checkpoint — 20:25 UTC (historical)

[Site Finder Staging](https://supabase.com/dashboard/project/ezkqrrufvstfvbtrdjao)
is a separate project in Frankfurt, not a branch of production. Greg approved
up to US$10/month compute; Supabase quoted US$10/month. Left running. No
approval for upgrades, paid extras, a production restore or a customer rollout.

- Started empty. Applied only synthetic_workspace_isolation_baseline
  (20261212201745), four RLS tables. No live imports, provider keys, outreach,
  CRM data, jobs or Edge Functions were added. No production changes.
- Three administrator-confirmed synthetic accounts; no invitation emails.
  After the first pass, disabled open registration and enabled leaked-password
  protection. Settings confirmed signup disabled and auto-confirmation off.
  No security advisor findings on recheck.
- Two successful runs with hosted Auth and PostgREST. The actual SiteFinder
  workspace API and MCP handlers ran on loopback against staging with a
  publishable key and real user sessions. No hosted web server or UI deployed.
  Anonymous project access denied. Alder Finishes (London) and Birch Roofing
  (Leeds) each have project 42, with different names and notes. Each admin
  saw only their project, could edit and restore their own note, could not
  edit the other note or attribute their update to the other admin, and
  received 403 for the other workspace via API and MCP. Second pass also
  checked concurrent company/location queries and foreign detail access.
- Dual viewer needed an explicit workspace, could read both when selected,
  and could not edit. Removing the Alder membership denied the next database
  read of Alder notes and the next Alder API and MCP requests without logging
  out; Birch stayed accessible. Both runs ended with zero Auth sessions,
  both notes restored and three memberships before the guarded viewer reset.
  Final readback: 3 users, 2 tenants, 4 memberships, 2 projects and 2 notes.
  No account passwords or tokens retained in the repo.
- Performance advisor: overlapping SELECT paths for project_notes
  (workspace_read and edit_notes FOR ALL). Split write policies and retest
  before scaling. Also review the unused author index with representative
  volumes and Auth connection allocation. No benchmark implied.
- Still blocked for a real second customer. This is a minimal contract,
  not a replay of the full schema. Test the browser, storage, Realtime,
  GraphQL, expired tokens and in-flight access, queues, tenant-bound workers
  and sandboxed callbacks separately. Keep outbound delivery disabled.
  [Rehearsal and runbook](../scripts/security/hosted/README.md).

## Live readback and approval boundary

- Site Finder: harden_legacy_access still recorded at 20261212190930. RLS on all
  public base tables, no anonymous table writes, anonymous reads limited to
  ccs_project_schedule. No browser-executable security definers found in public.
  Two active cron jobs (nightly import and Gmail watch renewal); last successful
  sync at 02:00 UTC preceded the fix. Signed-in production list and drawer
  passed later on 12 December. [Post-change scheduled import confirmed
  on 13 December](PHASE-0-RELEASE.md); separate cache check pending.
  See [walkthrough and local retest](PHASE-0-SECURITY.md#signed-in-walkthrough-and-local-retest--2200-utc).
- 34 domain-based policies on 17 tables; no public tenant_id columns.
  Ten tables previously granted authenticated TRUNCATE, REFERENCES, TRIGGER and MAINTAIN.
  These are database privileges, not evidence of an API action or past compromise.
  [Revoke-only fix](../supabase/migrations/20261212192646_restrict_client_table_privileges.sql)
  applied as 20261212192646. Normalised SQL fingerprint matched. All ten tables
  retained RLS, signed-in reads and service reads/inserts. Structural grants fell
  from ten to zero, signed-in writes to the three import tables from three to zero.
  History edits denied, logging inserts and schedule reads retained. No job changes.
  Fresh and restored fixtures passed with membership reordered after this fix.
  Never replay the migration or push the full ledger.
- No error-level security findings. [Leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)
  was enabled on the existing plan at 20:02 UTC. The saved switch read back on
  and the corresponding security advisor warning cleared. Review
  [public pg_trgm](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public)
  dependencies before moving it; no matching trigram indexes observed.
  [Anonymous](https://supabase.com/docs/guides/database/database-linter?lint=0026_pg_graphql_anon_table_exposed)
  and [authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0027_pg_graphql_authenticated_table_exposed)
  GraphQL visibility covers one and 18 tables respectively. No GraphQL route observed
  in the sampled 24h logs or repo; confirm external consumers before disabling.
  Four legacy and three server-only tables have RLS without policies. Do not open them.
  One public web bucket with one object, no storage policies: confirm intended public
  content with owner before changing. Keep tenant uploads private. Review
  [duplicate index warnings](https://supabase.com/docs/guides/database/database-linter?lint=0009_duplicate_index) separately.

## Reproduce on an isolated host

Use the [offline PostgreSQL 17 runner](../scripts/security/hosted/offline.sh)
with local Node 22 dependencies. The current [CI](../.github/workflows/ci.yml)
runs the Supabase baseline, not this additional rehearsal. The offline
runner exercises legacy and membership fixtures, then runs
[rehearse.sh](../scripts/security/staging/rehearse.sh) once on an empty disposable
cluster. Both fresh and dump/restored copies run the staging overlay followed by
rollback-only data fixtures. Review new migrations before extending the allowlist.
Never execute the overlay against Supabase or a database containing business rows.

Local run: both legacy and membership fixtures and both isolation runs passed.
80 pgTAP assertions on the pre-overlay baseline passed (44 integrity, 30 membership,
6 client privileges), using pgTAP 1.3.3 loaded directly in extensions and omitting
only CREATE EXTENSION from test input. 116 app tests including simulated API, MCP
and worker credential boundaries, 136 worker tests, three Deno 2.8.1 tests, both
builds and npm audits passed. A subsequent isolated Docker Supabase database
reset (--local --no-seed) applied all 31 versions, scheduled zero jobs and
passed all 80 tests with supabase test db. The database-only stack was stopped.
The additional network-disabled PostgreSQL 17 staging CI step passed locally.
Remote CI has not run on this checkpoint.

## What the staging result means

- The [offline model](../scripts/security/staging/workspace.sql) requires explicit
  ownership on 17 tables, including enrichment and source rows with private outreach
  fields. Both contractors track identical project IDs, recipient addresses and
  Attio source keys independently. Both directions of reads checked on 15 tables.
  Browser access to mailbox and OAuth tables denied. Notes test actor, viewer,
  membership revocation and tenant immutability. Composite references reject
  mismatched lead and research links. Other human writes require dedicated research commands or stay gated.
- The overlay removes service table permissions and disables automatic queueing;
  these are test safeguards, NOT proof that service workflows are tenant-aware.
  It quarantines the global schedule, sync logs, programme snapshot and pre-send
  audit. Define per-tenant replacements or a reviewed shared-source entitlement model.
- All ten deployed Edge Function sources reference privileged keys and showed no
  explicit tenant ID/membership checks. Server auth still accepts a domain or global
  MCP credential. Project API/detail requests and caches are not partitioned. The
  research queue uses privileged access. Replace global credentials and fallback
  hash with scoped identities, enforce current membership on each request, partition
  cache keys and provider settings, and exercise revocation through web/API/MCP,
  background work, subscriptions and storage before onboarding another workspace.
- Live migration versions 20260816111759 and 20260816175256 contain scheduled HTTP
  jobs. Never replay them into a preview branch. Use a separately approved empty
  staging project with outbound jobs disabled, reviewed SQL and synthetic users first.
  A production restore needs separate approval, masking, explicit ownership mapping,
  row-count reconciliation, unknown-owner quarantine and rollback testing. No bulk
  attribution to tenant one. Rehearse a populated upgrade separately from clean installs.

## Local project API checkpoint

Set SITEFINDER_ACCESS_MODE=workspace **only in the isolated test environment**
with the staging overlay. This switches project list and detail to per-request
Supabase user JWTs and membership lookup, bypassing the shared feed and schedule
caches. Use X-SiteFinder-Workspace with a membership UUID (the tenant_id) when a
user belongs to multiple companies. MCP forwards the selected ID and reauthorises
each request. In this mode a global static token, loopback preview or email suffix
does not grant access. Research commands use the same caller session.
The overlay is not a production migration; do not switch hosted traffic.

The original single-workspace runtime remains the default. Its static MCP token
now requires SITEFINDER_MCP_TOKEN_SHA256 in deployment config (no source fallback).
Verify operator configuration before any release. The browser's direct database
queries, Realtime, sends and sync still require separate workspace wiring.
Local suite: 116 root tests with simulated sessions, missing and dual memberships,
cross-workspace lookups, revocation and unavailable membership service covered.

## Offline research checkpoint

[Research overlay](../scripts/security/staging/research.sql) and fixtures run
inside the isolation transaction, then roll back. Dedicated worker principals
are disjoint from humans. One binding per workspace, with expiry; use a separate
short-lived user session, never the server role. No principal provisioned online.
Worker claims cannot alter approved targets, create queues or approve results.
Tasks are updated by workspace, run, ID, company and domain. Evidence is
insert-only: raw duplicate inserts fail closed. The separate
[receipt overlay](../scripts/security/hosted/evidence-receipts.sql) adds
exact retry handling to the workspace API for synthetic sites. It is not
installed by the baseline overlay. Do not roll out the API without it.
The database stores the binding ID and claim time, not the legacy workerClaim
JSON. Rotation cannot transfer in-flight work. The synthetic
[retirement procedure](../scripts/security/hosted/README.md#unfinished-research)
preserves partial evidence and requires a separately approved new queue.
Do not enable production recovery without an identified operator audit
trail, explicit authorisation and a reviewed account lifecycle.

[Human commands](../scripts/security/staging/research-actions.sql) run in one
transaction through an invoker RPC and a private, membership-checked command.
Only admins/members may submit an exact approved website target, pause, resume,
stop or review. No paid sources. No provider calls. Unclaimed resumes go back
to queued; unclaimed stops cancel. A failed final insert rolls back the run and
tasks. Ineligible or terminal approvals stay closed. The worker rechecks target,
requester and binding on subsequent reads. No cross-tenant access or inherited
claim was observed in the synthetic cases; these are not tests of live Auth.

[Claim race](../scripts/security/staging/race.sql): in disposable sf_ci only,
four database sessions using the same binding all read 12 jobs before the
start gate opens. Exactly 12 unique claims are required and all four processes
must succeed; the synthetic rows remain until cluster disposal. The restored
sf_restore copy separately passes the SQL-generated JSON (including offset
timestamps and stable task UUIDs) to the [JS queue](../scripts/security/staging/queue-contract.js)
with a simulated HTTP transport. Both tests are included in the CI definition.

RESEARCH_WORKSPACE_ID (UUID) scopes the private directory, Attio and Pipedrive
people manifests, queue and review files, and HTTP header. In workspace mode both the expected ID and
the binding are required. Only queue runs publish. The directory is not an OS
security boundary: use isolated processes, dedicated volumes and per-tenant
credentials. Manifest labels detect mixing, not a misprovisioned provider account.
Verify provider identity, cleanup approval ownership, token lifecycle, live
PostgREST semantics and atomic human queue/review controls in hosted staging.
No live run or provider access is authorised by these tests.

## Offline integration checkpoint

- [Dry-run policy](../scripts/security/staging/integrations.sql) is private,
  diagnostic and limited to offline rehearsals. The two synthetic companies share source keys
  and recipient IDs, not provider accounts. It checks tenant, membership,
  approval, active project, history, suppression, current Attio workspace and
  mailbox association. A preview does **not** authorise a provider operation.
- Workspace server is API only: no legacy SPA, shared browser storage or
  unscoped Realtime client. Do not point a standalone Vite build at this DB.
- **Release blocker:** the eight local legacy Edge entry points now need
  explicit SITEFINDER_ACCESS_MODE=legacy in the **Edge environment**, not
  just Render. Missing, mistyped, workspace or workspace-header requests
  return 503, including cron, mailbox callbacks and webhooks. Do not deploy
  over live functions. No environment settings were changed. Reconcile the
  two additional hosted sources and version differences before release.
- Deno 2.8.1 checked all eight entry points. Offline tests boot all eight
  without listeners; both GET and POST stop before provider credential access.
  Legacy mailbox error narrowing and follow-up query timeout order fixed locally.
- Before enabling provider work: provision isolated secrets and verify account
  identity, tenant-bind callbacks, inbound routing, scheduling and retries,
  transactionally recheck suppression and approval at claim, reconcile delivery
  uncertainty and test revocation with real Auth in an approved sandbox. No live
  sends, CRM writes, callbacks, credentials or production tenants exercised.

### Handoff rehearsal (not a provider connection)

- Workspace-only GET /api/outreach/:leadId/preview uses the caller's session.
  Requires an active member/admin who approved that lead. Only a provider,
  digest and explicit preview-only flags leave the endpoint. There is no
  public seal, claim or send endpoint. No production schema supports it yet.
- [Synthetic ledger](../scripts/security/staging/handoffs.sql) binds reviewed
  lead/project contents to an account and dispatcher generation. Changed
  contents, revoked privileges, recent outbound history, a new suppression,
  a switched provider or a different principal prevent the claim. Uncertain
  attempts stay held until a matching receipt; no automatic retry. Receipts
  do not mark the lead contacted. The 24-hour window from confirmation is a
  test policy, not a product-wide decision.
- Separate four-session start gate: two different projects, one recipient
  differing by case, exactly one claimed and one blocked. Fresh/restore
  rollback tests cover the [handoff matrix](../scripts/security/staging/handoff-test.sql).
  This uses PostgreSQL READ COMMITTED; it does not guarantee exactly-once
  external delivery. Recheck suppression at the provider boundary, handle
  revocation during a call and reconcile independently before any live use.

### Account revocation rehearsal

[Identity checks](../scripts/security/staging/identity.sql) in the offline
overlay require a confirmed, non-anonymous account without an active ban
or deletion. The membership-only migration does **not** include this overlay.
[Stale subject tests](../scripts/security/staging/identity-test.sql) retain
the same membership records and simulated JWT subjects. Banned or unconfirmed
members lose workspace visibility. A worker loses access to jobs from a
banned requester; deleted workers lose their binding. A banned dispatcher
or deleted approver prevents a new claim. These tests model database state,
not token expiry, session logout, Auth schema compatibility or revocation of
calls already in flight. Verify those separately with real staging Auth.

### Synthetic legacy transfer rehearsal

13 Dec, 18:37 UTC: [70 inputs](PHASE-0-RECOVERY.md), 14 restored,
56 held. Revocation in both orders, empty control, per-relation totals,
unassigned CRM links, opt-out whitespace and receipt rejection passed.

13 Dec, 18:06 UTC: [masked recovery](PHASE-0-RECOVERY.md), 68 rows.
14 restored, 54 held. One recorded unsubscribe without a suppression entry
protected the original lead, a second recipient match and a marker-only job.
Rollback, restricted receipts, isolation and the concurrent claim runs passed.

13 Dec, 17:02 UTC: [masked recovery](PHASE-0-RECOVERY.md), 63 rows.
14 restored, 49 held. Replaced identifiers and shifted dates retained
both teams' joins, private opt-out holds and original timing exceptions.

13 Dec, 16:54 UTC: earlier exercise, 61 rows.
14 restored, 47 held. Alternate-recipient opt-outs now survive as private
hold reasons, without copying the address into the lead snapshot.

13 Dec, 16:24 UTC: earlier exercise, 59 rows.
14 restored, 45 held, including duplicate and invalid opt-outs. After
rollback a fresh connection verified restricted receipts without payloads.

13 Dec, 16:14 UTC: earlier rehearsal, 56 rows.
Four disputed project keys, three raw payloads and the affected histories
stayed private. Both contractors retained their own seven approved records.
Corrected a Bash 3 arithmetic error that skipped the migration count guard
despite exit status zero; reran the full offline rehearsal with the guard.
The 42-row result below is historical.

[Transfer test](../scripts/security/staging/transfer-test.sql) seeds the legacy
schema on the disposable restore. The client retains only its masked synthetic
snapshot in memory while the seed is rolled back. It runs the workspace
overlay on the empty baseline. The [batch rules](../scripts/security/staging/transfer.sql)
require a single reviewed owner and explicit source permission. Missing or
inactive authors, conflicting assignments and unsupported dependent history
hold the whole project rather than making past activity look like a new lead.

13 Dec, 12:21 UTC: `bash scripts/security/hosted/offline.sh` expanded the
earlier 26-row rehearsal to 42 inputs. Each contractor saw exactly their own
project, note, save, task, pipeline record, logged phone call and opt-out.
Full-row comparison in both directions passed: 14 restored, 28 held for
review, no lead or handoff created. Rollback reset all 42 decisions.

Only logged, project-linked phone history with a verified team author
and no provider, lead or sender/recipient link was eligible. A suppression
needs its own reviewed ownership and source permission, even if its creator
is no longer recorded. Four disputed or unapproved suppressions stayed
private. A matching project was held despite having an approved owner.
That earlier comparison covered only the project marker email. Neither
comparison covers every possible contact, alias or domain or clears outreach.

This is **not** a migration tool: no production snapshot, persistent quarantine,
all-table mapping or business sign-off. Those remain release gates.

### Mailbox callback rehearsal

[Database contract](../scripts/security/staging/connection.sql) and
[synthetic tests](../scripts/security/staging/connection-test.sql): current
admin, allowlisted mailbox, one outstanding state per account, five-minute
expiry, separate browser proof and fixed relative destination. A newer request
supersedes the prior one. A dedicated test role consumes matching state once;
the wrong verified mailbox, changed account generation or revoked admin cannot
complete it. Reconnecting the CRM also invalidates pending email seals.
These are private SQL checks, not OAuth integration. No provider or browser
request is made. Before release, validate the real session and browser proof
before code exchange; verify provider identity, secure secret storage, rotate
bindings, handle watch resumption and recheck access at credential save.
See [Google's server-side OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server).

### Inbound isolation rehearsal

[Mailbox reader](../scripts/security/staging/inbound.sql) is independent of
the send identity. [Reply tests](../scripts/security/staging/inbound-test.sql)
use the same sender, message and thread IDs in two workspaces. A reply in
one and opt-out in the other record independently. A subsequent reply does
not clear suppression. Changed replays, ambiguous threads, foreign mailboxes
and replaced accounts return hold. Forced suppression failure rolls back
history and lead changes. No message content is stored in this fixture.
Real delivery still requires authenticated notification ingress, independent
mailbox and author verification, durable hold/review handling, bounce and
alias handling, and cursor recovery. Never advance a cursor past an unresolved
event. No deployed webhook or provider credentials were changed.
