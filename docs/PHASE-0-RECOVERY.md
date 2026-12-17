# Phase 0 recovery boundary · 13 December 2026

**Decision: synthetic staging only.** No live transfer or release. Greg reports
GSD was the sole historical operator and has written permission covering other
contractors. Agreement review is on the [commercial launch checklist](COMMERCIAL-LAUNCH.md),
not a development gate. Historical record attribution remains unverified. This
does not make existing GSD data available to new subscribers. A future
contractor starts empty and needs its own confirmed source entitlement.
The [combined offline rehearsal](#recovery-into-discovery--13-december)
links the recovery snapshot to a fictional repeat feed and the register.
It does not provision a real exclusion list.

### Check who can read the recovery files · 15 December 2026

In the offline exercise, the original reader returned all 11,184 fictional
rows and the receipt after an unreviewed role membership was added. It
also did so with an additional column grant on the export view. The
empty target passed audit with extra schema and table grants. These
examples demonstrate missed permission changes. They do not establish
that another user retrieved data.

The [access check](../scripts/security/staging/history-access.sql) now
checks membership in either direction for the four dedicated roles.
It compares grants on the private schema, relations and functions with
the permissions required at that step, including delegation rights.
Column grants are forbidden in the two private schemas. The separate
source column permissions remain necessary for the masking role.

Run `bash scripts/security/hosted/offline.sh` on the isolated PostgreSQL
17 fixture. Expect rejection before export, intake and audit on permission
changes. Check again while sealing, after disabling the reader, and on
the separately restored copy. An extra column grant on that copy must
stop the audit even with the previous receipt intact.

These are point-in-time checks by the controlled client. They assume
the trusted fixture administrator, no concurrent grant changes and the
disposable cluster's role inventory. They do not cover production
permissions, replace account review or authorise a live transfer.

### Bounced email in the private archive · 15 December 2026

An earlier send receipt can coexist with a later delivery problem.
The previous offline projection produced identical counts of lead flags
after four fictional leads gained bounce evidence. The read-only history
exercise now keeps a separate boolean on each lead and communication.
It preserves earlier receipts, reply checks, opt-outs and dispatch
reviews independently. All records remain held for review.

The non-login masking role can check the presence of a bounce timestamp
in this disposable fixture. The export login cannot read the timestamp.
A bounced status, a populated timestamp (even one that needs checking)
or a bounced communication on the exact project and lead requires
review. An unlinked message keeps its own warning. A matching project
or address cannot assign it to a lead. Only the flag and existing opaque
links enter the private archive. A flag alone proves neither a confirmed
delivery failure nor an opt-out. Never use it to retry contact.

Run `bash scripts/security/hosted/offline.sh` on the isolated fixture.
The two extra message cases bring the rehearsal to 312 communications
and 11,184 held rows. Expect five affected leads, four with earlier send
evidence and one with incomplete evidence. One has an independent
recipient hold. Two communications need review, one linked to a lead.
Do not add these counts to estimate unique buyers. Removing the required
column privilege must stop the projection. Swapping either pair of
warnings must fail the digest check before intake. Check the private
backup in a separate database. No hosted grants or schema changes follow.

### Check the source structure before masking · 15 December 2026

The isolated PostgreSQL 17 rehearsals share a [schema check](../scripts/security/staging/recovery-schema.sql).
The original history reader accepted 11,182 records plus the digest after
the fixture owner added an unreadable stop flag. Counts and permissions
had not changed. The private view now returns one error and no records
when the source structure differs. The separate transfer stops before
masking or setting up either workspace.

The fixture pins 24 relations in the restored public and Auth schemas,
plus two review tables in the history exercise. Compare the relation set,
column names, types, nullability, identity and generation flags, dimensions,
collations, constraint definitions and validation state, index definitions
and readiness. Per-relation SHA-256 values use ordered catalog metadata.
No application rows or source identifiers enter the comparison.
An unreviewed table, a changed masked field type, a removed direction
constraint or a changed project lookup index must stop the exercise.

Run `bash scripts/security/hosted/offline.sh` in the local checkout. On
a mismatch, inspect the migration replay and proposed masking rules
independently before changing any expected fingerprint. Never learn a
new baseline from an attempted recovery. This check does not cover
defaults, trigger behaviour, policies, runtime permissions or ownership.
It applies only to the disposable fixture. A production source needs
its own independently reviewed inventory and read-only projection.

### Unresolved replies · 15 December 2026

Run `bash scripts/security/hosted/offline.sh` against the disposable
synthetic fixture. Expect 81 lead-level reply review flags, 80 with
earlier confirmed sends. The transfer carries a boolean, not an email
body, provider reference or classification. Swapping two flags must fail
even when totals match. Neither an old receipt nor a review flag grants
permission to contact. A separate approval is required before testing
any real historical data.

### Check the masked input before assigning access · 14 December 2026 23:17 UTC

The disposable transfer now hashes the complete ordered JSONB shipment
before rolling back the fictional source: masked rows with their hold
signals, per-kind counts, staff roles, project decisions and independent
suppression decisions. Compare again before installing the target workspace
or creating any memberships. This complements the post-transfer receipt
check. It does not authenticate the source or confirm the decisions.
Both checks use the same PostgreSQL version and operator session. Never
accept the checksum from an untrusted transport as proof of ownership.

Reproduce with Node 22 and PostgreSQL 17: `bash scripts/security/hosted/offline.sh`.
Swapping two roles, swapping project owners, changing an opt-out decision
or changing a buyer-history flag each stopped the batch before setup with
no residual records in a new connection. The unchanged fixture passed
both contractor views; all 2,027 raw projects in the volume case remained
withheld. This is not approval to extract records or perform a live restore.

### Related record dates before masking · 15 December 2026

The fictional transfer checks the original times before the common
date shift. A future task completion, edit, call creation, note update,
save or tracking update can otherwise appear to have happened years ago.
Check the last site visit against the fixture's UTC date and any outreach
closure against the transaction time. Treat a task with a missing or
contradictory completion record, reversed edit order or out-of-range
completion as unresolved. Preserve finite future construction plans,
task deadlines and callbacks. Never turn infinity into a missing plan.

A disputed dependent record withholds its project and siblings. A
disputed suppression stays under private review and withholds the
matching project. The independent workspace's valid suppression remains
intact. The source marks each applicable row before replacing identifiers.
Losing a required date verdict stops the batch. No original timestamp is
added to the transfer for this check.

Run `bash scripts/security/hosted/offline.sh` on the isolated fixture.
Review the related history cases, matching suppression, both tenant
views, preserved task and callback interval and independent rollback.
The separate read-only history rehearsal continues to hold every row.

### Validate original observation dates · 14 December 2026 21:43 UTC

Disposable recovery only. Before masking, require finite first-seen,
last-change and last-seen timestamps in that order, no later than the
transaction snapshot. An optional detail check must also be finite and not
in the future. This does not restrict planned construction or callback dates.
Carry the verdict, not the original timestamps. A missing verdict aborts
the batch. A failed check withholds the project and its dependent rows.

Reproduce with `bash scripts/security/hosted/offline.sh` on PostgreSQL 17.
Before the fix, shifting tomorrow's observations back restored both
projects (56 of 70 records held). Afterward each of four cases (future,
reversed, infinite last seen, future detail check) held 62 of 70 records,
including the affected project and its five dependants. Both authenticated
views, independent opt-outs and rollback checked after each. A missing
verdict stopped the restore. No production extraction or hosted change.

### Distinguish missing evidence from empty details · 14 December 2026 22:00 UTC

The synthetic reader treated a supplied JSON null as detail data, but
serialising the source row for transfer made it look like SQL NULL.
Preserve a hold marker before discarding source keys. The receiving side
also withholds a project if any of source_data, detail_data or detail_error
is absent from its masked record. An explicitly empty source object and
genuinely absent details/errors still pass this check, not the other gates.

Node 22, PostgreSQL 17.10: `bash scripts/security/hosted/offline.sh`.
Before: both projects restored, 56 of 70 rows held. After: each of four
cases held 62 including the affected site and all five dependants. The
other site and both independent opt-outs survived. Both authenticated
views and a new connection after rollback were checked. The separate
all-raw run restored no projects. No historical source accessed.

### Incomplete history and conflicting details · 14 December 2026 21:01 UTC

Local synthetic candidate 8ec244e, not an applied migration. Before the
fix, a note without a parent project let the legacy catalogue publish
the site as new. Both import paths also accepted a detail belonging
to another site. Reproduce with Node 22 and PostgreSQL 17:

- `node scripts/security/rehearse-ledger.mjs`: empty-parent note under
  site44, 44 or a padded mixed-case spelling vetoes the batch. Check prior
  keys across schedule, catalogue and nine dependent tables; never attach
  history by alias. Reject 65 digits, missing or conflicting detail IDs
  and error envelopes. The valid 1,445-site batch and its replay pass;
  a schedule failure leaves no partial queue entry. Ledger restore and
  concurrent synthetic mailbox reservations pass.
- `bash scripts/security/hosted/offline.sh`: both importer logins refuse
  wrong, null or array-valued secondary IDs and explicit errors before
  accepting matching numeric and string aliases. Four receipts total
  across both baselines and deltas; no outreach or CRM handoff.
  All 11,182 historical rows held, independent restore matched, register,
  worker checks and disposal passed. A 65-digit key is now disputed
  instead of unreviewed. Raw workspace markers still cap IDs at 24 digits;
  the register and legacy limit of 64 is not a new source entitlement.

No production ownership or real source eligibility is established here.

### Repeat-discovery guard · 14 December 2026 19:46 UTC

Synthetic only. A leading zero let an old site appear new. The history
report missed the dispute, the transfer failed scope reconciliation, and
the legacy candidate accepted a batch with an existing padded alias.
Now compare numeric spellings across projects, dependants and reviews
for **holds only**. Never join ownership, calls or quotes by this key.
Even a lone noncanonical numeric ID goes to review.

- Run `bash scripts/security/hosted/offline.sh` with Node 22 and PostgreSQL 17.
  All 11,182 history rows held; independent restore matched. Notes and
  decisions using padded numbers kept the affected sites out of discovery.
  Both logins retained their prior calls and saw one genuinely new site
  each. The empty workspace overlay rejected alternate and invalid keys
  on both teams; four project rows and six import receipts remained.
- Run `node scripts/security/rehearse-ledger.mjs` with the pinned CLI.
  Existing and incoming aliases stopped before publication. A valid
  1,445-site batch and its repeat retained discovery history and one queue
  entry for the test site. Both commands exited 0. No provider was called.

These are offline candidates, not production migrations or live feed tests.

**Proposed counts-only read, not authorised on production:** the
[reference query](../scripts/security/ccs-reference-counts.sql) needs only
project IDs from ten public tables. It returns six aggregate counts and
no identifiers or staff data. Categories overlap; use the final distinct
project count, not their sum. Unlinked keys are counted separately. Zero
ambiguities does not prove ownership. No external review lists are read.
On the disposable history fixture, two projects had competing spellings;
when a note alone introduced an alias on a third, three were flagged and
one distinct unlinked key was counted. No raw records were exported.

### Project aliases · 14 December 2026 18:32 UTC

Offline only: `bash scripts/security/hosted/offline.sh` (Node 22.23.2,
PostgreSQL 17.10, C locale). A mixed-case site prefix padded with a
non-breaking space and tab escaped the disputed pair in the read-only
history fixture. A padded child key and review then failed feed scope
reconciliation. Use the register's boundary whitespace for collision
checks and feed exclusions, never to join or assign a record.

Full rerun exited 0. 11,182 fictional history rows held; independent
restore matched. In the separate replay, four disputed project keys held,
previous calls retained, exactly one fresh job per contractor through
the register and MCP. All five replay fault cases stopped and rolled back;
worker claim cases passed. Disposable cluster, archive and logs removed.
No live ownership inference or transfer authorisation.

### Post-submission recovery · 13 December 23:30 UTC

Run `node scripts/security/rehearse-handlers.mjs` with the dependencies in
the [release record](PHASE-0-RELEASE.md). This single-company fixture has
no network, provider, cron or external clients. Do not run the SQL files
on their own or use them as operational scripts.

1. The sender records one simulated delivery and receives no answer for
   its follow-up. A pre-upgrade archive alone would lose both outcomes.
   Keep the later state. The lead needs reconciliation, not another attempt.
   With outbound disabled, the watch expired and the operator delivery
   grant absent, simulate an exact buyer opt-out via the incoming handler
   twice. Both pushes report the held thread (409); the second database
   insert deliberately encounters 23505 and the handler confirms the
   existing address. Expect one suppression, no new delivery evidence,
   no checkpoint advance and no automatic disposition of that thread.
2. A second database session holds an import open. The
   [stop](../scripts/security/staging/legacy-contain.sql) refuses the lock
   immediately, retaining the import and queue grants and unresolved ticket.
   This is **not** a successful stop. After the fixture writer rolls back,
   retry in a new transaction. The running REST server returns 200 for
   public schedule reads and 403 for the queue, import and mailbox probes.
3. Make a fresh custom archive in temporary memory and restore into an
   empty database on the same cluster. Recheck the pre-stop data-only
   dump hash, [access and receipt chain](../scripts/security/staging/legacy-contained.sql)
   on both. 1,446 active dates; one confirmed communication, one private
   receipt, one pending ticket for the same lead and actor. Changing its
   prior message, switching the suppressed address, advancing the held
   cursor or granting status-column update on the import table fails
   acceptance independently. Each change rolls back before recheck.
   This proves preservation of the suppression, not retention of the
   inbound message itself. Review held messages separately.

**Operational limits:** this stops the simulated app roles, including
inbound writes. It cannot stop already issued provider calls, revoke tokens,
control other schedulers, rebuild Edge settings or recover later inbound
events. An incident owner would need to isolate all callers, preserve
inbound events and the last verified mailbox checkpoint separately, and
reconcile every pending submission and opt-out before any restart.
Do not copy this blanket permission change to a hosted database. Never
roll back delivery evidence to restore service. Keep the prior writer
disabled; recovery of safe reads does not establish a safe write path.

## Inventory and disposition

Read-only public catalogue, 37 production tables. This is a table-level plan,
not a claim that every row is safe. No auth export, credentials, linked files,
publications, cron or provider settings travel with these records.

| Tables | Disposition for an authorised rehearsal |
| --- | --- |
| ccs_projects | Exact reviewed owner + permitted source. Hold ambiguous numeric aliases, raw JSON, detail errors and unresolved children. Mask personal fields before any copy. |
| project_notes, saved_projects, project_tasks, lead_tracking | Exact project and verified author/assignee. Mask all text and identities while preserving relationships. No default user. |
| outreach_communications | Only confirmed project-local manual phone history with verified author and no provider or lead references. Other history holds the project. |
| outreach_suppressions | Review independently of project ownership. Preserve opt-outs including departed creators. No outreach while scope or address matching remains unresolved. |
| outreach_leads, outreach_reply_outcomes, attio_sync_links, ccs_project_enrichment | Hold affected projects. Track opaque IDs only. No CRM links, enrichment evidence, queue, replies or delivery state restored to a workspace. |
| ccs_sync_runs, ccs_project_schedule | Keep restricted; derive new receipts and dates from separately permitted imports. Never treat a re-import as first contact. |
| research_runs, research_tasks, research_candidates, research_events | Hold privately pending source rights, attribution and actor review. Do not restart jobs. |
| outreach_programme_snapshot, phase3_presend_checks | Historical controls and audit only; do not reinstate policy or approval from them. |
| outreach_mailbox_state, outreach_oauth_states | Exclude entirely. No secrets, watches, sessions, tokens or pending grants. Phase 1 integrations start disconnected. |
| agent_definitions, agent_tasks, applications, clients, communications, compliance, contacts, documents, invoices, projects, variations, workforce | Twelve unrelated legacy tables: exclude, preserve existing restrictions and refer retention to the owner. |
| _p3_batch_scratch, _p3_co7, _p3_hist_scratch, _p3_send_batch | Four scratch tables: exclude and preserve privately for authorised review. No replay. |

## Evidence and stop conditions

1. Compare the current public catalogue with this inventory. New tables,
   unrecognised fields, ambiguous IDs or unexplained counts stop a real transfer.
   A reviewed operator is not proof of record ownership. Confirm the scope
   of each authorised recovery operation; no transfer by default.
2. For any future real exercise, require a named backup owner, separate
   authorisation, approved isolated destination and a tested rollback.
   Never use hosted synthetic staging. Mask at source before extraction;
   preserve stable synthetic joins and opt-out equality, discard free text,
   contact details and raw blobs. Reject unmapped fields. Hold exceptions in
   an access-restricted review store, never in a customer schema or Git.
3. Reconcile inputs = accepted + held + excluded per table, ownership and
   relationships, with no duplicates or lost suppression history. A held
   communication must not turn a project into a new lead. Recheck both
   contractor views, revocation and rollback before even considering release.
4. The [offline exercise](../scripts/security/staging/transfer-test.sql)
   uses **fictional data only** in an empty isolated PostgreSQL 17 cluster.
   Run `bash scripts/security/hosted/offline.sh` with Node 22 and the PostgreSQL
   tools on PATH. Eleven input types: 70 synthetic rows, 14 accepted across
   seven tables, 56 held. Both authenticated users saw only their own seven
   rows. Two-way row comparison, zero activated leads/handoffs and rollback
   passed. This restore is separate from the synthetic private archive below.

### Recovery into discovery · 13 December

14 December follow-up: the offline register contract now opens the same
jobs via MCP `get_project` after search. The first replay showed “Check site
status” on the new job only in detail: the test transport omitted the
synthetic site's SiteClosed evidence. The two projections now include that
field without copying the full blob. The rerun preserved a dated call and
review hold on both historical sites, including “Do not contact” on one.
Only the unrelated fresh job in each delta had no logged contact and no
hold. Neither contractor could open the other's job. No real history read,
CRM restore or delivery. Reproduce with the offline command above.

Run `bash scripts/security/hosted/offline.sh` as above. In the 70-row
rehearsal the [source review](../scripts/security/staging/recovery-scope.sql)
covers every project reference in the masked snapshot and decisions, even
a note without a parent. The 30 references reduce to 27 fictional site
numbers after alias matching. Synthetic reviewers explicitly excluded
21 for Alder and 12 for Birch (six overlap). A hold is **not** an
ownership grant. Neither tenant gets another's contacts or opt-out list.
Every legacy site stays excluded for its reviewed scope, including the
two restored records pending territory and identity reconciliation.

14 December correction: validation previously skipped projects with
cleared ownership. The fictional wrong-task record named Alder in the
source review but had only a Birch exclusion. Keep that exclusion and
also cover Alder. Check the exclusions against each source decision
and destination, not the assignee. Where the source cannot be mapped,
require explicit exclusion from both fictional scopes. Never infer
access from an exclusion or automatically pool independent tenants.
Both a pre-seal swap of held projects and a narrowed unknown site
preserve the totals but must stop the handoff before import. The previous
check accepted the swap. Both now abort and roll back independently.

The [handoff](../scripts/security/staging/recovery-feed.sql) checks the
snapshot mapping and compares all references, then binds the independent
tenant digests to the [importer](../scripts/tenancy/import-ccs.sql). Remove
the orphan review, or swap two site numbers without changing either set:
each stops separately and a new connection checks rollback. A valid run
uses two dedicated simulated logins, one baseline and one later batch each.
Each contractor sees three rows: the restored call, the baseline site and
one fresh site. The register filter and in-memory MCP search both returned
only the fresh site as new with no contact logged. The other team's new
site was unavailable via detail lookup. Four receipts, no leads, CRM links
or handoffs. Transaction rolled back.

This uses actual SQL row policies but a simulated transport, not hosted
Auth, PostgREST, browser or production CCS. Fictional feed numbers are
random per attempt and not recoverable real IDs. Both batches use the
reviewed mapping; the check does not validate an external provider's IDs.
The separate cross-database read-only exercise below is not this handoff.
Do not enable live imports without a separately authorised, durable private
mapping, independent review of scope and a tested recovery/rollback plan.

### Read-only history rehearsal · 13 December

Run the same offline command above. This is a separate, all-held exercise
before the existing restore test. Neither script is a real-data importer.

**15 December · source completeness.** A restrictive policy hiding one
competing team decision left all 11,182 exported rows present. The column
check alone did not catch this. During fixture setup the owner now records
counts for all 11 source tables plus staff, decisions and synthetic
accounts before changing roles. The projection compares all 14 visible
counts within its read snapshot. One hidden decision, staff entry, account
or opt-out must each produce only `Incomplete history source`, with no
tokens or digest. The full offline run then restored the private archive
and verified both contractor views and rollback in the separate transfer.

These are counts in the definition of an **offline fixture** view. They
do not detect same-count replacements, prove ownership, or establish
completeness on a changing source. A real rehearsal requires independently
reviewed totals bound to the same consistent snapshot and verification of
the covered records. No live read or change to permissions is authorised.
Run the offline command separately: the four current GitHub checks do not
execute this rehearsal.

**14 December · unresolved dispatch.** An earlier send is not a receipt
for a later attempt. Carry a separate `dispatchReview` boolean for a claim,
failure, sending or reconciliation state. Never export error text or claim
times. The fictional masking owner alone can inspect these additional
columns. Five of 2,000 leads require this check, three with a paired send
and two without. Do not label these as opt-outs or authorise a retry.
Swapping two flags while preserving totals must fail the source digest.
The restored private archive must match it. This does not determine
delivery or review real provider receipts.

**14 December · source permissions and buyer review.** Run
`bash scripts/security/hosted/offline.sh` (PostgreSQL 17, Node 22).
Granting the fixture masking role access to reply excerpts previously
passed the four-column spot check. The reader now compares all effective
SELECT columns in the public, auth and history_input schemas with a separate
allowlist. An extra excerpt, a missing assignee or an entire users table
grant each stops the reader before the batch. This is a preflight for
the controlled client, not a replacement for reviewing source roles,
policies, the view definition, and the actual schema before any real use.

The single-operator projection checks the marker against lead recipients
and email or phone counterparties before removing addresses. Only a boolean
buyerHistory travels to the sealed review. Of 67 matching fictional markers, 62
also have opt-out evidence. One has its own send and four have no local
activity. The four match a prior send, queued lead, inbound email or inbound
phone record elsewhere. Do not mark them contacted or suppressed from that match.
Swapping two history flags fails the source digest despite equal totals.
No cross-contractor lookup or automated release is authorised.

1. [Fictional source](../scripts/security/staging/seed-history.sql): a separate
   database on a private socket. The fixture owner sets up 11 tables' test
   policies. A dedicated column-limited NOLOGIN role without RLS bypass
   reads the inputs for the [private projection](../scripts/security/staging/history-projection.sql).
   The owner-rights security-barrier view uses that role, not an administrator.
   Its private schema grants the export login USAGE, view SELECT and
   EXECUTE on one invoker-rights check returning a boolean. That check
   reads only the PostgreSQL catalog with a fixed search path. Close all
   three grants at the end. The login has no role membership, source
   table permissions or temporary tables.
   This fixture setup is **not** a production grant or a boundary against a
   malicious database operator.
2. [Read](../scripts/security/staging/read-history.sql): one repeatable-read,
   read-only snapshot. The reader installs nothing. Compare
   synthetic account status and staff decisions at source. Return fresh
   random tokens, relationships, flags, categories and a full evidence digest.
   No Auth row, email, team name or account ID crosses to the reviewer.
   Require finite nonfuture send time and nonblank Gmail ID on the same
   lead. This does not prove delivery, consent or ownership. A project
   without a pair is **not** classified as untouched.
3. [Validate](../scripts/security/staging/history-contract.js): reconcile 11,184
   synthetic rows, all held, with independent counts per kind. Reject a
   truncated batch, duplicate token, unexpected field or mismatched reply.
   Keep an unassigned call and company/person links unassigned. Reject
   any source reply that points to another project's lead before output.
4. [Receive](../scripts/security/staging/review-history.sql): typed temporary
   rows over stdin, separate login without access to the source database.
   Both a disconnect and a retry with new tokens and explicit rollback leave
   the archive empty. The valid batch has 2,000 raw projects, 1,403 with
   paired evidence (1,413 leads), 89 with contact holds and 82 with both.
   This includes explicit suppressions
   (including a separate site matching a suppressed lead without an
   unsubscribe timestamp) and message-only matches on the inbound sender or outbound recipient,
   never the receiving team mailbox. No workspace rows are written.
5. [Hold](../scripts/security/staging/history-hold.sql): commit one fictional
   batch under a private schema with RLS, no app access and a separate
   read-only audit account. A retry with the first snapshot's different
   IDs must stop at the single batch receipt and preserve the second snapshot.
   [Seal](../scripts/security/staging/seal-history.sql) under a short exclusive
   lock, revoke intake, disable its login and recompare the source digest.
6. [Read back](../scripts/security/staging/audit-history.sql) as the auditor.
   Dump only the sealed schema through memory into a new database and repeat
   the comparison against the original digest. Both copies must deny reads
   by anon, authenticated and service_role, with no publication membership.
   The session role and policy checks assume a trusted fixture owner. During
   intake only the controlled test client writes; no external logins.

14 December, 20:10 UTC: `bash scripts/security/hosted/offline.sh` exited 0.
The former reader could select raw payloads and account email directly.
After separation, PostgreSQL denied source column reads, role switching
and updates. The app roles (including service_role) could not read the
projection. A malformed suppression or contradictory reply returned only
one fixed error item and **no** records or digest. The client requires a
valid digest, not just SQL success. The separate aggregate preflight runs
under the fixture owner's explicit switch to the NOLOGIN role. The fixture
revoked source access, confirmed zero reader sessions and failed a fresh
login. Early failures rely on disposal of the entire cluster.

The view is installed during **fictional setup**, not by the read-only
export. Do not install it on a hosted source. If the approved source
cannot provide an independently reviewed projection without changing
production permissions, stop; never grant the export login raw access.

All three databases are **on the same disposable cluster**, not separate
hosts. This private hold survives disconnects within the rehearsal; it
is not a production quarantine, verified ownership, approved backup,
machine-crash test or proof of secure erasure. The offline runner now
stops PostgreSQL and removes only the private temporary directory it
created. Its cleanup checks the path, original device/inode, owner, mode,
PID file and socket markers. Older runs, uncatchable exits, a replaced
directory or uncertain shutdown can leave files behind. No scanning or
cleanup of previous runs. Use fictional records only. A real exercise
still requires independent review and explicit approval.

13 December: full offline rehearsal exited 0 including cleanup. Repeating
with `PGUSER=offline_no_such_fixture_role` failed the first database
connection, stopped the cluster, removed that run's files and returned
the original exit 2. This tests ordinary error handling, not media erasure.

### Expanded fictional cohort · 13 December 23:15 UTC

The 13 December run covered 2,000 leads, 310 communications, 82 opt-outs,
5,102 CRM links, 80 replies, 1,600 enrichments, five tracking rows and
one each of notes, saves and tasks alongside the projects. These are
deliberately invented counts, not a reconciliation of actual customer rows.
Of 80 secondary recipients on jobs with a different buyer's receipt, 20
opt-outs would be missed by looking only at the marker. A padded alias
stops the snapshot before any evidence leaves. This is a basic format
check, not email validation. Keep all 597 projects lacking paired
evidence out of any automatic classification as uncontacted.

Keep 1,751 company and 1,751 person links unassigned even when source keys
resemble project IDs. Retain a missing-creator flag on 1,978 leads, 81
communications and 82 opt-outs; this does not attribute those records.
On ten sites a known author on one sent lead must not fill in the other.
Exchanging two link categories or two author flags after masking failed
the digest check despite unchanged totals. The sealed restore matched.

### Ownership decisions · expanded 13 December 23:15 UTC

The read-only fixture has an independent project decision list and staff
roster. A match can corroborate a reviewed team but cannot appoint one.
For 2,000 fictional projects the receiving database found:

| Decision signal | Projects |
| --- | ---: |
| Missing or unreviewed decision | 1,892 |
| Disputed decision or ambiguous project ID | 5 |
| Source use not confirmed | 1 |
| Missing author | 92 |
| Inactive account | 1 |
| Conflicting evidence | 5 |
| Consistent with review | 4 |

Each project gets one category. Check creators, editors, approvers,
call authors, saves, notes, task and tracking assignments. Mismatched
ID/email, duplicate normalised email, competing staff decisions and
wrong-team activity must not corroborate a project. A missing author is
not assumed automated. All projects still have raw data and **none**
transfer. The categories cannot grant access, remove a contact hold or
establish historical staff membership. No actual staff roster was read.

The source emits SHA-256 over token-ordered JSONB records (same PostgreSQL
version, UTF-8 and newline separator). The destination reconstructs them
from typed columns. Swapped consistent/conflict decisions, a moved call
and swapped message holds each failed independently. This checks accidental
changes including child references, not origin authentication. The digest
and masked records are delivered by the same rehearsal process.

Separate 70-row restore regression: a second, unmapped team decision
previously disappeared in a join, leaving one apparent owner. Keep all
votes until counted. The disputed project, disputed opt-out, its matching
project and dependants stayed private. 69 held, only the other team's
independent opt-out restored, then rolled back. Reproduce both cases
with the offline command above.

### Buyer history on another project · 14 December

In the disposable single-operator rehearsal, an approved project could
survive removal of a queued lead for the same buyer on another job.
Before removing addresses, match the normalised marker to lead recipients,
outbound email recipients and inbound email senders. Carry a boolean only.
Direct opt-outs and same-job held history retain their prior reasons.
Other matches require private review even for older mail: this batch cannot
establish that delivery or a reply was resolved. This is not a contact
timestamp, a new suppression or a lookup across independent contractors.

Run `bash scripts/security/hosted/offline.sh` with Node 22 and PostgreSQL 17.
The queued case failed before the change. Queue, three-day draft, inbound
reply and unassigned draft now each hold 62/70 records, including the
project and five dependants. Both authenticated views, the unrelated
project, private opt-outs and rollback are checked. Omitting the flag
stops the batch. These synthetic results do not establish real ownership
or replace the separate hosted shared-buyer walkthrough.

### Internal email with an intended recipient · 14 December

The communications table also permits an internal email with a recipient
but no linked lead. The rehearsal restored both sites (56 holds), dropping
the only remaining evidence of that shared recipient. Include the recipient
in the same source-only comparison. With `shared_history=internal` the
offline rehearsal now withholds the site and its five children, 62 holds
in total. Both authenticated views and rollback passed. No hosted changes.

### Different project and opt-out owners · 13 December 20:58 UTC

The [split ownership case](../scripts/security/staging/transfer-held-project.sql)
failed before the fix. Two fictional legacy markers match one opt-out.
Even when the opt-out has a single reviewed owner, a project assigned to
the other team cannot take the address without the protection. The
rehearsal now withholds that project and its five dependent rows. Of 70
inputs, 62 were held and eight restored: one project and five children
for Alpha plus one independent opt-out in each workspace. Both authenticated
views and rollback passed. No leads, handoffs or cross-workspace list access.
This comparison is **only** for a single-operator historical source before
separation. Never pool independent contractors' lists in the running app.

### Staff access and opt-outs · 13 December 20:42 UTC

The offline exercise above now requires a separate, single reviewed
workspace and role per active synthetic account. Never infer access from
the end of an ID, historical authorship, or ownership of the business.
Mask identifiers and addresses before the target step. Duplicate normalised
addresses fail closed. This is a fixture, not a production Auth migration.

- Normal restore: Alpha admin and Beta member. The agent's quote review
  returns only Beta's held quote, with no suggested contact action.
  The [register check](../scripts/security/staging/register-contract.js)
  compares the masked assignment and earliest open task date across the
  project list, search, detail, task cards and briefing. An assignment with
  a mailbox still requires verification. A contact block takes priority.
  In a separate savepoint, ID-only assignments appear as mine to each
  assignee and as another account to a viewer in the same team. The
  [fixture](../scripts/security/staging/transfer-register.sql) removes the
  temporary memberships and restores the mailbox fields before the outer
  rollback. Only the offline reader sees the synthetic account identifiers.
  Tasks whose completion falls outside the creation-to-update interval
  require review. The workspace never treats them as proof that work is
  finished, even when the dates precede the current time.
- Separate former-staff scenario: of 13 synthetic identities, only the Beta
  member qualified. The banned Alpha author, deleted, anonymous, future or
  unconfirmed users, missing/rejected/conflicting decisions and both address
  aliases were excluded, as were an unbounded confirmation timestamp
  and an embedded non-ASCII space in an address. Invalid addresses must
  not turn into plausible email tokens during masking.
  Alpha's suppression stayed under review and its
  matching project stayed withheld. Beta saw exactly its seven rows; 63 of
  70 inputs were held. No leads or handoffs activated. Rollback rechecked.

### Recovery under load and lost confirmation · 13 December 19:55 UTC

Run `bash scripts/security/hosted/offline.sh` at the repository root on
Node 22 with local dependencies installed and PostgreSQL 17 tools on PATH.
Use a fresh private local socket and fictional data only. No hosted access.

- [Volume exercise](../scripts/security/staging/transfer-volume.sql):
  11,070 inputs. All 2,027 projects had raw payloads. Zero projects,
  children, leads or handoffs restored; 11,068 holds and two independently
  reviewed suppressions, one per contractor, before rollback. 44 lead
  opt-outs included 40 alternate recipients. The 3,502 unattached CRM
  links stayed private. **HOLD**, not a migration success. Rounded
  fictional volumes, not a copy or verification of production ownership.
- [Register contract](../scripts/security/staging/register-contract.js):
  the initial UUID project token failed the app's CCS validator. Project
  tokens now encode a fresh UUID as decimal text with collision checks.
  Never send these pseudonyms to CCS. Each SQL caller's visible rows
  feed workspace list/detail and history via simulated PostgREST transport
  and in-memory MCP search/get. The SQL caller's visible membership supplies
  the workspace ID, name and role for the SDK session. Repeated call cards
  retain order and holds. Foreign and missing references have no project
  details or mailbox hints. The split opt-out case also checks an empty
  register: one preserved block in Alpha, no visible job in Beta even
  when given the exact Alpha reference. Both normal calls survived; one Do not contact,
  one quote to review, neither a fresh prospect. These are not HTTP,
  hosted Auth, browser or real backup results.
- [Decision receipt](../scripts/security/staging/check-decisions.sql):
  the client keeps a SHA-256 commitment over ordered random receipt IDs,
  kinds and hold reasons before rollback. A swap between a held project
  and an accepted one failed even with identical totals. A second psql
  client was denied between rollback and audit commit. The original client
  deliberately failed **after** committing: a fresh read-only transaction
  rejected a prior attempt's digest and verified only the committed one.
  Duplicate restore was refused. All eleven source relations, users,
  memberships and workspaces were empty after rollback. App roles still
  have no receipt access. No real connection failure at COMMIT, signed
  audit, crash recovery or persistent rollback system is claimed.

If a confirmation is missing, check the original commitment from a
separate connection before considering a retry. A missing or mismatched
digest, other active recovery or existing receipt set means stop and
reconcile. Never infer success from record counts alone.

### Restored access and reconciliation · 13 December 18:37 UTC

Counts now come directly from the eleven fictional source relations and
are compared by kind with restored + held rows and again with receipts.
A CRM link relabelled as a lead preserved the grand total but failed the
receipt transaction. An independent connection found no partial result.
Both disconnects and the clean retry passed with 70 inputs. A company
and person link without a project stayed on hold even though their keys
resembled accepted projects. No lead, link or handoff was activated.

[Revocation](../scripts/security/staging/transfer-revocation.sql): the admin
of an empty control tenant received viewer access to both restored tenants.
Removing either membership, then the other, reduced visibility from two to
one to zero on each of the seven restored tables. The same simulated Auth
session could not edit either team's note. This tests database policies,
not a hosted browser or a production snapshot.

Before the fix, tab/newline and Unicode-padded opt-outs failed the masking
test. The projection now trims the same boundary characters as the register
before comparing addresses and creating private tokens. Four matched lead
holds and two unresolved marker holds survived. This does not establish
mailbox equivalence, Unicode case-folding parity or consent.

### Masking and rollback evidence · 13 December 18:06 UTC

The [source projection](../scripts/security/staging/mask-source.sql) checks
column names for all eleven relations before emitting a snapshot. An extra
note column stopped the projection check. Unreviewed text, coordinates,
raw blobs and provider values are discarded or replaced. Presence markers
still veto unsafe records. Synthetic canaries did not reach the snapshot.
Random, batch-local address tokens preserve case/space-normalised joins to
staff and opt-outs. One malformed and both duplicate opt-outs stayed held,
in addition to the four previously disputed entries.

After rolling back the workspace, a separate transaction records only
random receipt IDs, kind, hold reason and rollback time. A [new connection](../scripts/security/staging/check-receipts.sql)
verified 68 receipts including 54 holds, no publication or app-role access
and no restored contractors, users or projects. The original dataset,
address map and receipt-to-input mapping do not survive the exercise.
These receipts cannot locate real records or recover an interrupted run.

### Client disconnect and retry · 13 December 18:23 UTC

The same offline command now exits the PostgreSQL client with an open
transaction twice, on separate attempts: after both contractors saw their
seven records but before undo, and after inserting all 68 receipts but
before committing them. A [new connection](../scripts/security/staging/check-interruption.sql)
found no users, memberships, contractors, business rows, tenant column
on projects or review schema after either exit. A clean retry against that
same database restored 14, held 54, rolled back and recorded all 68
restricted receipts. This checks PostgreSQL transaction cleanup on client
disconnect, not a machine crash or an ambiguous commit. A failed attempt
has no durable receipt; do not assume it completed or resume mid-batch.

### Suppression and identifier handling

The source also checks each lead's recipient against the normalised
suppression list. The snapshot carries a required boolean on lead rows,
not a recipient, address token or matching suppression ID. Two lead-only
matches stayed flagged in the receipts, even with another recipient on
the project or a raw-data hold. A recorded unsubscribe without a suppression
entry also held its lead, a second lead and a marker-only project. The latter
uses a required boolean on project rows. Only the single-operator source
uses this pre-attribution check: hold for private review, never copy an opt-out
from one tenant to another. This is a hold signal, not a claim about
ownership, consent or outreach eligibility. All lead history remains private.

The [second source step](../scripts/security/staging/mask-identifiers.sql)
replaces project, actor and record keys with batch-specific random UUIDs.
It includes the review decisions in the same mapping. Original keys and
offset stay inside the source savepoint. A common backwards shift in UTC
preserves intervals. A changed date column type stops projection. Competing
project keys and future call times are checked before masking: four disputed
keys stayed private, and a future call and its project stayed held even
though the shifted call timestamp was in the past. Decision and account
fixtures are synthetic, not an identity-verification or entitlement system.

This is pseudonymisation, not anonymity. Relative timelines and relational
patterns can remain recognisable. A real exercise still needs a reviewed
source schema, permitted field and date policy, verified ownership, a
restricted review process, an authorised backup owner and destination.
Do not run these scripts on a real backup.

See [release order](PHASE-0-RELEASE.md#release-order-and-stop-conditions) for
the separately gated ledger, function, recovery and release decisions.

## Personal register views

Names, searches and company filters may contain private information.
Keep them outside the legacy masked feed, shared notes and agent output.
The [disconnected rehearsal](../scripts/security/hosted/README.md#personal-register-views--disposable-fixture-only)
tests recovery of one list or all three after simulated loss **in the
same isolated database**. It checks an intact copy against the last
known digest before simulating loss. The destination must still have
authoritative identities, role assignments, membership start times
and current account status. A rejoined user must start with new views.
A surviving empty list is a deliberate removal and takes precedence.

Saved date shortcuts carry a `rolling` period with both explicit dates
empty. Resolve these on the current UK register day. Older views with
actual dates retain those dates. Do not infer a shortcut from a date
pair. A receiver that predates this field rejects a list containing it.
Before restoring private views or rolling back to an older reader, verify
the destination accepts the complete list. Preserve any incompatible
copy for review without overwriting it or dropping its filters.

The [local fallback rehearsal](../scripts/security/hosted/README.md#reopen-personal-views-with-an-earlier-release)
checks a read-only option for the earlier reader. A fresh read resolves
the dates for that UK day. Verify the original list and revision after
switching back. The earlier screen cannot update a loaded range overnight.
Hosted fallback, changes to the database schema and edits to shared
records remain outside this exercise.

This exercise does not address loss of the membership table, a backup
from a second environment, or changes to preferences between the last
trusted digest and a real incident. Before a hosted rollout, establish
an independently protected latest revision and deletion history, verify
that membership generations survive recovery and agree who may recover
the private fields, where they can be stored and when they are erased.
Without that evidence leave private views unavailable during recovery.
Never reconstruct access from the saved filters.
