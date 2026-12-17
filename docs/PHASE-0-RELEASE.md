# Phase 0 · rebuild proceeding · production on hold

## Current goal · 14 December 2026

Finish Phase 0 against the [security gates](PHASE-0-SECURITY.md#remaining-release-gates),
then deliver the [Phase 1 build brief](PHASE-1-BUILD-BRIEF.md). Keep
independent implementation moving while awaiting release approvals.
Recheck CI at the exact head and both contractor selections on the pinned
staging revision, including the [shared buyer test and cleanup](../scripts/security/hosted/README.md#shared-buyer-history--two-fictional-contractors).
Separate engineering evidence from production authorisation. Request
approval for push/deployment, external accounts, real data, new costs
and production actions. No real outreach or onboarding.

## 15 December 2026 · Provider separation · local only

On top of 614cc15, [sandbox grant separation](PHASE-0-SANDBOX.md)
and [legacy mailbox checks](OPERATIONAL-CRON-JOBS.md) passed with
injected provider responses. Reproduce from the repository root:

- `npm test` on Node 22: 252 passed.
- `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`:
  14 passed. With `--no-run supabase/functions/*/index.ts` instead of
  the test glob, nine candidate entrypoints checked.
- `node scripts/security/rehearse-handlers.mjs`: isolated replay through
  1,446 synthetic sites, one simulated submission, replay held, late
  opt-out retained and restore without writer access passed.

Historical Edge source readback passed again (10 functions, 22 files).
The candidate lock does not establish the original runtime or settings.
No hosted settings check, push, deployment, credential change or real send.

## 15 December 2026 · Reply and send checks · local only

At e3c1ebf, a partial reply on an earlier job keeps the same buyer out
of the fresh list, even if a send receipt exists. Do not infer that a
reply happened on the new project. Retain the original send, not an
automatic next step. A completed, dated reply can age out normally.
The register checks tenant, lead and site keys without reading reply
content. A permission error or missing page stops the history read.

Node 22 and PostgreSQL 17, synthetic data:

- `bash scripts/security/hosted/offline.sh`: 136 simulated handoff cases
  per exercise. All 11,182 historical records held, independent restore
  matched, a swapped reply flag rejected.
- `node scripts/security/hosted/local-expiry.mjs --reply-evidence`: signed-in
  browser, API and eight MCP tools with both admins and both viewer
  selections. Alder lead-only and Birch outcome-only evidence. Cleanup
  restored two projects, zero leads, sessions or active workers.
- Repeat with `--rollback-agent` instead, plus
  `node scripts/security/hosted/release-session.mjs --rollback`:
  d8c02fb → e3c1ebf → d8c02fb, notes preserved, interrupted lists
  discarded. Different fixtures. Do not use the old version for chases.

Follow-up: **Needs review → Email checks** and the agent's `email_check`
list distinguish uncertain sends from possible replies. Earlier send
receipts stay visible. A contact block takes priority. This is a subset
of reviews, not an exhaustive inbox search or a new task queue.
`npm test`: 248 passed. `SF_STANDARD_UI=1 npm run build:workspace`
passed with a bundle-size warning. `npm --prefix mini-crm run demo` then
`node scripts/security/hosted/finish-preview.mjs` passed for both
fictional contractors on desktop and mobile after opening the mobile
navigation first. No real accounts, production reads or deployments.

## 14 December 2026 · Legacy CRM destination and schema · local only

Previously a wrong-workspace lead token reached CRM queries and a reused
provider token passed the delivery job check. The candidate now rejects
both. Follow the [credential boundary](OPERATIONAL-CRON-JOBS.md#legacy-crm-bindings-candidate-only).
Project sync no longer provisions attributes, statuses or options, infers
the CRM stage from a programme, clears missing source fields or renames
an existing site key. Verify both key spellings again after writes. The
lead handoff assigns an owner only on creation and does not guess a
relationship from a title. Other mapped values can still update records.

Local Deno 2.8.1: `deno check --frozen supabase/functions/*/index.ts`
and `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
(14 passed). Two independent simulated legacy configurations, not two
real accounts. Wrong token, scopes, workspace, reference, metadata,
receipt, changed project and missing option cases held. Node 22:
`npm test` (242 passed), `node scripts/security/rehearse-handlers.mjs`
(isolated import, CRM, mail, containment and recovery passed). No
real provider request. No legacy deployment, rotation or live verification.
Keep the legacy Edge hold separate from the Render workspace candidate.

## 14 December 2026 · Dispatch conflicts on inactive projects · local only

Of five simulated unresolved attempts, three had a prior confirmed send.
Keep that receipt on its own project. Hold the next chase and mark another
job for the same buyer in this workspace **Check other job**, even after
24 hours. Neither result grants permission to contact. The register reads
only the IDs of claimed or errored leads, never error messages. Missing
columns are tolerated only on the pinned synthetic overlays; an access
error, an unexpected ID or an incomplete page fails the full history read.

Five failures reproduced before the fix. Node 22: `npm test` (241),
`SF_STANDARD_UI=1 npm run build:workspace` (bundle size warning) and
`node scripts/security/hosted/release-session.mjs` passed. The HTTP tests
simulate PostgREST; both workspace selections passed API and MCP.
`bash scripts/security/hosted/offline.sh` passed on disposable PostgreSQL 17,
including 120 tenant/provider preview cases and the 11,182-row synthetic
recovery. No provider, hosted database, Edge or production changes.

## 14 December 2026 · Legacy Gmail permission changes · local only

Reproduction: Deno 2.8.1, `deno test --cached-only --frozen supabase/functions/_shared/legacy-mailboxes.test.ts`.
Simulated suspension during token exchange originally returned connected.
Setup now checks the requester before exchange, before starting a watch
and before saving credentials. Manual and scheduled renewals recheck the
owner after the provider responds. Revoked access cannot save success.
The callback is single-use and bound to the initiating account, address,
connection timestamp and active state. A disconnect or replacement while
the link is open requires a new link. An advancing history cursor alone
does not block reauthorisation and is never overwritten on an active row.

Before any separately approved legacy change, drain old setup links
(ten-minute lifetime); the new callback rejects the old format. Hold
missing owners or unverifiable connection timestamps for reconciliation.
An already submitted watch can still exist at Google after local failure;
verify it independently. These checks are not atomic with provider or
Auth changes. No real provider, schema, schedule or hosted function change.
Do not include a legacy Edge rollout in a Render workspace deployment.

## 14 December 2026 · 23:10 UTC · Local rollback to d8c02fb

Using application source 9091195 and the updated local verifier, Node 22
standard UI built (chunk warning). release-session.mjs --rollback passed
both teams. The first test incorrectly expected custom-date digests from
d8c02fb; unlike relative new-site searches these were absent. Require
the new client to reject such undigested dates after restoration.
local-expiry.mjs --rollback-agent passed previous → candidate → restored
with all eight tools for four selections per version, correct buyer holds,
preserved note changes, unchanged register and zero residual sessions or
workers. Disposable Docker only, not a Render rollback or provider test.

## 14 December 2026 · 23:08 UTC · Render reconnect and synthetic worker checks

Render d8c02fb7b4aa12b6c0e2f26de04e972f01f0ef54, local verifier fcb116a.
Follow scripts/security/hosted/README.md: idle check, bind.sql, then
node scripts/security/hosted/operator.mjs check --reconnect SHA,
check remaining viewer, restore-viewer.sql, close.sql, read back.
Repeat independently with --reconnect-birch. Both exited 0.

- Disconnected viewer lost Alder, kept Birch Hall; then lost Birch,
  kept Alder Mill. Removed drawer closed. Pinned Render file, project
  and MCP checks passed. Active subscription saw only retained changes.
  Two local refresh markers per team, zero foreign markers per run.
- Worker and human actions and held file response used loopback against
  hosted synthetic Supabase. This is not a delayed Render file response,
  a production worker check or another natural token expiry test.
- Initial restore SQL failed to parse due to placeholder expansion.
  Rechecked one viewer in Birch, three memberships and no sessions before
  correcting the substitution. Both resets verified independently. Two
  correct notes and authors, four memberships, two files, zero sessions,
  active workers and open runs. Completed synthetic runs 50 → 52 → 54.
  No real provider accounts, production reads or changes.

Synthetic staging PASS. Production HOLD pending the separate ownership,
masked rehearsal, ledger, runtime, credentials and release decisions.

## 14 December 2026 · 23:02 UTC · Hosted agent client and contractor isolation

[Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcg6ttbncjis73fppkcg)
deployed d8c02fb7b4aa12b6c0e2f26de04e972f01f0ef54 over b8466eb.
[Four checks green](https://github.com/gregclarkgsd/sitefinder/actions/runs/49398658554)
on draft PR #25. Standard Node 22 build (size warning), all eight files
byte-identical to Render and archived ffed268 UI hashes, no-store/nosniff.
Health pinned before and after. Verification changes below are local only.

Run from clean local verifier d5d84befc0fd9e34d0cc8ebc49f2da03a8e17ff0
using node scripts/security/hosted/operator.mjs with the full deployed SHA:

- render-ui SHA --catchup --files: first run passed API/MCP but timed out
  after the Alder company buyer action. Zero sessions left. ae6bb44 waits for
  sheet animation before clicking, same assertions. Rerun passed, cause of
  initial timeout unconfirmed. Both admins and viewer in both workspaces:
  Alder Mill no contact logged; Birch Hall call logged. Each saw 25 research
  records for that team, private file, notes, daily review and recovery.
- Same command plus --shared-buyers: guarded install and removal first
  rehearsed under rollback. 8 sites and 4 leads during test. All four
  selections matched across API, MCP, drawer and shortlist: only Alder 43
  and Birch 44 held. Alder admin refreshed during detail. After logout,
  guarded removal of six fictional sites and four fictional history rows.
- render SHA --catchup --files --sdk: baseline restored. All eight tools
  discovered and called with MCP SDK over hosted Streamable HTTP, both
  admins and both viewer selections, including post-logout denial. Not
  a test of external client onboarding, OAuth or provider accounts.

Independent final count: 5 users, 2 teams, 4 memberships, 2 projects,
2 notes and 2 files. No test buyer sites, leads, sessions, active workers,
open runs, public buckets or public tables without RLS.

**Synthetic staging PASS. Production HOLD.** No new natural expiry, worker,
provider or changed-site overlay test on this SHA. Ownership and masked
recovery approval, ledger and runtime reconciliation, service identities
and production rollback sign-off remain separate. Later local features
through 25381ea are not deployed.

## 14 December 2026 · Staging candidate, not production clearance

- The staging release keeps the existing GitHub workflow unchanged.
  The CI change at a9e46ca is deferred: the publishing identity lacks
  workflow permission. Runtime pins and the lockfile are included;
  frozen verification below was local, not a required CI step.
- ffed268 on loopback with hosted synthetic Supabase passed both
  reconnect directions, including revocation with a private file in
  flight. The retained workspace stayed usable. Both runs finished
  with two local markers and no foreign markers per contractor.
  Restored four memberships; no active workers, sessions or open runs.
  This does not verify Render, deployed Edge handlers or live providers.

## 14 December 2026 · 21:22 UTC · Returning sites and Edge dependencies

- fc5cbec: the same inactive site returned unchanged in both fictional
  workspaces. Before the fix, both imports reported zero changes even
  though the register advanced the change date. Now each reports one
  update and zero arrivals, preserving the first-seen date. No new leads
  or CRM links. The separate legacy importer and disposable publication
  SQL also count a return once, retain the original queued lead and do
  not mirror a return alone. These candidates must be reviewed together.
- Local reproduction, Node 22 and disposable PostgreSQL:
  `bash scripts/security/hosted/offline.sh` and
  `node scripts/security/rehearse-ledger.mjs` both passed after first
  reproducing the mismatches. `npm test` passed 226/226. Deno 2.8.1
  `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
  passed 13/13, including the simulated receipt and CRM selection.
- a9e46ca pins all nine candidate runtime type imports to the already
  resolved 2.120.0 and freezes the CI lockfile. All nine entry points
  passed `deno test --cached-only --frozen --no-run supabase/functions/*/index.ts`.
  Only the specifier key changed, not the 46 npm and one JSR package
  versions or integrity hashes.
- Historical readback at 4aa55f2: ten archived functions, 22 files,
  192,683 bytes and 12 local imports verified offline. For replay use
  the **original** lock at 4aa55f2 with the private graph verifier.
  It correctly exited 2: the archived watch renewal uses a major-only
  SDK reference. The candidate pin cannot prove historical dependencies
  or deployed runtime identity. No archived function executed.
- Local only. PR #25 checked at cd8268d, Render still b8466eb. No SQL
  applied to either hosted environment. Production remains on hold.

## 14 December 2026 · 21:16 UTC · Multi-device catch-up

- 986bbd4: reproduced a successful read while a second device moved the
  review point, and a later page mixing two reviews. Both now reject the
  stale list. Node 22 `npm test`: 226 passed. Run
  `node scripts/security/hosted/release-session.mjs --rollback` to switch
  between b8466eb and the local candidate in a disposable process. Both
  synthetic contractors passed, including a hold between pages and an
  older server ignoring the changed-project filter. This is not a Render
  rollback or a test of a third-party agent client.
- 905846a: `bash scripts/security/hosted/rehearse.sh` passed on private
  PostgreSQL. Verified separate new/changed results, private review
  isolation, viewer revocation, drift refusal and cleanup. Hosted staging
  read-only inspection found no change timestamp and two synthetic sites.
  [Hosted changed-site exercise](../scripts/security/hosted/README.md#changed-sites--two-fictional-contractors)
  prepared but not installed or run. No real provider actions.
- PR #25: four checks green at cd8268d only. Render health still b8466eb.
  Subsequent commits local; no hosted clearance or production release.

## 14 December 2026 · 21:01 UTC · Local recovery and import fixes

- GitHub PR #25 at cd8268d: all four checks successful. Render staging
  `/health` still reported b8466eb. No deployment evidence for cd8268d or
  later commits. Recheck the exact revision before the two hosted runs.
- 7ef153e: disabled client session persistence and background refresh in
  request-scoped Edge handlers. Six tests reported leaked refresh timers
  on Deno 2.5.6 before the fix; CI runtime 2.8.1 already passed. Both
  now pass 13/13: `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
  (add `--no-check` on 2.5.6). No lock change. Docker daemon unavailable;
  container-based PostgREST handler rehearsal not rerun.
- 8ec244e: Node 22 `npm test` passed 226 tests for the shared import guards.
  Both [offline SQL rehearsals](PHASE-0-RECOVERY.md#incomplete-history-and-conflicting-details--14-december-2026-2101-utc)
  reproduced the unsafe detail join before the fix and passed afterwards.
  No production or live provider action. Production release remains held.

## 14 December 2026 · 20:52 UTC · Local follow-ups, simulated providers

- e0d7546 keeps the provider lock across the final membership read,
  rechecking grant lifetime before returning a result. With injected
  transports the new cases failed before the change for both contractors.
  All 22 connection tests now pass, including expiry, disconnect, admin
  revocation and failed final membership reads.
- b14177a checks multi-batch call cards even when the import is unchanged.
  Node 22: `npm test` 225 passed. Run
  `node scripts/security/hosted/release-session.mjs --rollback`:
  real loopback HTTP/MCP and simulated Auth, b8466eb → b14177a → b8466eb.
  Both teams rejected interrupted reads and discarded the entire 26-slot
  list when the first site was suppressed during the second batch.
- `node scripts/security/hosted/operator.mjs pairing-fixture` at b14177a:
  hosted synthetic Auth, local HTTPS app, simulated providers only. Both
  admins passed denied/swapped consent, verification and disconnect;
  viewers excluded in both workspaces. Same email, linked in Alder,
  employer conflict in Birch. Inbox draft, queue, reply and opt-out cases
  passed. Six redirects and three logouts per provider. Before and after:
  baseline below, no sessions, active workers or open runs.

No production or real provider changes. These follow-ups are local, not
included in cd8268d. **Production HOLD.**

## 14 December 2026 · 20:48 UTC · Agent cards candidate

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) at
`cd8268d79e7b4078744dbf7e92e5a3af51da925a`: [four checks passed](https://github.com/gregclarkgsd/sitefinder/actions/runs/49388151509).
Standard Node 22 workspace build passed (chunk warning). With staging idle:
`node scripts/security/hosted/operator.mjs candidate cd8268d79e7b4078744dbf7e92e5a3af51da925a`
passed for both admins and both viewer selections: Alder Mill no contact,
Birch Hall call logged, 23 research rows per team, notes, MCP, sign-out
and denial. Hosted synthetic Supabase with loopback app, not Render.
Independent before/after counts: two teams, four memberships, five users,
two projects and two private objects; zero leads, sessions, active workers,
open runs or Storage policies. Render /health still b8466eb at 20:49.
Hosted browser and shared buyer repeat pending. **Production HOLD.**

## 14 December 2026 · 20:40 UTC · Unavailable history and restored cards (local)

Reproduced a manual correspondence reference on an MCP detail while the
history read was unavailable. That read also checks for competing project
references. The drawer and agent now withhold the lookup until the check
succeeds. A valid exact reference for manual review cannot lift an opt-out.

Node 22: `npm test` 217 passed, standard workspace build passed (chunk
warning), `node scripts/security/hosted/release-session.mjs` passed for both
teams. `bash scripts/security/hosted/offline.sh` passed, including restored
membership and call cards before and after feed replay, split ownership
with an empty register, worker queue and disposal. See [recovery scope](PHASE-0-RECOVERY.md#recovery-under-load-and-lost-confirmation--13-december-1955-utc).
Synthetic SQL credentials and in-memory MCP only for recovery. No new
hosted writes or browser acceptance. PR #25 green at 6144910, Render still
b8466eb. **Production HOLD.**

## 14 December 2026 · 20:36 UTC · Shared buyer pending; SDK cards local

Temporary install and removal passed inside a rollback. The subsequent
Supabase confirmation expired. Independent readback at 20:34 UTC showed
the original baseline (two projects, zero leads or sessions). No shared
buyer hosted walkthrough on this revision. Require fresh setup and cleanup
access together. Render still b8466eb; GitHub 6144910. Production on hold.

Node 22: 217/217 passed, including both teams with 57 task slots and
52 distinct valid references across three requests. Missing import time,
changed capture or reordered rows stop the whole multi-batch result.
The loopback HTTP rollback exercise also passed with repeated, missing
and invalid task references. No live CRM or external assistant connected.

## 14 December 2026 · 20:20 UTC · Candidate and interrupted briefing

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) ·
[all four checks passed](https://github.com/gregclarkgsd/sitefinder/actions/runs/49381937295)
at `6144910938b5ad45029c641e5374ebcf7e82750b`. Standard workspace build
passed with bundle size warning. Ran `node scripts/security/hosted/operator.mjs candidate 6144910938b5ad45029c641e5374ebcf7e82750b`.
Loopback app and hosted synthetic Supabase: both admins and both viewer
selections passed, including 23 research rows per selection, private
files, notes, API, MCP and post-logout denial. Idle readback: two teams,
five synthetic users, four memberships, two projects, two private files;
zero sessions, leads, active workers, open runs, public buckets, storage
policies or public tables without RLS. Render still reported b8466eb.

Local SDK follow-up: Node 22.23.2, 216/216 tests. [HTTP rehearsal](../scripts/security/hosted/README.md#agent-release-checks--no-hosted-login)
passed with and without `--rollback` (b8466eb → 6144910 → b8466eb),
both contractors. Synthetic HTTP dependencies, not a live rollback or
proof of behaviour in external chat clients. **Production HOLD.**

## 14 December 2026 · 20:10 UTC · Recovery reader separated (offline)

[Recovery procedure](PHASE-0-RECOVERY.md#read-only-history-rehearsal--13-december):
the extraction login can no longer select source records. The masked
archive and independent restore reconciled 11,182 held synthetic records.
The two-contractor register replay, worker queue and disposal passed.
No hosted permissions, data or application changes in this checkpoint.
The real masked exercise remains unapproved. **Production HOLD.**

## 14 December 2026 · 20:04 UTC · Disputed references (local)

Before the fix an inactive spelling of a current job left one false
new-business result in the synthetic register. The workspace now checks
the complete tenant project history, tracking, leads and communications
for competing numeric spellings. This check can block a link, never merge
two histories. Keep exact calls, queues and opt-outs. No live records read.
The import and recovery checks for other record types remain necessary.

Node 22: `npm test` (215 passed). The API and MCP tests switch the disputed
reference between two synthetic contractors. No mistaken new lead, linked
task card or correspondence hint. Exact-key calls and contact blocks retained.
`SF_STANDARD_UI=1 npm run build:workspace` passed (bundle size warning).
`node scripts/security/hosted/release-session.mjs` passed for both teams.
`bash scripts/security/hosted/offline.sh` passed including recovery, feed
replay, queue and cleanup. Disposable PostgreSQL only; no new hosted tests.
PR #25 and Render still at b8466eb. **Production HOLD.**

## 14 December 2026 · 19:57 UTC · Agent continuity across releases (local)

The old agent accepted both a changed API release and an earlier build's
shortlist cursor. The local candidate requires the identity revision on
versioned task and BD brief calls. Other lookups validate it when supplied.
Daily digests and shortlist cursors include the revision. The persisted
stdio client refuses further reads on a version change until reconnected.
A previous server may ignore new fields, so the caller must still reject a
missing revision on rollback. A version never grants access.

Node 22: `npm test` (213 passed), `SF_STANDARD_UI=1 npm run build:workspace`
and [HTTP rehearsal](../scripts/security/hosted/README.md#agent-release-checks--no-hosted-login)
passed. Both teams, seven downstream tools, stale requests denied before
project reads. Real local HTTP and SDK; synthetic Auth and PostgREST only.
Docker Desktop was stopped. No new Docker, live provider or hosted run.
PR #25 and staging still at b8466eb. Recheck the candidate, shared buyer
holds and cleanup after deployment approval. **Production HOLD.**

## 14 December 2026 · 19:38 UTC · Agent worklists deployed

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) · [4 checks passed](https://github.com/gregclarkgsd/sitefinder/actions/runs/49363941516) · [Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcg3mldg1s2s73d5e82g).
Deployed `b8466ebf087b2bf1f63ee11f5f654fcce98da906` over 4ae71dc.
After an initial connection timeout, /health reported ready on that SHA
before and after comparing all eight deployed assets (standard Node 22
build, byte equality, no-store and nosniff).

- Run `node scripts/security/hosted/operator.mjs render-ui b8466ebf087b2bf1f63ee11f5f654fcce98da906 --catchup --files`.
  Exit 0 for both admins and both viewer selections: daily review continuity,
  CRM task context, API, MCP, register, private files, notes, recovery and
  research (23 rows each). Project 42: no contact logged for Alder, call
  logged for Birch.
- [Shared-buyer exercise](../scripts/security/hosted/README.md#shared-buyer-history--two-fictional-contractors):
  rolled back setup and cleanup together first. Installed on idle staging,
  eight projects and four leads. Same command plus `--shared-buyers` exited
  0 for all four selections. API/MCP and drawer/shortlist held 43 only
  for Alder and 44 only for Birch. First cleanup confirmation expired;
  verified 8/4 unchanged, then repeated guarded removal. Independent read:
  two teams, five users, four memberships, two projects, two private files;
  zero leads, sessions, active workers, open runs, storage policies, public
  buckets or public tables lacking RLS.

**Synthetic staging PASS; production HOLD.** No new hosted expiry, worker
or provider run. Historical ownership, approved masked recovery, migration
ledger, Edge/runtime identity, service permissions and rollback remain open.

Local only after deployment: [open-tab version changes](../scripts/security/hosted/README.md#open-tabs-during-deployment--disposable-fixture-only)
passed for both contractors and roles, zero remaining sessions/workers.
Loopback server returned 401 for unpinned and matching unauthenticated
requests, 409 for mismatched GET/HEAD and 403 for POST. Standard build and
210 Node tests passed. This does not upgrade existing hosted tabs.

## 14 December 2026 · 18:41 UTC · Offline server rollback

[Reproduce](../scripts/security/hosted/README.md#server-rollback--disposable-fixture-only):
`node scripts/security/hosted/local-expiry.mjs --rollback-agent`.
Server sources 4ae71dcebc3dfea1eeb1946ae0cfcdc8f204e3b1 →
6d3346f4cf2a12a0de05e2b95df82247c136e965 → 4ae71dc, on the same
isolated Auth/PostgREST database. Exit 0. Both admins and both viewer
selections passed all three starts: eight SDK tools, correct daily review
contract, opposite holds on 43/44 and logged-out access denied. The two
candidate admin note changes survived the server reversal. The restored
server refused stale admin edits (409) and viewer edits (403); two refresh
events across two tenants. Eight other table fingerprints unchanged,
zero sessions and active workers at each checkpoint. Guarded buyer removal
returned to two projects and zero leads; no fixture containers remained.

**Local rehearsal only; production HOLD.** Same installed dependencies,
local write-enabled notes overlay, no hosted deployment or provider.
Reconnect and restart partial agent lists after a revision switch; the
previous build lacks daily continuity checks. This does not prove runtime,
Edge, database recovery, browser or live service rollback. The last
verified hosted version remains 4ae71dc.

## 14 December 2026 · 18:27 UTC · Agent worklists and team questions

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) · [4 checks passed](https://github.com/gregclarkgsd/sitefinder/actions/runs/49357843874) · [Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcg35mcs728c73c1sgf0).
Deployed `4ae71dcebc3dfea1eeb1946ae0cfcdc8f204e3b1` over bceca46.
Eight standard workspace files matched the Node 22 build (bytes and SHA-256,
no-store and nosniff), workspace ready at the full revision before and after.

- `node scripts/security/hosted/operator.mjs render-ui 4ae71dcebc3dfea1eeb1946ae0cfcdc8f204e3b1 --catchup --files` with the updated local verifier.
  First pass timed out on the company buyer action after API/MCP passed.
  Zero sessions remained. A bounded retry was added only for a missing
  company drawer after a click timeout. Full rerun exited 0 without that
  retry: both admins and both viewer selections, API and MCP daily review
  (including page after last), call questions, drawer, notes, 23 research
  rows per team, recovery and private files.
- Rehearsed shared-buyers.sql install/removal under rollback, then installed
  on idle synthetic staging. Same command with `--shared-buyers` exited 0.
  For both roles across API/MCP, drawer and shortlist: Alder held Yard 43
  and 44 was new; Birch held 44 and 43 was new. Held cards displayed only
  the internal ownership question in the team questions section.
- After sessions drained, guarded removal of six fictional sites and four
  synthetic leads. Independent read: two tenants, five identities, four
  intended memberships, two projects, two files; zero test rows, leads,
  sessions, active workers, open runs, public buckets or public tables
  without RLS. Staging still ready on the exact revision.

**Synthetic staging PASS; production HOLD.** No new expiry or worker run.
Historical ownership, authorised isolated masked recovery, migration ledger,
runtime and service identities, rollback sign-off remain outstanding.
No production change, provider calls or outreach. No merge.
Ranked shortlist paging and the company drawer refresh change are local
only. A simulated update is not proof of the original timeout's cause.

## 14 December 2026 · 17:52 UTC · Daily review and call preparation

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) · [CI 4/4](https://github.com/gregclarkgsd/sitefinder/actions/runs/49350512467) · [Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcg2lcnf3r2c7392fgt0).
Revision `bceca46bf1fa5b703aa43bafa7e038e8975c24e7` replaced 9f70357. Ready before
and after verifying eight standard UI files (SHA-256, size, no-store and
nosniff) and after cleanup. No production change or merge.

- Run `node scripts/security/hosted/operator.mjs render-ui bceca46bf1fa5b703aa43bafa7e038e8975c24e7 --catchup --files`
  with the updated local verifier. First browser run timed out waiting for
  Package review after the note appeared. Signed out cleanly. Cause unknown.
  Verifier now recognises a pending refresh, checks stale call information
  is absent and requires a fresh panel after one reopen. Full rerun exited 0
  without needing that retry: both admins and both viewer selections passed
  API/MCP, daily review, call preparation, private files, notes, recovery
  and research checks (23 rows per team).
- Rehearsed shared-buyers.sql install/removal under rollback; installed on
  idle staging. Same command plus `--shared-buyers` exited 0. API, MCP,
  drawer and shortlist: Alder held 43, 44 new; Birch held 44, 43 new for
  both roles. Removed six synthetic sites and four synthetic lead records
  using the guarded fixture with install=false after sessions drained.
- Independent readback: 2 tenants, 5 identities, 4 intended memberships,
  2 projects, 2 files. Zero temporary rows, leads, sessions, active workers,
  open runs, public buckets or public tables missing RLS.

**Synthetic staging PASS; production HOLD.** No repeat of worker or expiry
exercises here. Historical attribution, approved masked recovery, migration
and runtime reconciliation, service access and rollback sign-off outstanding.
No external providers connected or outreach. Daily review paging is local only.

## 14 December 2026 · 17:33 UTC · Render staging verified

[PR #25](https://github.com/gregclarkgsd/sitefinder/pull/25) 4/4 green on
`9f70357f99ca86f81bbbbf66d7b5ba1067a953bf` (codex/project-register).
[Manual Render staging deploy](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcg2druk1f9s73cehh90)
replaced f7964a2. Workspace ready at that SHA before/after comparing all
eight standard UI responses to the archived build (SHA-256, bytes, no-store,
nosniff) and still pinned after cleanup. Not a merge or production release.

- Hosted operator at 268b836: `node scripts/security/hosted/operator.mjs render-ui 9f70357f99ca86f81bbbbf66d7b5ba1067a953bf --catchup --files`
  exited 0. Both admins and the viewer selecting each contractor passed
  API/MCP, Chromium, notes, research (23 rows per team), recovery and private
  file checks. Idle baseline restored.
- Rehearsed install and removal of shared-buyers.sql in a rolled-back
  transaction, then installed on idle synthetic staging (8 projects, 4 leads).
  Same command with `--shared-buyers` exited 0. API, MCP, drawer and shortlist:
  Alder held 43, 44 new; Birch held 44, 43 new, for both roles.
- With zero sessions, active workers or open runs, removed only the six
  temporary sites and four history rows using the unchanged fixture guard
  with install=false. Independent Supabase read: 5 identities, 4 intended
  memberships, 2 tenants, 2 projects, 2 files; zero temporary rows, leads,
  sessions, active workers, open runs, public buckets or public tables missing RLS.

**Synthetic staging PASS; production HOLD.** Not a new expiry or worker
rehearsal. Production history attribution, authorised masked recovery,
ledger and runtime reconciliation, service access and rollback sign-off
remain separate. No live mail, CRM, outreach or onboarding. Local call
preparation and subsequent features are not included in this deployment.

## 14 December 2026 · earlier candidate for synthetic staging only

**Decision: production HOLD.** At the time of the check, PR #25's four
green checks and the Render staging health response were for f7964a2,
not this candidate. No hosted changes in this step.

Local Node 22 verification (from the repository root):

- `npm test`: 207 passed. `SF_STANDARD_UI=1 npm run build:workspace`
  passed with a bundle-size warning.
- `bash scripts/security/hosted/ci.sh`: tenant/role restrictions,
  revocation and six modified fixture cleanup refusals passed.
- `bash scripts/security/hosted/offline.sh`: synthetic database recovery,
  exclusions, interruption, rollback and worker queue passed. The disposable
  cluster was removed. Not a real-data restore.
- `node scripts/security/hosted/local-expiry.mjs --shared-buyers` with
  local Chromium: eight read-only agent tools, API, review filters and
  ranked shortlist for both admins and the viewer in both workspaces.
  Alder held 43, Birch held 44, and the opposite site was eligible.
  Manual reference only; no mailbox opened. Restored two projects, zero
  leads, no remaining sessions or enabled workers.
- `node scripts/security/hosted/local-expiry.mjs --workspace`:
  four selections passed, including hidden shortlist with incomplete
  contact history, refresh, notes and research. No sessions or enabled workers.

Next: approved PR push, exact-head CI, staging deploy, normal walkthrough
and separate guarded shared-buyer install, walkthrough and verified cleanup.
Do not reuse these local results as hosted evidence. Historical ownership,
masked restoration, production ledger, runtime and rollback decisions remain
separate. No provider consent, migration, campaign or live-data access here.

## Earlier scope · 13 December 2026

**Updated by Greg, 13 December.** Continue Phase 0 security and the rebuild
in parallel. The [CCS agreement review](COMMERCIAL-LAUNCH.md) is a commercial
launch task only. It does not block either track. This replaces earlier
sequencing in the dated evidence below and the recovery notes.

1. Finish the security and isolation review for Alder and Birch across sign-in,
the app, database, API, MCP, workers, private files and subscriptions. Keep
provider tests simulated. Fix and retest gaps, preserve reproducible evidence
and record a release decision. Continue independent work within the approved
synthetic staging budget; no customer onboarding, live transfer or outreach.
2. Rebuild the project register first. Keep newest-first discovery, company,
location and date filters, contact history, buyer research and project drawers
aligned with read-only agent searches. Verify with both fictional contractors
and preserve the separation between research, quoting and sending.
3. Keep production recovery, historical attribution, migration and rollback
decisions separate from development. Obtain explicit approval for a masked
real-data rehearsal before undertaking one, and for any production changes.
Never infer permission for a new account, spend or production deployment.

**Phase 1 only:** actual Attio and Gmail account setup, consent, callbacks
and provider tests. No new accounts, seats or GSD connections are required
for Phase 0. This supersedes earlier sandbox prerequisites below. Simulations
do not clear either provider for use. The [remaining security gates](PHASE-0-SECURITY.md#remaining-release-gates)
and separate production approval still apply.

## 14 December 2026 · agent continuity during access changes

Offline, Node 22: the directory ignored a stale workspace expectation
and returned its currently authorised result. No unauthorised access
observed. Contractor, location and status calls now also reject a
different expected ID and return the current ID on success. Two briefing
calls require the ID; the five legacy-compatible tools accept it for
follow-ups. See [the operator commands](../scripts/security/hosted/README.md#offline-first).

- Default local-expiry: five 30-second tokens expired, were renewed and
  signed out. Old tokens remained denied. Both admins and viewer selections
  passed agent identity, task, brief and private-file checks. Workers
  performed synthetic research but could not use the BD tools.
- Initially the reverse outage reused the same worker bindings, invalidating
  the replacement-worker check. After ending both grants and renewing them
  without deleting history, serial and simultaneous subscriptions passed in
  both directions. All seven tools rejected the removed contractor's ID
  when connected to the remaining team. No foreign markers were observed.
- Shared-buyers-agent: SDK HTTP discovery and calls to all eight tools
  passed across four selections. Test databases closed with zero sessions
  and enabled workers. Not a hosted, browser, real Storage or OAuth result.

## 14 December 2026 · contractor identity before CRM task lookup

Node 22, 184 tests. Initially the agent could continue with a stale
expected ID (still reading the authorised selection). The regression
covers identically named contractors and a role change during lookup.
Now both briefing tools require the confirmed workspace ID;
they stop before a register read on mismatch. The identity tool reads
only the selected contractor and rechecks role and membership. Task
ownership, order and deadlines stay in the CRM. See the [agent flow](../README.md#bd-manager-via-an-agent-workspace-candidate).

Clean app 0467e30 passed `operator.mjs candidate` on loopback against
synthetic hosted Auth and database. Both admins and both viewer selections
verified ID, name and role, refused changed IDs and returned only the
selected project history for repeated IDs. Logout denial passed. Independent
readback: two projects, two packages, one communication, two files, zero
leads, sessions, active workers or open jobs. No hosted fixture installed.

Separately, [offline agent walkthrough](../scripts/security/hosted/README.md#shared-buyer-history--two-fictional-contractors)
passed across all four selections. Alder 43 and Birch 44 held, the opposite
jobs remained new. Inactive 45 did not match. Restored the two originals,
zero leads, sessions or enabled workers. This is not Render, hosted
shared-buyer, browser or external-client verification. Staging OAuth
discovery reported a disabled issuer. Keep production and real providers
on hold.

## 14 December 2026 · recovery to repeat import

Offline only: corrected a held job's missing contractor exclusion and
checked exclusions against source decisions even after ownership is
cleared. Two mismatched reviews with unchanged totals stopped and
rolled back. With corrected reviews, the register and MCP returned
one genuinely new synthetic job per contractor and retained prior calls.
See [recovery evidence](PHASE-0-RECOVERY.md). No production data accessed.

## 14 December 2026 · offline buyer history recovery

The [recovery rehearsal](PHASE-0-RECOVERY.md#buyer-history-on-another-project--14-december)
now withholds projects matching removed mail history, including unassigned
mail. Both fictional contractor views and rollback passed. This changes
only the offline rehearsal, not the hosted candidate or live data.

## 14 December 2026 · refreshed project details

On opening a project, use the current detail record instead of overlaying
new contact data on an old client and programme. Pause drafting on changed
identity, dates, discovery, contact history or package evidence. Node 22:
184 tests passed, both builds passed (bundle warning), demo rebuilt.
Static drawer rendering exercised 30 cases across Alder and Birch. This
does not verify browser behaviour. Repeat the signed-in candidate,
Render walkthrough and separate shared-buyer exercise before acceptance.

## 14 December 2026 · overlapping outreach and contractor identity

Local follow-up to 0954faa. Pending outbound email now stays visible
alongside calls and holds without clearing either. The legacy UI pauses
initial approval on conflicting history. No mailer or provider change.
The workspace agent and Companies use the same role/ID grouping, with
name-only groups separate. See [demo examples](../mini-crm/README.md).

Node 22: 183 tests passed, including workspace-history.test.js,
workspace-access.test.js, workspace-discovery.test.js and src/outreachState.test.js.
Both builds passed (workspace bundle size warning), demo rebuilt.
128 static React renders across both roles and teams passed. These are
not a deployment or browser result. Hosted shared-buyer acceptance and
cleanup remain outstanding; production held.

## 14 December 2026 · company buyer checks

Local candidate. Companies → Check project buyers follows the selected
company role and source ID (otherwise a labelled name group) across refreshes.
The register and agent distinguish checking a buyer from permission to call.
See [the walkthrough](../mini-crm/README.md). No external research or sends.

Node 22: 180 tests passed, including workspace-discovery.test.js and
workspace-access.test.js for the two contractors. Both builds passed
(workspace bundle warning); offline demo rebuilt. Local static React
rendering covered 112 states, including role/ID collisions, reassignment,
missing package evidence and missing history. Not browser acceptance.
Repeat the signed-in candidate and Render walkthrough with company checks
before accepting this build. Additional hosted shared-buyer proof is separate.

## 14 December 2026 · daily sales worklists

Local candidate only. The API ignored the action cut-off and returned four
jobs instead of two. `node --test workspace-discovery.test.js` now checks
both tenants through HTTP and MCP: London midnight, earliest action before
paging, same-contractor activity, combined filters, holds and missing
history. Quote review keeps its own ordering. On partial history, six
history-dependent lists pause; unfiltered projects and Needs review remain
available. Cross-job contact totals are withheld.

Node 22: 179 tests and both builds passed (standard workspace bundle size
warning). Offline demo built. A local React static render checked 76 states
across both synthetic teams and admin/viewer, including missing and partial
history and recovery. This is not browser acceptance. Repeat the local
interrupted-history walkthrough in scripts/security/hosted/workspace-walkthrough.mjs
and the signed-in Render walk on the deployed candidate. No provider calls.

## 14 December 2026 · signed-in candidate and catalogue handoff

Before Render, commit 886fdd4: run the [candidate command](../scripts/security/hosted/README.md#repeat-on-the-existing-staging-project-only)
with the full clean revision. The loopback app used hosted synthetic
Auth, data and two fixed operator-bridged files. Both admins and both
shared viewer selections passed. Site 42 had different names and contact
history; Birch alone showed the conflicting award and package hold.
API and MCP list/detail, 23 research rows per team, notes, catch-up,
wrong or missing workspace and post-logout denials passed. Before and
after: two projects, two package rows, zero leads, sessions, active
workers or open runs. Not Render, browser, extra shared buyers or timed expiry.

Separately, the offline legacy importer accepted an empty mirror response
with no error. Now only a complete partition of the requested IDs into
successful and failed rows counts as a receipt. Reconcile an uncertain
or partial batch before continuing; a stopped batch does not undo a
published catalogue. The importer's ok describes catalogue publication,
not CRM success. Compare eligible, requested, synced and attioSyncErrors.
Review and roll back importer and mirror **as a pair**, with mirroring
disabled. Neither function belongs on workspace staging.

Deno: `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
(13 passed). Intercepted calls only: missing, wrong, repeated, malformed,
partial, failed and interrupted receipts, plus 11 successful projects in
two batches. No live CRM, provider action, production change or clearance.

## 14 December 2026 · competing enquiries across jobs

08:48 UTC · **Isolated only. Production held.** Reproduced “No contact
logged” for a second job with a matching buyer already in the queue, and
a simulated Attio preview that did not stop on that queue. Unfinished
enquiries in the same workspace now trigger **Check other job**. The
register, API and MCP keep the original job's own evidence separate.
A queue entry is not proof of a send. Other workspaces are unaffected.

In the disposable provider simulation, queued or reviewing leads,
incomplete approval evidence and other jobs' outstanding outbound email
drafts, approvals or queue entries block handoff. Two separately approved
leads can still compete at the Gmail recipient lock. An initial blanket
approval hold wrongly allowed neither to claim. The corrected four-session
test allowed exactly one claim and one additional distinct buyer at the
mailbox limit. This is a local simulation, not a deployed sending rule.

Node 22: `npm test` (178), `npm run build`,
`SF_STANDARD_UI=1 npm run build:workspace` (size warning) and PostgreSQL 17
`bash scripts/security/hosted/offline.sh` passed. The latter exercises
[116 preview cases](../scripts/security/staging/contact-guards.sql) across
both fictional contractors and providers on a clean and restored database,
including unaffected peer decisions. Late queues and drafts also blocked
at claim; four simulated positive controls finished once. No actual sends.
The disposable database, archive and logs were removed.

## 14 December 2026 · verify the winning contractor before drafting

08:41 UTC · **Isolated only. Hosted verification pending.** A QS on an
old site listing incorrectly showed as a possible buyer after a different
main contractor won. With no sourced buyer, the award conflict now still
requires a recheck. A conflict or existing pricing review excludes the job
from new uncontacted prospects and blocks the package preview. Pricing
is not contact. MCP search and detail expose the same buyer classification,
package hold and quote review, separately from contact history.

Opening a project rechecks the record ID, contractor, package and history.
Changed records prompt a refresh. This is not a continuous check while
the drawer is open, a delivery control or a real provider test.

Node 22: `npm test` (176), `npm run build`,
`SF_STANDARD_UI=1 npm run build:workspace` (chunk size warning) and
`npm --prefix mini-crm run demo` passed. Under `scripts/security/hosted/`,
run `local-expiry.mjs --workspace`, then `local-expiry.mjs --shared-buyers`
as documented in the [walkthrough](../scripts/security/hosted/README.md).
Both admins and both viewer selections passed, two projects restored,
no leads, sessions or active workers remaining. The separate fictional
`package-preview.mjs` and `finish-preview.mjs` checks passed on desktop
and mobile. No hosted changes or production clearance.

## 14 December 2026 · bind the legacy CRM handoff to delivery

**Offline candidate only. Do not enable or deploy the legacy handlers.**
The old approval path could overwrite a different project or accept inconsistent
project IDs before sending. A simulated split link reached submission. The CRM
step now checks both saved lead IDs, the project mirror and the numeric or text
CCS identity (including the site prefix) before writing contacts. It patches
only an exact existing match or creates under an explicitly unique CCS key.
No confirmed key, no creation. Recheck the mapping after writing and require
the database to return both IDs and the expected sync revision.

The sales screen routes an unresolved initial handoff to **Review Attio link**,
not a Gmail retry. A local hold after a lost response is not a durable lock.
Check persisted state, actual provider records and any partial contact writes
before manually reconciling errors. There is no atomic transaction across
providers. Never use another send to resolve a missing receipt.

The browser, two Edge handlers and disposable dispatch SQL are a paired
contract. The initial request must identify the confirmed project. Its ID
must agree at claim, reservation, finish and selection of a later follow-up.
The offline RPC now also takes `p_attio`; no prior overload, private receipts
or scheduled jobs are to be installed, backfilled or enabled by this test.
These are single-company checks, not evidence of hosted tenant isolation.

Reproduce with Node 22 `npm test`, `npm run build`,
`SF_STANDARD_UI=1 npm run build:workspace`, Deno
`deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`,
`node scripts/security/rehearse-ledger.mjs` and
`node scripts/security/rehearse-handlers.mjs`. The latter two use only
disposable databases. See [recovery scope](PHASE-0-RECOVERY.md).

08:33 UTC · Passed 175 Node tests, 13 Deno tests (40 intercepted
handoffs across two sets of fictional inputs), both builds (workspace
chunk warning), offline ledger and handlers. Imported 1,445 fictional
sites, added one, replayed after lost acknowledgement, linked the new
lead through the real handler with intercepted provider calls. One
simulated initial submission. Replacing the CRM link held all 22 due
rows. With the link restored, only the verified follow-up ran; a lost
receipt, late opt-out and replay stayed held through stopped recovery.

## 14 December 2026 · shared buyer detail and agent

08:15 UTC · **Isolated stack passed; targeted hosted rehearsal pending.**
The detail endpoint previously returned no contact status even when search
said “Check other job”. Reproduced with `workspace-discovery.test.js`.
The project API, MCP detail and drawer now re-evaluate tenant-scoped history
on opening. Missing history is unknown, not a fresh lead. This is not a
live update while the drawer stays open, or permission to contact a buyer.

Node 22: `npm test` (173), `npm run build`, `SF_STANDARD_UI=1 npm run build:workspace`
(chunk warning) and the [isolated shared buyer walkthrough](../scripts/security/hosted/README.md#shared-buyer-history--two-fictional-contractors)
passed for both admins and both viewer selections. Direct RLS, filtered lists,
API/MCP detail, browser and local simulated opt-out checked. Restored two
projects, zero leads, no sessions or active workers. The hosted SQL approval
expired before the exercise; no hosted fixture was installed. Do not infer
production recovery, hosted email-row coverage or a real provider test.

## 14 December 2026 · simulated mailbox recovery

- 00:11 UTC · Cross-project contact holds. Reproduced a three-day-old send
  with a missing message ID clearing Attio preview, and an incomplete lead
  on an inactive site leaving another job in the new list. The register,
  API and agent now flag a matching address for review without copying
  contact evidence. Recalculate on reload, not a live countdown. The
  simulated handoff checks additional private fields not in the register
  projection. Its current lead must be a clean initial approach. A prior
  unresolved send or pending follow-up cannot age out like a completed send.
  No live provider or legacy delivery changes deployed.
- Node 22: `npm test` (173), `npm run build`, `SF_STANDARD_UI=1 npm run build:workspace`
  (size warning), `bash scripts/security/hosted/offline.sh` with PostgreSQL 17
  passed. [84 preview cases](../scripts/security/staging/contact-guards.sql)
  over both tenants and routes, including positive controls. Late imported
  incomplete history also blocked all four previously sealed handoffs.
  `node scripts/security/hosted/operator.mjs pairing-fixture` with the standard
  local UI and hosted synthetic Auth passed the shared buyer, draft, reply,
  opt-out and comparison exercises. Six redirects and three sign-outs for
  each simulated provider. Both viewers excluded. Zero sessions, bound
  active workers and open runs before and after. No email rows on Render
  staging; browser scenario uses local fictional records.

- 00:02 UTC · [Worker expiry](../scripts/security/hosted/finite-worker-dates.sql)
  on synthetic staging only. `bash scripts/security/hosted/ci.sh` in the
  network-disabled database and `bash scripts/security/hosted/offline.sh`
  passed. Hosted migration 20261214000223 read back with validated
  `CHECK (isfinite(expires_at))`. Two matching expired workers, four
  memberships and no sessions or open runs before and after. No live
  worker rebound. Security advisor unchanged: one [informational notice](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy)
  on the private research targets. No SELECT/INSERT/UPDATE column grants
  there for anon, authenticated or service_role. No policy opened.

- 00:00 UTC · Offline only. `bash scripts/security/hosted/offline.sh`
  reproduced “Lost late opt-out” on an unresolved follow-up. The corrected
  [inbound exercise](../scripts/security/staging/inbound-test.sql) passed
  on Node 22 / PostgreSQL 17. Both tenants reused the same buyer, thread
  and inbound IDs. Each retained one stop, no invented reply time, no
  scheduled follow-up and the original unresolved claim and error. A
  repeated event returned duplicate. An ordinary reply also stops further
  chases. A unique matching thread with blank send evidence retains the
  opt-out but returns hold without attributing a response. Ambiguous
  threads still need human review. Unbounded dispatcher and reader
  expiries rejected. Queue contention and recovery assertions passed.
- The separate [legacy exercise](PHASE-0-RECOVERY.md#post-submission-recovery--13-december-2330-utc)
  now covers a late opt-out while outbound is disabled through a stopped
  restore. The two designs are not interchangeable: only the synthetic
  workspace commits reply history and the stop in one transaction.
  No real provider proof, production changes, hosted migration or release.

## 13 December 2026 · latest evidence and rebuild

- 23:54 UTC · Legacy candidate only. Missing checkpoint reached simulated
  submission; a removed mailbox grant reached simulated watch renewal.
  Reproduced both before correction. Node 22 `npm test` (171), legacy
  build, Deno shared tests (12), offline ledger and handler rehearsals passed.
  Unread history held both modes without a claim; the separate sent-only
  follow-up with lost provider receipt stayed held through a stopped restore.
  Both renewal endpoints revalidate the current owner before refresh and
  watch. Initial and follow-up delivery hold missing, expired, malformed,
  errored or unconfirmed tracking. Newer Gmail profiles trigger a read-only
  history check (10 seconds, at most 10 additions, SENT without INBOX).
  An inbound addition, ambiguous history or failed read stops submission.
  Only the webhook may advance the saved cursor. A changed local checkpoint
  after claiming requires reconciliation. The offline reservation now takes
  a final text checkpoint and locks the matching mailbox for the transaction
  only. Never install as a migration or retain a previous overload.
  Run the two isolated rehearsals documented at 22:55 below. This does not
  prove push delivery, prevent replies racing an external call, or establish
  production recovery. Verify real subscriptions and provider permissions in
  Phase 1; see [operator controls](OPERATIONAL-CRON-JOBS.md#candidate-only).
  No legacy handlers, database changes or providers deployed.

- 23:38 UTC · Contact evidence candidate. On Node 22, `npm test`
  (170 passed), `npm run build`, `SF_STANDARD_UI=1 npm run build:workspace`
  (bundle size warning), Deno shared tests (12 passed) and
  `node scripts/security/rehearse-handlers.mjs` passed. Alder and Birch
  projections now require a dated, paired lead send before showing initial
  activity or a follow-up review. Separate dated calls and communication
  events remain independent. No provider delivery or consent inferred.
  The legacy browser and sender must be reviewed together: an old success
  response without a persisted send time and revision now requires
  reconciliation. Neither is part of the staging workspace. No production
  rollout. [Prior offline recovery CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49179231183)
  passed all four checks on bb6d3b7.

- 23:30 UTC · [Post-submission recovery](PHASE-0-RECOVERY.md#post-submission-recovery--13-december-2330-utc)
  passed through the isolated PostgreSQL/PostgREST/Deno handler exercise.
  Containment refused a busy writer. The idle retry and separate restore
  retained the unresolved follow-up without enabling another submission.
  This is a stopped state, not a rollback to an older sender or permission
  to restart any service.
- 23:24 UTC · [8d46aac](https://github.com/gregclarkgsd/sitefinder/actions/runs/49178305032)
  passed four checks. Staging only: guarded account update applied and
  source fingerprint matched the fresh definition. Render 03695c0, operator
  render-ui --catchup --files passed both admins and both viewer selections
  for register, research, notes, recovery, API/MCP and private files.
  pairing-fixture passed six redirects and three logouts per simulated
  provider, with no real provider access. Zero sessions, active workers
  and queued/running research after each run. No timed expiry rerun.

- 23:18 UTC · Offline account evidence fix. Added two malformed staff
  cases; the prior restore failed its single-member assertion. Require
  finite confirmation and, where present, ban end dates. Reject internal
  Unicode whitespace before assigning a valid masked address. Only one
  of 13 former-staff fixture users qualifies; both tenant checks deny
  non-finite dates. Node 22, PostgreSQL 17: `bash scripts/security/hosted/offline.sh`
  and `bash scripts/security/hosted/ci.sh` passed. The latter exercises
  the generated fresh staging schema in a network-disabled container;
  it does **not** update an existing service. Reconcile the active_account
  definition before a hosted change. [Prior CI on aa0f449](https://github.com/gregclarkgsd/sitefinder/actions/runs/49177608271)
  passed all four checks.

- 23:15 UTC · [Expanded private history rehearsal](PHASE-0-RECOVERY.md#expanded-fictional-cohort--13-december-2315-utc).
  Node 22 and PostgreSQL 17, `bash scripts/security/hosted/offline.sh`
  exited 0, including both contractors and disposal. 11,182 fictional
  records held, restored and compared. No app records released from that
  archive. A separate wrong-project reply and a malformed opt-out stopped
  at source. No production access, changes to deployed code or new grants
  outside the temporary fixture. A masked real run remains unapproved.

- 23:06 UTC · Follow-up queue amendment, **offline only**. The candidate
  scheduler now requires the service-only legacy_followup_queue RPC in
  the same private receipt proposal as dispatch. It excludes missing or
  mismatched receipts and pending reservations before the 20-row limit.
  Held rows count towards deferred, not attempted; the run remains incomplete
  until reconciled. The sender still performs independent checks. A row marked
  sent without a message ID continues to block submission under existing
  policy, even when that row is held. Never switch on the scheduler to test.
  Both offline commands below passed: 21 earlier historical rows with
  message IDs but no new approval, then one verified sequence. 22 due,
  21 held, one attempt, one uncertain delivery, zero attempts on the next
  run. No mailbox connected. Deno 12 passed. [Previous CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49176170478)
  passed all four jobs on e9097a1.

- 23:01 UTC · Legacy follow-up eligibility, **offline only**. The previous
  integrated run could simulate a chase by changing a disabled public flag
  and dates after first contact. The initial request must now explicitly
  repeat the reviewed choice; only the private receipt of a confirmed send
  schedules a next step. No backfill from historical flags. The database
  checks the prior message, thread, approver, sender, recipient, project,
  due time and sequence step. An ambiguous outcome holds the reservation.
  This is a service-side workflow record, not proof of consent or an
  independently signed approval. An old due job without evidence can stop
  a batch; reconcile historical jobs before even considering scheduling.
  Keep schedules disabled. Never deploy the browser, sender or proposed
  database function in isolation. The signature changed; never install
  the offline SQL as a migration or leave an old overload callable.
  Both commands below passed. The driver first verifies a five-day due
  time then ages the synthetic records by one week before losing a simulated
  Gmail response. The ledger fixture rejects a default without a receipt,
  changed thread and disabled sequence; the valid follow-up records its next
  receipt. Node 165, Deno 12 and build passed. [Prior CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49175641699)
  passed for fdc627b; the two database rehearsals run separately.

- 22:55 UTC · Legacy importer → queue → reviewed handoff → sender, **offline only**.
  A changed contact previously reached simulated submission. Require the listed
  address, manager and company snapshot before an approved-lead CRM handoff
  and delivery (including follow-ups), again after claiming, and inside the
  mailbox reservation. Hold for human review rather than silently replacing
  a recipient. Does not verify a buyer, protect an in-flight external call
  or authorise alternative recipients. No hosted schema or handler changes.
  The [integrated rehearsal](../scripts/security/rehearse-handlers.mjs)
  uses Node 22, Deno 2.8.1 with the locked dependencies cached and local
  Docker with the pinned PostgreSQL 17 and PostgREST 16.1 images cached.
  Run `node scripts/security/rehearse-handlers.mjs` from the repo. The
  [Deno driver](../scripts/security/legacy-handlers.ts) runs without network,
  file or environment permissions. It feeds synthetic CCS, Auth and Gmail
  replies; the SDK sends actual REST requests via a pipe to the isolated
  database. The successful CRM handoff is seeded, not executed.
  1,445 baseline → 1,446 with the committed response dropped → repeat:
  one queued lead, three completed runs, 1,446 active schedule matches.
  Changed address refused by both services. Restored contact: one simulated
  submission and receipt, replay held. Simulated uncertain follow-up retained
  the reservation without an extra receipt, replay held. Largest fictional
  request 7,507,213 bytes. Not evidence of hosted gateway limits or latency.
  Separately run `node scripts/security/rehearse-ledger.mjs` to repeat
  four-way contention and the changed buyer/contractor reservation checks.
  The legacy inbox moves stale approvals and due follow-ups to review,
  hides Available and blocks approval. Component render checked for queued,
  approved and due cases with the contact check returning false. Node 22:
  165 tests and build passed, Deno 2.8.1: 12 tests passed. Rehearsal uses
  a disposable signed service JWT on the loopback bridge (no hosted gateway
  or real Auth). Legacy only; not a workspace, production or provider release.

- 22:40 UTC · [Legacy import publication proposal](../scripts/security/staging/legacy-import.sql)
  only in the disposable restore. The old schema admitted two running
  attempts and a separately committed project and queued lead survived a
  failed schedule write. This does not explain a specific production
  discrepancy. Candidate uses a single running import and publishes both
  projections, trigger writes and the matching receipt together. No page
  write fallback. A lost response cannot overwrite a completed run or
  authorise downstream CRM work. Node 22 + PostgreSQL 17:
  `node scripts/security/rehearse-ledger.mjs`. The deliberate importer
  grant removal and note change are now reversed and the restore rechecked
  before application tests. Forced failure rolled back, 1,445 fictional
  rows reconciled including a failed detail, second import added and
  changed zero rows. The repeat initially exposed an incorrect comparison
  against an unverified detail hash; fixed and retested. Deno intercepted
  HTTP: duplicate run, lost/wrong receipt, RPC refusal, verified success.
  12 Deno and 164 Node tests plus build passed. No hosted payload/timeout
  claim. **No deployment**: requires a separately reviewed database
  change, prior running-job reconciliation, matching caller, exclusive
  cutover and rollback; do not install the offline fixture or deploy the
  handler alone. Keep mirror and scheduler off during rehearsal.
- [29237ac CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49173297028)
  passed all four checks. Offline SQL is exercised separately.

- 22:34 UTC · Legacy dispatch reservation, **offline only**. Before the
  change a simulated busy mailbox still reached submission. Both manual
  and follow-up handlers now require a one-use ticket. The SQL is an
  [isolated proposal](../scripts/security/staging/legacy-dispatch.sql),
  NOT installed or in migrations. Missing RPC means no send. Never deploy
  the sender alone. The ticket stays pending on timeout, lost receipt or
  changed state. There is no automatic expiry. A definitive rejection
  requires a restored lead; success requires the matching communication.
  With Node 22 and PostgreSQL 17 run `node scripts/security/rehearse-ledger.mjs`.
  After ledger checks only the disposable restore gets the proposal.
  Four leads passed preflight at 59; four independent PostgreSQL sessions
  got one ticket. Unknown hold, stale day, late suppression, rejection,
  stale receipt, replay and refusal at 60 passed. Node 164 and Deno 11
  tests and build passed using the commands in the 14:41 entry. HTTP
  interception and database tests are separate, not an integrated send.
  Old writers cannot be assumed to honour the ticket. Keep delivery off
  pending reconciliation of pre-existing claims, exclusive caller cutover,
  operational recovery for unresolved tickets, reviewed database change,
  rollback, provider acceptance and explicit approval. No workspace changes.

- 22:27 UTC · [03695c0 on Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfhm5nb9u1s739je5tg)
  matched all eight files and [four CI jobs](https://github.com/gregclarkgsd/sitefinder/actions/runs/49171818370).
  Hosted operator `render-ui` with this revision and `--catchup --files`
  passed both admins and both viewer selections (shortlist, API, MCP,
  research, private files, notes, recovery). No sessions, active workers
  or open jobs before or after. No new timed expiry or production test.

- 22:20 UTC · Workspace shortlist candidate. API now supports the
  [personal catch-up and contact filters](../mini-crm/README.md) used by
  MCP. Node 22 `npm test` (163) and standard workspace build passed. Local
  HTTP and in-memory MCP with simulated Auth/REST: both teams, same four
  project IDs with different prior calls. Tested baseline exclusion,
  one microsecond after review, UK midnight, viewer without a review,
  suppression read failure and repeated filter rejection. No live data.
- [5373941 CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49171407328)
  passed all four jobs. The legacy Edge functions remain undeployed.

- 22:16 UTC · [Legacy operator scopes](OPERATIONAL-CRON-JOBS.md#legacy-operator-permissions-candidate-only)
  candidate only. With a simulated confirmed staff user and no grant, the
  manual project handler reached selection validation (400); now it stops
  at 403. Separate grants cover project, lead, mailbox and delivery access.
  Both send paths held late mailbox changes and suspended approvers after
  claim, without submission. Revoked setup denied callback and watch but
  left owner disconnect available. Node 22: 162 tests and build passed.
  Deno: 11 offline tests passed with intercepted HTTP. No account grants,
  Edge deployment or real provider calls. These are legacy-only changes
  and do not replace workspace roles or release an integration.
- [bcbebb1 CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49170988040)
  passed all four jobs. The populated archive run below was separate.

- 22:12 UTC · [Populated legacy repair rehearsal](SUPABASE-MIGRATION-REPAIR.md#disposable-ledger-rehearsal--13-december-2026)
  passed offline with 26 drift tests. Both repair paths preserved the
  application dump and effective access checks. A fresh database restored
  from the synthetic archive matched, and the partial ledger recovery
  rolled back. These are local results, not evidence of an actual GSD
  backup, verified ownership or authorisation for hosted repair.

- 22:03 UTC · [da9c7e1 CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49169573810)
  passed four checks. Separately, the workspace [simulation](../scripts/security/staging/handoffs.sql)
  now requires a positive per-tenant mailbox allowance before a Gmail claim.
  No shared limit or default. In the offline command below, each contractor
  independently claimed one slot; absent and zero limits both blocked.
  On the race fixture, four concurrent sessions competing for the same buyer
  claimed once. Four different buyers then competed for one remaining slot.
  Before the allowance lock, multiple claims succeeded; now exactly one.
  [Outstanding and uncertain claims](../scripts/security/staging/allowance-test.sql)
  still counted after three days. A 23-hour confirmation counted and a
  25-hour confirmation freed capacity. No automatic requeue or quota reset.
  Counts cover only this ledger, not independent mailbox activity or legacy
  sends. This is a rolling 24-hour simulated limit, **not** the legacy
  London-calendar quota or a resolution of its production release hold.

- 21:59 UTC · Simulated provider handoffs only. Reproduced a missed inbox
  reply before an Attio preview. Run `bash scripts/security/hosted/offline.sh`
  on the private PostgreSQL 17 fixture with Node 22. Across two tenants and
  both routes, [44 cases](../scripts/security/staging/contact-guards.sql)
  now include inbound sender vs receiving mailbox, the same project vs an
  older reply elsewhere, a recent lead-only send, uncertain delivery and
  an existing thread. A reply pauses another first approach on the job
  (or the same recipient elsewhere within 24 hours); it is not an opt-out.
  [Eight late changes](../scripts/security/staging/both-providers.sql)
  (reply or opt-out on a different job after approval) blocked without a
  claim. All four positive controls still finished once. This does not
  test a change during external delivery. No real provider access.
- 21:57 UTC · [45d41bd CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49169280611)
  passed four checks. Separately, [private archive rehearsal](PHASE-0-RECOVERY.md#read-only-history-rehearsal--13-december)
  matched 3,932 held records after dump and restore. No live data.
- 21:52 UTC · [6b7f868 on staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfh547b9u1s739hmep0)
  matched the health revision and eight standard UI files. [CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49168019245)
  and hosted render-ui --catchup --files passed for both admins and both
  viewer selections: notes, research, private files, recovery and MCP.
  Zero sessions, active workers or open runs after cleanup. One project per
  contractor; cross-project contact holds were verified offline only.
  No runtime changes in the two subsequent rehearsal checkpoints.

- 21:44 UTC · Candidate: suppressions without an unsubscribe timestamp now
  also hold matching addresses across projects in that workspace. This is a
  protective hold, not confirmation of a request. Reproduced the previous
  false prospect on an inactive job with the same contact; 162 Node tests
  now pass. Run `npm test` and the [offline recovery exercise](PHASE-0-RECOVERY.md).
  On the isolated database, a leading narrow space and tab and trailing
  nonbreaking space and BOM previously defeated a simulated Attio stop.
  Use the same trim set for handoffs, recipient locks and prior history.
  [Sixteen preview cases](../scripts/security/staging/contact-guards.sql)
  cover suppression, prior outreach and independent unsubscribe/status
  holds on both routes and both teams, with the other team's preview intact.
  All four post-approval, pre-claim opt-outs blocked without a claim; rolling
  each scenario back let the original synthetic handoff finish once. No
  provider requests, hosted SQL changes or evidence of delivery. A claim
  does not address an opt-out arriving during an external provider call.
  [Recovery replay CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49167481210)
  passed on de3bdc3. Offline tests are separate from those four CI jobs.

- 21:05 UTC · [dd64f70 on staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfgf4mtlv9c73dfpbbg)
  passed the signed-in walkthrough for both admins and both viewer
  selections. HTTP, MCP and browser award comparison distinguished a
  returned quote from the named winner. Eight standard assets and the
  health revision matched; zero sessions, active workers or open runs
  after cleanup. No new timed expiry, provider or worker activation test.
  [2252ecb](https://github.com/gregclarkgsd/sitefinder/actions/runs/49163463007)
  and the [read-only history exercise](PHASE-0-RECOVERY.md#read-only-history-rehearsal--13-december)
  are offline recovery changes only. No staging runtime change or live
  history read required. Release remains on hold.

- 20:53 UTC · [34da049 on Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfg9l0473hc73aius0g)
  passed [all four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49161736336)
  and the signed-in walkthrough for both admins and viewer selections.
  Eight files matched after switching the local comparison from licensed
  to standard UI. Both local variants passed the simulated history outage
  and refresh. Hosted: five accounts, four memberships, two objects and
  46 runs. Zero sessions, open runs or active workers. No new expiry test.

- 20:43 UTC · [05a4e80 on free Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfg3ma9lscs738qgt0g)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49160381534),
  the full health SHA and all eight build files. 161 local Node tests.
  Run `node scripts/security/hosted/operator.mjs render-ui 05a4e806b6480108475d5cc59df5194e6ccb34be --catchup --files`
  only on the approved staging revision. Both admins and both viewer
  selections passed GET projects and MCP search_projects for quote_review
  all/due/overdue/today/upcoming/undated. Birch alone has one undated
  quote. Positive dated examples and London clock boundaries tested locally.
  First browser pass stopped in Alder buyer research; exact cause unknown.
  One recent synthetic Alder session remained. Rotated that fixture only,
  verified zero sessions, added narrower checkpoints, waited for the empty
  result and made failure cleanup await Auth's response. Full rerun passed
  including buyer checks, research, notes, private files and recovery.
  Final counts: five accounts, four memberships, two objects, 46 runs;
  zero sessions, active workers or open runs. No new timed expiry exercise.
  [Staff recovery](PHASE-0-RECOVERY.md) exercised separately on fictional data.
  Production remains on hold.
- 20:29 UTC · [fa2c1e8 on free Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcffu66gekts73aup5ug)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49158833986),
  health SHA and eight standard assets. Signed-in `operator.mjs render-ui`
  with the full SHA and `--catchup --files` passed both admins and both
  viewer selections in the UI, API and MCP. Only Birch's buyer appeared
  under Recheck buyer. Private files, notes, research, quote dates and
  recovery passed. Readback: 4 memberships, 46 runs, no active workers,
  open runs or sessions. Isolated `local-expiry.mjs --workspace` passed
  all four selections and cleanup after two interrupted runs (fixture
  account setup, then first login). Local-only login wait extended;
  original cause not established. No new timed expiry or worker run.
- 20:15 UTC · [Legacy provider controls](OPERATIONAL-CRON-JOBS.md#candidate-only)
  tested offline with intercepted requests: 159 Node tests and 10 Deno tests
  (`deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`).
  One-use state, current operator, exact mailbox, fixed return origin, active
  cursor preservation, disconnect and independent pause switches covered.
  No Edge deployment. Recovery readback matched all 22 source files across
  ten functions; the historical SDK version of renew-gmail-watches remains
  unproved. This is **not** a verified rollback or live integration test.
- 19:55 UTC · [Offline recovery](PHASE-0-RECOVERY.md): masked project
  keys now work in the register and agent. Unconfirmed commit, second
  operator, decision swap and fresh readback exercised. Separate volume
  test held all 2,027 raw projects with no prospects visible. Synthetic
  only; real rehearsal and release still held. No runtime change.
- 19:47 UTC · [6d7a44a staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcffbaugekts73at731g)
  matched [all four checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49154781523)
  and eight assets. Signed-in render-ui --catchup --files passed both
  admins and both viewer selections. Birch's returned quote was undated,
  not overdue. No active workers, jobs or sessions after sign-out.

- 19:40 UTC · Quote-review follow-up: package quotes without a team
  outcome now appear even before pipeline updates. See [walkthrough](../mini-crm/README.md).
  158 tests, standard build and isolated signed-in --workspace passed all
  four selections after correcting an empty-state test. The hosted check
  is operator.mjs render-ui with the new SHA and --catchup --files.
- 19:37 UTC · [05093d1](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcff6eavcj2c73d0vbfg)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49153559848)
  and eight assets. Both worker completion retry and Realtime runs passed
  on synthetic staging via loopback with the deployed viewer (Alder
  removed on dc8a8b0, Birch removed on 05093d1). 23 completed runs per
  tenant across three bindings each; four memberships, no sessions, open
  jobs or active workers after cleanup. Claim retirement only exercised
  in disposable databases. No production or provider changes.

- 19:21 UTC · [dc8a8b0](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfev3i9lscs738nbsu0)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49151941092)
  and eight assets. After synthetic_project_package_evidence, hosted
  render-ui --catchup --files passed direct access, API, MCP filters,
  private files, research, recovery, package drawers and logout in both
  admin and viewer selections. Two records, four memberships, 42 retained
  runs, zero active workers, sessions or outstanding jobs. No production
  or external provider changes.

- 19:14 UTC · Synthetic package pilot: see [replay instructions](../scripts/security/hosted/README.md#package-evidence).
  156 Node tests, signed-in local workspace (four selections) and offline
  Admin desktop / Viewer phone passed. This checks a read-only projection,
  not a tender board integration or permission to use real records.
- 19:07 UTC · [ace40fa](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfeog7f3r2c738ktsfg)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49150492614)
  and eight assets. Hosted synthetic worker checks via loopback verified
  retries after approval left the approved rows intact. Reconnect with
  Alder revoked used 01d2ef8, Birch revoked used ace40fa. Eight receipts
  matched bindings and runs; four memberships restored, 42 retained runs,
  no open jobs, active workers or sessions. Terminal run retries and
  abandoned claims are separate from evidence delivery.

- 18:50 UTC · [01d2ef8](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfef5g473hc73adehl0)
  matched [four CI checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49148409015)
  and all eight served files. Hosted render-ui --catchup --files passed
  both admins and both viewer selections. Separate check --reconnect and
  --reconnect-birch runs pinned to 01d2ef85de5059ce61629f246a0955899c16b64c
  closed each revoked drawer on reconnect and retained the other team.
  Verified Render file, project and MCP; delayed file and worker API on
  loopback with hosted Supabase. No foreign markers. Restored four memberships,
  two expected notes, two objects; 38 synthetic runs, zero sessions, active
  workers or open jobs. No timed expiry repeat. Contractor award examples
  remain offline only. This deployment predates evidence retry receipts.

- 18:20 UTC · [ac547c9 on Render](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfe2f0473hc73ac6ppg)
  passed [four CI jobs](https://github.com/gregclarkgsd/sitefinder/actions/runs/49145541180).
  Revision readback and all eight standard assets matched. 155 Node tests.
  Hosted operator `render-ui ac547c900367ad8437f80452cfb71e8ed9621d97 --catchup --files`
  passed for both admins and both viewer selections, including missing
  finish dates, API/MCP filters, notes, files, recovery and buyer research.
  No timed expiry rerun. Readback: four memberships, two expected notes,
  two objects, zero sessions, active workers or open jobs. Dated Q1/Q2
  and malformed dates tested separately offline with `finish-preview.mjs`.
  Site finish is not the trade start, buying date or a contract award.
  Both [disposable migration recoveries](SUPABASE-MIGRATION-REPAIR.md)
  also passed; no live ledger changes. Continue synthetic rebuild only.

- 18:05 UTC · [5a0a46d deployment](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfdrmd6e07s73ce92ug)
  matched [all four checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49143947967)
  and all eight standard workspace assets. Node 22: 154 tests passed.
  Hosted operator `pairing-fixture` passed with simulated providers. Then
  `render-ui 5a0a46debbe77451bceb19989a3ca60c9b87e01a --catchup --files`
  passed for both admins and both viewer selections, including Alder with
  no contact logged, Birch with a call, research, notes, files, recovery
  and agent searches. Zero sessions, active workers or open jobs afterwards.
  No real provider calls or legacy deployment. The later offline recovery
  changes do not affect the Render runtime.

- 17:53 UTC · [2879494 on Render](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfdm8bl550s738qc4v0)
  matched [CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49142775105).
  Hosted operator `render-ui 287949405dff481f0a9115aed6bb547b88093159 --catchup --files`
  passed both admins and both shared viewer selections, including the role
  filter (Buyer under procurement, no QS results). Zero sessions, active
  workers or open jobs afterwards. All eight served UI assets matched the
  standard build from an isolated export of the commit. The original Mac
  checkout included ignored Nexa sources in standard CSS. After separating
  the licensed stylesheet the standard build on that Mac matched all eight
  deployed assets too. The licensed bundle was not deployed.

- 17:44 UTC · [aef8f94 deployment](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfdi2rl550s738q0l3g)
  matched [four passing checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49141855537).
  Repeat with `node scripts/security/hosted/operator.mjs render-ui aef8f94ea249be861f15f8aff9bddb70b8216a41 --catchup --files`
  after checking the synthetic project is idle. Both admins and the shared
  viewer in each workspace passed browser, API, MCP, file, research and
  recovery checks. Combined buyer review + no contact: Alder one, Birch
  zero. Viewer without a review: control absent and MCP comparison refused.
  Cleanup matched the counts below. Production remains on hold.
- Subsequent [legacy machine identity changes](OPERATIONAL-CRON-JOBS.md#candidate-only)
  are for review only. Offline Deno fixtures exercise cross-job rejection
  and simulated dispatch. No live settings changed or provider calls made.
  These functions are not part of the Render workspace app.

- 17:38 UTC · [bcb5487 deployment](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfdf5ugekts73anuln0)
  matched [CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49140190284).
  Hosted browser and MCP Buyer research showed only the selected project
  for each admin and each viewer selection. New jobs with no contact logged:
  Alder Mill included, Birch Hall excluded (phone call). Read-only drawers,
  personal review separation, private files, 17 research rows each, outage
  recovery and logout passed. Five synthetic identities, four memberships,
  two notes and two objects retained; zero sessions, active workers or open
  runs. No production changes. This predates the combined buyer/review filter.

- Both directions passed on the deployed c381fe5 browser. Use the hosted
  operator instructions for separate `--reconnect` and `--reconnect-birch`
  runs pinned to c381fe519bfc53a3dc52ab6a24ddc29efa71993d. Viewer access
  was removed during interruption. The revoked drawer closed, the other
  contractor remained accessible and no foreign Realtime marker appeared.
  Delayed files and worker calls used loopback against staging. Both notes
  and all four memberships restored, zero sessions, active workers or jobs.
- [Recovery checkpoint](PHASE-0-RECOVERY.md) at 87c6b3f: 63 fictional
  inputs, 14 restored, 49 held. All four CI jobs passed. All ten deployed
  function sources were preserved privately, not as a runnable backup.
  Watch renewal v1 uses a major-only dependency. Confirm the original build
  and settings before replacing it. Never infer rollback readiness from CI.
- [Buyer research](../mini-crm/README.md) is a subsequent register and
  workspace agent change. Offline demo: desktop admin and mobile viewer,
  both workspaces, light and dark, all three drawer prompts. No provider
  calls. The c381fe5 staging evidence does not cover this change.

## 13 December 2026 · synthetic staging accepted, production held

[c381fe5 CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49129353202):
four jobs passed. [Render staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcfbs2qvcj2c73cneqm0)
health matched c381fe519bfc53a3dc52ab6a24ddc29efa71993d. Hosted operator
`render-ui` with that revision and `--catchup --files` passed for both admins
and both viewer selections: notes, research, project recovery, private file,
API and MCP. Alder Mill had no contact, Birch Hall had a call. No sessions,
active workers or open jobs remained. Legacy services are not deployed here.

See [recovery inventory and disposition](PHASE-0-RECOVERY.md) for all 37
public tables, the expanded synthetic rehearsal and outstanding evidence.

## 13 December 2026 · legacy identity boundary, candidate only

The legacy API accepted a synthetic anonymous identity with a matching
email suffix (HTTP 200). This was a local fixture, not evidence of live
access. The API, HTTP MCP and all five legacy Edge user entry points now
require a server-verified user ID, explicit non-anonymous status and a
confirmed GSD email. Missing status is a denial: verify the Auth response
shape before rollout. User metadata is not proof. This check does not
replace workspace membership or change worker or cron credentials.

Legacy API and MCP now refuse even an empty workspace selector before
local preview or token handling. Reproduce with Node 22 `npm test` and
the offline Deno command below. The server fixture exercises the list,
MCP and research commands, rejects incomplete users and misrouted requests,
and accepts a confirmed operator without contacting an external service.
The separate workspace tests still require current membership. Not deployed.

## 13 December 2026, 14:41 UTC · legacy pre-send checks, candidate only

The previous candidate omitted two stops from live sender v17. Read-only
metadata comparison: the trimmed production function body hash matches
the [October policy](../supabase/migrations/20261007145812_sitefinder_multi_contact_per_project.sql).
No production RPC call, including dry-run: it logs its result.

The legacy sender now requires the database policy before fetching Gmail
credentials for either initial or follow-up. It checks the approved sender,
London-day cap, recipient and project history, and missing Gmail receipts.
The sender also checks logged outbound email count after claiming; a missing
count, 60 or more, or crossing London midnight holds the claim for review.
Future-dated receipts count conservatively. Reject rather than dispatch old
batch and dry-run requests. Policy details stay server-side. This restores
legacy protections only; do not apply a shared mailbox or quota to tenants.

Reproduce with Node 22 `npm test`, `npm run build`, Deno 2.8.1
`deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`.
The new handler fixture intercepts all HTTP for both modes. Denied checks
stop before Gmail; a full daily count holds the claim. Only the cleared
case reaches one simulated submission, receipt and communication log.
The browser helper distinguishes an explicit hold from an unknown outcome.

**Not release approval.** Counts are not atomic reservations across leads.
Keep delivery disabled until concurrency/commit behaviour, operator
preview compatibility, live multipart copy, reply dispositions and rollback
are reconciled. Do not redeploy v17, enable cron or connect providers.

## 13 December 2026, 14:31 UTC · hosted sign-in, simulated CRM and inbox

Ran [pairing-fixture](../scripts/security/hosted/README.md#provider-return-walkthrough)
on a clean Node 22 standard build of 6226430 with the operator changes in
this checkpoint. HTML and JS matched the previously verified staging build.
Browser on localhost, hosted staging Auth and memberships, Realtime off.
The first comparison stopped because the fixture treated JSON as form data.
Checked zero sessions before retry. Corrected the fixture and repeated both
providers for both contractors, exit 0. Twelve 303 returns and six logouts.

Same fictional buyer and domain: Alder linked, Birch conflicting employer.
Only the two expected fixed lookups per admin. No comparison before pairing
or after disconnect. Drafts did not count as contact. Only the first job
showed a reply. Opt-out blocked both jobs without inventing or losing a
reply. Viewer excluded in both teams. Before and after: five users, two
admins, two viewer memberships, two projects, one communication, zero
sessions, active workers or queued/running jobs.

No real provider contact, registration or consent. No Render changes.
Account setup approved, personal verification outstanding. Separate gates
remain for real provider access, source rights, historic ownership, masked
restore, migration reconciliation and deployed function recovery.

## 13 December 2026, 12:34 UTC · browser pairing with hosted staging Auth

[Browser rehearsal](../scripts/security/hosted/README.md#provider-return-walkthrough):
both admins completed and disconnected the right test account after declining
and then selecting the other account. The shared viewer could not pair in
either contractor. Both providers simulated; 12 HTTPS returns and six logouts.
Staging readback: zero sessions, active workers and pending runs; four
memberships intact. Callback server local, not Render. No real provider
credentials, consent, revocation, messages or customer data.

Agreement review moved to the [commercial launch checklist](COMMERCIAL-LAUNCH.md).

## 13 December 2026, 12:21 UTC · synthetic transfer only

The [offline rehearsal](PHASE-0-STAGING.md#synthetic-legacy-transfer-rehearsal)
preserved verified phone history and independently approved opt-outs for
both teams. Of 42 inputs, 14 were restored and 28 held, then rolled back.
No hosted data moved. The [Render test operator checks](https://github.com/gregclarkgsd/sitefinder/actions/runs/49108628629)
passed CI on 351d9da; the running application is still ace4abb.

## 13 December 2026, 12:18 UTC · Render verified, synthetic only

The [deployment](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf8da6tlv9c73cntk60)
and [green CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49103131232)
match ace4abb8d8a14a01f69dbf44ccef3f3518399dc6. The hosted walkthrough
passed at 12:13 UTC: both admins and both viewer selections, 12 research
rows per contractor, correct history, catch-up, files, notes, API, MCP,
browser recovery and logout. The one-hour expiry run was on 008633b.

[Deployed viewer revocation](../scripts/security/hosted/README.md#hosted-browser-interruption-and-worker-exercise)
passed both directions with the updated test operator. Initially both
pre-removal events arrived but in reverse order; after serial confirmation
each reconnect cleared the revoked drawer, retained the other workspace
and denied the removed file, project and MCP request on Render. Worker
and delayed file tests used a loopback API with hosted Supabase.
Final readback: five users, four memberships, two projects, two restored
notes, two private fixtures, 30 synthetic runs (24 before), zero sessions,
active workers or pending jobs. Staging advisors: informational only.

No production change, external account or delivery. Neither provider pair
exists yet. Keep the [sandbox requirements](PHASE-0-SANDBOX.md), historical
ownership, source rights, authorised masked restore, migration ledger and
deployed function reconciliation open. [Release order](#release-order-and-stop-conditions).

## 13 December 2026, 11:19 UTC · combined staging isolation

[86d9135 CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49102236290)
passed four jobs. The [hosted revocation exercise](../scripts/security/hosted/README.md#hosted-browser-interruption-and-worker-exercise)
passed in both directions on that application build with the new operator.
One earlier marker sequence assertion failed. Browser and API were on
loopback; hosted Auth, database, subscriptions and private Storage were real.
Do not infer a Render or legacy function rollout. Provider, rights, masked
restore and production reconciliation gates remain open.

## 13 December 2026, 09:57 UTC · Attio preflight, local only

Both legacy sync paths check the current company and contact before
creating either or saving their links. Mismatched saved IDs, an existing
person without a matching contractor, and conflicting client/contractor
identities stop the handoff. The project sync reuses a shared company
when both roles identify the same source. Supersedes the 09:09 ordering
limitation below. Name matches alone are still not proof of legal identity.

Run `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
with Deno 2.8.1. Seven passed, including both contractors in both sync
paths with simulated provider responses. Conflicts produced no company,
person or link writes. Error reporting and earlier schema setup are separate;
provider writes are not transactional. No deployed Edge change or provider access.

## 13 December 2026, 09:49 UTC · staging accepted for synthetic reads

Deployed and verified **008633b** only. The [hosted walkthrough](../scripts/security/hosted/README.md#natural-expiry-during-the-combined-walkthrough)
exited 0 at 09:48:50. Supabase readback 09:49:00: five users, two
contractors, four memberships, two projects; zero sessions, active workers
or open research runs. Render still served the expected revision and ready
workspace. Production and providers unchanged. Follow-ups 1c34f21,
9a946c4, c2e5ac9 and 27d660e are local, not part of this acceptance.

## 13 December 2026, 09:02 UTC · legacy cache candidate, local only

The prior five-minute marker timer skipped fresh records until their
30-minute expiry. Schedule reads ran at startup and on demand only.
This alone does not explain the 49-minute observation below. There is
no evidence of process uptime throughout that interval.

In legacy mode only, check both cache ages each minute and start reads
two minutes before expiry (30 minutes for markers, 15 for schedules).
No external request on a fresh tick. Share in-flight reads; bound schedule
paging to 20 seconds. On failure keep the last good data, mark stale and
allow a foreground retry. Health reports scheduleCacheStatus and
scheduleCacheLastAttemptAt separately. No cron, import or write.

Node 22 npm test: 144 passed. server-access.test.js advanced the clock
28 minutes without register reads, forced a schedule failure on simultaneous
ticks, observed stale status and recovered on demand. At an approved
legacy release verify both cache timestamps advance without opening the
list on an awake instance. An idle or stopped process cannot run timers.
Workspace mode still disables both caches.

## 13 December 2026, 08:32 UTC · deployment 008633b

[CI](https://github.com/gregclarkgsd/sitefinder/actions/runs/49087243084)
passed all four jobs. [Staging](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf5fiom7kps73d9hda0)
served 008633b6e77299a6a38b81f7c406282dce549426 with the workspace UI ready.
Initial state: five synthetic users, four memberships, two jobs and no
sessions, active workers or pending runs. Rotated the three human passwords
once; render-ui --catchup --files --expiry passed initial admin and
dual-viewer checks (eight research rows per company, correct notes, file,
contact history, personal cutoffs and MCP). The 09:32:47 UTC threshold
passed before the operator resumed. Original bearers denied before and
after same-session renewal; renewed bearers worked and were then denied
after logout before their own expiry. Direct reads, API and MCP covered.
Chromium subsequently passed list, note, research, private file and
interrupted-read recovery for both admins and both viewer selections.
Not proof of a browser refresh at the instant of expiry or a socket outage.

## 13 December 2026, 08:31 UTC · production feed readback

Read-only. Latest completed run 02:00:05–02:00:34 UTC: 1,445 projects,
1,445 details, zero detail errors, zero new, one changed. Active projects
and schedules both numbered 1,445; no active detail errors, unchecked
rows from before the run or null site_closed values. No sync triggered.

The legacy health endpoint initially reported stale markers (07:41:15).
Opening the signed-in register normally displayed 1,444 active projects
and health returned ready at 08:30:14 (3,004 markers, 1,445 schedules,
no cache errors). This is recovery after a read, not proof of a reliable
background refresh. The public marker file was last modified 03:00:01,
after import. Using the server's authority rule, 1,444 current IDs matched
the database, zero live-only and one database-only. No project names,
IDs or contacts retained here. Do not infer closure from absence.

To repeat: compare the latest ccs_sync_runs counts to active ccs_projects
and ccs_project_schedule, inspect /health before and after a signed-in
Projects read, then compare canonical IDs of the current filtered marker
feed to the active IDs using a full outer join with aggregate counts only.
Keep the two timestamps distinct. A later source may have different jobs.
No production configuration, schedule, data or outbound jobs changed.

## 13 December 2026, 07:37 UTC · hosted workspace passed, production on hold

[Render deployment](https://dashboard.render.com/web/srv-dceuool6e07s73aue8a0/deploys/dep-dcf4lftg1s2s739eed6g)
and [four passing CI jobs](https://github.com/gregclarkgsd/sitefinder/actions/runs/49082198649)
match PR #25 at 5c17ff17ad4d70a5443363b7a388250d63b81854.
Health and workspace config confirmed the exact revision, both read-only
features on, temporary connections off. No changes to production or providers.

| Hosted identity | Project 42 | Since my review | Private test file |
| --- | --- | --- | --- |
| Alder admin | Alder Mill · no contact logged | 1 | Synthetic alpha |
| Birch admin | Birch Hall · call logged | 0 | Synthetic beta |
| Viewer → Alder | Alder Mill · no contact logged | No personal cutoff | Synthetic alpha |
| Viewer → Birch | Birch Hall · call logged | No personal cutoff | Synthetic beta |

The [combined walkthrough](../scripts/security/hosted/README.md#combined-render-walkthrough)
passed on Render and hosted Supabase. API, MCP and Chromium agreed.
Each selection recovered its search after interrupted reads. Logged-out
access failed; final sessions, active workers and pending runs were zero.
This covers synthetic read paths; not writable reviews, a fresh worker or
token-expiry rehearsal, legacy production, or any external provider.
See [release order](#release-order-and-stop-conditions) before any rollout.

### Follow-up to 5c17ff1 · included in 008633b

On Realtime rejoin with a project drawer open, recheck access immediately
instead of waiting for the periodic check or closing the draft. Standard
workspace build passed. In Chromium with the fictional preview, open
project 42 as each admin and edit a note. Simulate interruption, reconnect
and invalidation with a delayed access read. The board and draft were
hidden while waiting, the same role retained the draft, and a second
reconnect as viewer removed the editor. The reopened note was read-only.
These were simulated connection events and roles, not hosted revocation.

### Contact projection · 07:46 UTC, included in 008633b

The workspace list and detail API now withhold structured site contacts
for closed, unchecked, future-dated or conflicting site status. A closed
site stays visible as a project but is not a contact gap. The legacy app
is unchanged. This projection does not revoke database grants, remove
historical source content or prove current source rights.

Standard build, six Node 22 tests (workspace-access.test.js and
mcp-date-filter.test.js), and local-expiry.mjs --workspace passed.
The network-disabled Auth/PostgREST/browser run gave each contractor a
distinct surveyor for site 42; both admin and shared viewer selections
showed the correct person in list and drawer. Zero sessions or enabled
workers at close. MCP search and detail negative cases used synthetic
rows in memory, not the hosted endpoint.

### Combined session lifetime rehearsal · isolated only, 07:55 UTC

Application candidate 1d7504e, operator change only. The optional
[timed walkthrough](../scripts/security/hosted/README.md#natural-expiry-during-the-combined-walkthrough)
and ordinary API walkthrough both passed. Two admins and a shared viewer
with both workspace selections retained the correct job, contact history,
catch-up result, notes, research and file after renewal. Original tokens
were denied after natural expiry and after renewal. Renewed tokens were
denied after local sign-out, before their own expiry. Direct database
reads, API and MCP covered. Zero sessions and enabled workers at exit.

Reproduction for this ad hoc run: use local-expiry.mjs default disconnected
Docker fixture, mounting deploy/staging.mjs and mini-crm/dist read-only.
Load register-history.sql then register-catchup.sql after token-expiry.sql
before bind. Run the normal five-identity expiry test first to populate
reviewed research. In that same isolated namespace start deploy/staging.mjs
with fixture publishable key, synthetic revision, both read-only switches.
Route the two HTTPS origins to the local app and local Auth/REST, allow the
MCP server's loopback read, and serve the privateFixture handler with fake
Storage. Call render.mjs visit with the three human fixtures, catchup and
files enabled, first with expiry true, then without. Run close.sql and
the session/worker count checks. Real 30-second GoTrue tokens, PostgreSQL
and PostgREST; no hosted account, browser test or hosted expiry claim.

## Earlier evidence · superseded where the hosted run above applies

13 December 2026 02:16 UTC · [Staging-only private file bridge](../deploy/README.md#private-file-bridge)
prepared locally. Standard workspace build and Deno type check passed.
Run `node scripts/security/hosted/local-expiry.mjs` in the isolated setup.
Both admins and the shared viewer read only authorised fixtures. Workers
and foreign admins denied. Five sessions expired, renewed and signed out.
Both admin logouts during the read withheld the file. Zero sessions or
active workers remained. Real isolated Auth, database and REST; Storage
simulated. Separate intercepted bridge check: seven cases per contractor
(success, missing selection, revocation at either layer, substituted or
oversized file and upstream failure). This is not general document storage.

13 December 2026, 02:10 UTC · **First scheduled import after the permissions
change passed.** Read-only production check for 02:00 ≤ start < 02:10 UTC:
one `nightly-ccs-project-sync` in `cron.job_run_details` succeeded and one
`public.ccs_sync_runs` attempt started at 02:00:05 and completed at 02:00:34.
Matched by time window, not a shared run ID. No job was triggered. This
does not establish detail completeness, Render cache freshness, or signed-in
access. The one-off reminder is retired.

13 Dec 02:04 UTC · [Synthetic catch-up](PHASE-0-SECURITY.md#personal-register-reviews)
prepared locally, then deployed at 07:36 UTC. No provider connection
or approval to send. The new read-only demonstration
does not certify the full tenant schema or writable personal review path.

CI coverage: the four jobs on PR #25 at 5c17ff1 do **not** compile the
new register. The root build targets the legacy app. Until workflow
changes are authorised separately, require the standard UI build and
manual staging revision check in [the deployment guide](../deploy/README.md)
in addition to green checks. The read-only service does not enable the
[connection changes](PHASE-0-SANDBOX.md#sign-out-during-connection-setup--13-december-0206-utc).
Those require independent provider approval.

## 13 December 2026, 00:55 UTC · live staging handover

**Production stays on hold.** Keep the release tracks separate:

| Track | Evidence | Next action |
| --- | --- | --- |
| Security [#24](https://github.com/gregclarkgsd/sitefinder/pull/24) | Open draft at f6a7a25, all four checks green. Earlier [hosted exercise](PHASE-0-SECURITY.md#approved-rerun--2301-utc) covered two synthetic contractors. | Keep the production reconciliation and scheduled import gates below. These checks do not cover the later app. |
| Workspace register | [Draft #25](https://github.com/gregclarkgsd/sitefinder/pull/25) targets #24. [Render](../deploy/README.md) moved from dd4df8e to 5c17ff1. | Keep manual deploys. Review the legacy Edge changes separately. |
| Hosted staging | Synthetic history at 20261213004922, catch-up at 20261213073405. Two admin and two viewer selections passed on Render. | Keep imports synthetic, files read-only and external providers off. |
| CRM and mail | [Sandbox mocks](PHASE-0-SANDBOX.md), not provider proof. | Only independently approved empty accounts. No sends, watches, CRM writes or customer onboarding. |

## Local follow-up · 13 December, 01:05 UTC

PR #25 at f938c91: four successful checks. Render health still reports
dd4df8e. Later local changes are **not** on either revision. They include
the legacy sync guard below, a [synthetic match comparison](PHASE-0-SANDBOX.md#test-contact-comparison)
and the [related job workflow](../mini-crm/README.md) shared with agent
search. The standard workspace build and offline demo compiled.
They don't change the hosted database or authorise a provider connection.

13 December 01:19 UTC: the [isolated restore](PHASE-0-STAGING.md#synthetic-legacy-transfer-rehearsal)
retained reviewed team history for both contractors and held 16 disputed
or unsupported inputs. The [quote review table](../mini-crm/README.md)
now shows internal dates without enabling outreach. Both are local only.
Still missing: real source and ownership approval, authorised masked
restore and full reconciliation, and verification of the new build on staging.

## Legacy register and import continuity · 13 December 01:49 UTC · local only

Do not publish these changes with the workspace deployment. Before a legacy
rollout, verify an authorised, masked CCS response contains a boolean
SiteClosed and an unambiguous site number (Id, SiteId or SiteID). This
is a proposed fail-closed contract, **not validated against live CCS**.
If no detail validates, fail the run before changing projects or schedules.
On partial failure retain the earlier raw snapshot and its date for review;
do not copy old contacts into current fields, mark the site checked or
automatically hand it off. Earlier programme dates may still be displayed.
Review recovered records manually: unchanged jobs are not automatically
replayed into Attio, nor should an old queued draft be reused unreviewed.

The legacy app reads the newest attempt by ID, including failed/running
attempts. Mark reviewed requires a matching completed catalogue with
complete detail checks; the device cutoff is the import completion time.
13 December 02:12 UTC, local follow-up: the previous run expires at the
next [02:00 UTC schedule](OPERATIONAL-CRON-JOBS.md), including when no
attempt row appears. Review, queueing and initial approval use this cutoff.
The shared provider check requires a site observation in a completed
run started in the current window. Recheck after claiming mail. Change
the legacy cutoff if the schedule changes; it does not apply to workspace
imports. Build and 11 focused register/sync tests passed, including a
summer-time boundary, missed night and late recovery. Not deployed.
This is not a transactional lock: overlapping imports remain a release
risk. A valid check does not prove recipient identity, permission, feed
completeness or that a draft is still relevant.

Offline reproduction: build with npm run build. Run the Deno workspace
boundary command below and node --test with src/registerSafety.test.js,
src/projectRecords.test.js, server-access.test.js and
supabase/functions/_shared/sync-safety.test.js. Build, boundary and 12
Node cases passed. Additional in-memory walkthrough (fetch intercepted,
no network grants, dummy credentials, mock database, no provider):

- Feed London markers 42–44. Return valid #42, #42 again for #43
  (previously checked), and 503 for #44. One verified detail, two
  errors, only #42 selected for simulated Attio; no previous #43 email
  promoted to current contact. All 503s: failed run only, no catalogue,
  schedule or provider write.
- Use a fresh open site, reviewed lead and matching draft digest.
  Running attempt, failed attempt, detail error and a check from the
  previous run each returned 409 before provider access on all three
  routes (project sync, lead handoff and email).
- The register distinguished complete, running, failed, partial,
  mismatched and unreadable imports. Only the matching complete example
  showed No contact logged and allowed a clean review cutoff.

## Legacy importer and Attio compatibility · review only

13 December, 09:06 UTC · local follow-up to 008633b. For the legacy
project-sync path, read both text forms of a CCS number before related
record writes. Stop that job on conflicting results, a stale stored
project link or a non-writable identifier. Do not pick the first of
multiple companies. Reject malformed record IDs. The shared Attio client
only retries reads and record searches. No second write with the stage
removed. A failed or uncertain write needs reconciliation before replay.

Deno 2.8.1: `deno test --cached-only --frozen supabase/functions/_shared/*.test.ts`
passed five tests including simulated ambiguous, missing and inconsistent
matches, timeout, 429, 503 and missing write acknowledgement. No live
provider. Not transactional: schema setup and other records may already
have changed when a later step fails. Existing company/person links and
name-only matches still need review. Production sender, lead handoff,
workspace API and provider settings are unaffected by that change.

09:09 UTC · both legacy Attio candidates now require a current matching
email and exactly one matching current employer before using an existing
person, including the handoff's second lookup. Project sync rechecks a
saved person ID and no longer upserts names and employers over an existing
person. A missing employer, multiple live employers, wrong link or uncertain
dates require review. Six Deno tests passed with synthetic payloads,
including the same address tested independently against both companies.
This does not establish name-only company identity, prevent a company
creation before a person conflict or authorise either path in production.

The 13 December staging release deployed only the synthetic private-file
reader, not the legacy Edge functions.
The local project-sync candidate **changes the manual batch contract**:

| Intent | Accepted JSON |
| --- | --- |
| Read schema only | `{"action":"inspect"}` |
| Sync selected jobs | `{"action":"sync","project_ids":["site42"]}` |
| Deliberate batch | `{"action":"sync_batch","offset":0,"limit":10}` |

Use exact stored string IDs. The existing importer already supplies the
explicit sync form in groups of ten. Check external callers before rollout.
Missing selections, unrecognised fields and conflicting forms stop with
400; a stale selection returns 409. Batches require a nonnegative offset
and a limit of 1–25. Do not treat an empty selection as a batch, or
interpret completion of a selection as success for each individual record.
Check failures and warnings before any retry. Use no real records for rehearsal.

With fetch replaced by fixture responses, ten malformed requests returned
400 before any fetch. A missing requested job returned 409. An empty page
returned zero and no continuation. Both cases made only a database read,
no CRM calls. Inspect made two simulated metadata reads. Existing Deno
workspace-boundary test passed. No live Attio transaction was attempted.

Compared with f257417c this branch also lacks the deal-link backfill
operation and webhook outcome-to-deal path. Keep those changes out of
production pending an explicit decision on the existing commercial workflow.
Preserve reply evidence and human review; a positive reply is not proof
of an award. Never transfer a fixed deal owner between contractors.

## Gmail checkpoint reconciliation

13 December 01:13 UTC, local candidate only. The historical comparison
below predates these changes. No function, scheduler, OAuth grant or
mailbox was changed externally. Do **not** deploy the directory wholesale.

- #11's daily `renew-gmail-watches` could overwrite unread history with a
  watch response. Preserve the existing scheduled route and cron-only
  authentication, not that cursor assignment. The candidate requires
  explicit legacy mode and uses the same renewal operation as the manual
  gateway-authenticated route. It now returns 502 on partial failure.
  Confirm alerting and the [gateway policy](https://supabase.com/docs/guides/functions/auth-headers)
  before deployment. Never change the manual route's gateway to accommodate cron.
- Initial or disconnected mailbox: initialise with the watch result.
  Reauthorising an active mailbox: preserve its existing cursor, including
  any concurrent progress. Guard credential replacement and renewal results
  against a changed connection. Missing history requires reconciliation.
- Push is a [notification](https://developers.google.com/workspace/gmail/api/guides/push),
  not proof of processing. Read all [history pages](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list)
  from the original checkpoint. Require a complete terminal page covering
  the notification. Only commit that returned position after processing,
  matching active connection timestamp and old cursor. A 404 requires
  independent reconciliation, never silent reset or automatic full import.
- Remaining: validate the real sandbox contract, interrupted delivery and
  replay, mailbox ownership/aliases, and legitimate legacy records with no
  connection timestamp. Guarding the cursor does not make separate lead and
  communication writes atomic. The missing production reply/deal path,
  scheduled initial mail and sender drift are unresolved. Do not enable
  them in workspace mode or infer consent from a reply.

Reproduction: `deno test --cached-only --frozen supabase/functions/_shared/integration-gates.test.ts`
booted nine handlers in workspace mode. `node --test supabase-config.test.js supabase/functions/_shared/legacy-boundary.test.js supabase/functions/_shared/gmail-reliability.test.js`
passed 17 checks. In Deno 2.8.1 with in-memory fetch and local dummy
credentials, start at 80, notify 99, return two pages ending at 100 with
one repeated message. One message read and one checkpoint update to 100.
Empty and replayed notifications passed. Behind, missing, cyclic, partial,
changed connection, expired, wrong message, regressing and notification
101 against 100 committed no checkpoint. New and inactive callbacks set
123; active reconnect omitted the field. Missing history and lost update
made no connection change. Both renewal routes handled success, provider
error and absent history without writing the cursor. The scheduled route
denied absent or wrong secrets and a request carrying workspace selection.

### Mailbox binding · 13 December 01:35 UTC · local only

The legacy sender, notification reader and watch renewal now share a
[refresh helper](../supabase/functions/_shared/legacy-gmail-identity.ts).
After refresh, require the [authenticated Gmail profile](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile)
to match the exact lowercased stored address. No alias expansion. Require
the same active connection timestamp after that lookup, after claiming a
send and before recording matched messages. New connections require the
[verified Google address](https://www.googleapis.com/discovery/v1/apis/oauth2/v2/rest)
and Gmail profile to agree before starting a watch. This change adds a
profile read to each flow, no additional requested scope.

Offline reproduction: run the Deno boundary test above, then intercept
Deno.serve, environment reads and fetch with no network permissions. Use
two dummy legacy addresses independently, AES-GCM fixture refresh credentials,
an approved initial lead and a due follow-up. For each address:

- Matching profile: setup, renewal, one simulated submission per scenario
  and a matched inbound receipt with history 80 → 99. Unverified Google
  email stopped new setup.
- Swapped profile, 401, failed refresh, missing timestamp or lost active
  binding: no submission, renewed watch, inbound write or checkpoint.
- Remove the binding on the second confirmation: claimed send held for
  reconciliation; matched message not logged and cursor unchanged.

These were simulated legacy handlers, **not** two provider accounts or
proof of tenant isolation. A matching address does not prove stable Google
subject, operator rights or inbound author identity. Disconnect is not
atomic with provider operations. Existing production functions unchanged.

### Forwarded threads · 13 December 01:39 UTC · local only

The legacy reader no longer treats a matching thread as a buyer identity.
One clear From address must match the original recipient. No alias guessing.
Skip [sent and draft messages](https://developers.google.com/workspace/gmail/api/guides/labels).
Use the [message timestamp](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages)
instead of processing time. Unmatched messages and possible delivery reports
hold the checkpoint. Eligible leads go to **Needs review → Check sender**,
with follow-ups off. Preserve previous suppression and unresolved sends.
Do not replay held history unattended or manually advance the cursor.

Reproduce with the intercepted legacy handler above. Use one sent lead per
fictional mailbox with the same buyer and thread. Return a message added
after the initial send. In both cases:

- Direct reply and opt-out replay: match the prior receipt and confirm
  opt-out suppression; no second lead update. Older reply kept newer date.
- Different author, two addresses, duplicate From, alias, self without
  SENT label and delivery-failure subject: no buyer reply or suppression.
  Follow-up paused, cursor unchanged. A subsequent opt-out from the exact
  buyer still blocked the address without clearing the hold.
- SENT and DRAFT ignored. Conflicting receipt, existing reconciliation
  or no row updated: no cursor advance. Build, 13 existing Node cases and
  the workspace denial test passed.

Still a release hold. Conservative header parsing is not author verification.
Snippet matching can miss or misinterpret intent. A held thread can delay the
whole mailbox. Need authenticated ingress, durable per-message resolution,
atomic recording and provider sandbox proof. No automatic deal creation.

## Manual first contact · 13 December 01:25 UTC · local candidate only

**Do not deploy over v17.** #11 at f257417c matches the historical
scheduled initial route except outer whitespace. It stamps a fixed sender,
can change queued leads to approved, applies fixed regional and historical
rules and counts a day using a fixed summer offset. Do not import that route
or recreate its cron. The old caller would now fail at the sender **after**
it may have updated leads. Verify the scheduler is suspended and reconcile
pending approvals before any authorised cutover. Current scheduler state
is not proved by source comparison.

The local candidate changes the legacy browser, approved-lead Attio handoff,
sender and follow-up processor together. Do not mix versions. Keep
`SITEFINDER_LEGACY_DELIVERY` and `SITEFINDER_LEGACY_LEAD_SYNC` unset.
The three handlers default off even in legacy mode. These switches do not
disable other handlers or the existing production deployment.

- No sender fallback. Follow-ups are opt-in on approval, not inherited from
  a queued row's database default. Editing a draft clears its approval.
- A confirmed user must match the recorded approver, reviewed fields and
  current revision. The SHA-256 comparison detects draft changes across
  the CRM round trip; it is not signed approval. The returned CRM revision
  is required by the sender. Re-check suppression after claiming.
- Cron can only request a due follow-up on an existing thread at the exact
  step and revision. No implicit initial mode. A failed item stops the batch.
  Distinguish unconfirmed delivery from confirmed mail with missing history.
  Neither is an invitation to retry.

Reproduction: `npm run build`, `deno test --cached-only --frozen supabase/functions/_shared/integration-gates.test.ts`
and `node --test src/outreachState.test.js src/registerSafety.test.js supabase/functions/_shared/gmail-reliability.test.js supabase/functions/_shared/outreach-send-safety.test.js`.
Build passed, nine legacy entries refused workspace requests, 25 Node cases passed.
Additional in-memory walkthrough: intercept Deno.serve, Deno.env.get and fetch
before importing the three handlers. With no network permissions and fake
credentials, invoke deliverApprovedDraft on an approved site42 with the
same timestamp in Z and +00:00 formats. One simulated send. Change body or
recipient after CRM, duplicate domain match, close project, block recipient,
change revision during CRM, alter recipient at claim or suppress after claim:
zero mail submissions in each case. Mock a send timeout vs successful Gmail
receipt then rejected communication insert: both required reconciliation,
only the latter reported sent. A due follow-up advanced once, replay failed;
the next item was deferred after a failed first item in a two-row batch.

Remaining release risks: legacy browser writes are not independently
attested approvals, earlier follow-up flags have no reliable opt-in provenance,
and the CRM write, claim, suppression lookup and mail receipt are not one
transaction. Require active operator and provider identity checks, verified
opt-ins, quota and copy review, and independent provider rehearsals before
enabling delivery. These are not hosted tests or workspace sending features.

## Production comparison · 12 December 2026, 22:47 UTC

Review plan only. Not a release, approval,
credential inventory, restorable backup or authorisation to repair anything.
Production remains single-company. Do not merge #11 over #24 or deploy either
function directory as a whole.

## What is actually deployed

Read-only Supabase function listings and file responses for Site Finder,
compared in memory with Git at 76bad50 and [#11](https://github.com/gregclarkgsd/sitefinder/pull/11)
at f257417c. The Edge tree at 76bad50 is identical to [#24](https://github.com/gregclarkgsd/sitefinder/pull/24)
at 03f0057. All ten returned ACTIVE. The gateway JWT flag agrees with
supabase/config.toml on the eight common names. It is not proof that
the calling user belongs to a workspace. ACTIVE does not mean scheduled.

| Function | Live version | Gateway JWT | vs #24 entry | vs #11 entry |
| --- | ---: | --- | --- | --- |
| sync-ccs-projects | 10 | off | different | exact |
| sync-ccs-projects-to-attio | 24 | off | different | exact |
| sync-approved-leads-to-attio | 5 | on | different | exact |
| gmail-mailboxes | 4 | off | different | exact |
| connect-gmail-watch | 4 | on | different | exact |
| gmail-outreach-webhook | 5 | off | different | exact |
| process-outreach-followups | 3 | off | different | exact |
| renew-gmail-watches | 1 | off | absent | exact |
| process-scheduled-initial-outreach | 2 | off | absent | outer whitespace only |
| send-approved-outreach | 17 | on | different | different |

For reproduction, compare each returned index.ts to the same slug; check
each returned shared file against its _shared path separately. Exact means
equal returned source text, not a reproducible bundle. Recheck version and
gateway settings before and after any future comparison. Do not log source,
request bodies, environment values or tokens. No handler invoked.

- Sender v17: both index.ts and outreach-send-safety.js differ from both
  revisions. The hosted outreach-copy.js is absent from both; no matching
  path found in local Git history. Preserve the deployed behaviour for
  review, including opt-outs, suppression, claim/retry, copy and send limits.
  Neither branch alone is an approved rollback.
- The webhook's reply-outcome.js is absent from #24. The project sync's
  attio.ts differs. Both match #11. The other shared files returned for
  non-sender functions matched #11. Do not discard newer access or approval
  checks when reconciling. Neither hosted-only entry has passed the
  workspace isolation suite.
- Migration metadata: names and versions fit the [before state](SUPABASE-MIGRATION-REPAIR.md):
  20 old timestamps, nine same-version pairs, one missing schedule entry.
  Both the importer prerequisite and tenant migration remain unpaired.
  Local hashes protect 30 files, not production schema or stored statements.
  The two schedule placeholders intentionally cannot reproduce live jobs.

## Release order and stop conditions

1. **Operations:** scheduled import, feed errors, cache and signed-in
   list checked above. Repeat on any release. Do not invoke a
   sync manually. If stale, isolate importer, schedule and cache failures
   before any rollout; preserve the last good data.
2. **Database owner:** confirm historical ownership and permitted data scope,
   quarantine unknowns, approve a masked restore outside synthetic staging,
   rehearse reconciliation and rollback. Require fresh backup and separate
   authorisation for any ledger work. Use the frozen guard for all three
   stages; no bulk database push, replay or automatic job recreation.
3. **Release owner:** securely preserve the exact deployed bundles, runtime
   settings, credential references and prior versions for recovery. Review
   the ten source diffs and caller dependencies. Reconcile by function and
   test in isolation. Keep the legacy Render and Edge settings separate:
   the nine local handlers require explicit legacy mode even for cron.
   Do not enable legacy mode for workspace traffic. Missing configuration
   must stop processing, not fall back to a shared credential.
4. **Integration owners:** separate importer, worker, CRM, watch and mail
   identities. Confirm account IDs, scopes, rotation and revocation per
   contractor. Keep auto-sync, watches, callback registration, queues and
   delivery off during rehearsal. Use simulations in Phase 0. Follow the
   [real sandbox plan](PHASE-0-SANDBOX.md) in Phase 1 only on separately
   approved accounts. Test wrong account, stale callback,
   duplicate claim, revoked access, suppression and uncertain delivery.
5. **Engineering:** hosted read-only acceptance above passed. Combined
   isolation and cleanup passed on 13 Dec at 12:18 UTC (scope above).
   Repeat the signed-in Render walkthrough on the candidate revision.
   Require green CI at the exact proposed
   head and separate approval for production. Start with reads, then the
   importer, with provider work gated independently. No outreach approval
   is implied by access to the app.
6. **Stop on mismatch:** keep writes and provider jobs closed. Reconcile
   pending deliveries before retry. With incident approval restore only
   verified prior artifacts and settings, recheck isolation and compare
   counts. Never reopen broad grants, replay cron SQL, or use a full restore
   to correct a history label. Record reviewer, source versions, evidence
   and explicit go/no-go before proceeding.
