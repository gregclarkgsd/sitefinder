# Phase 0 release decision — HOLD

## 13 December 2026, 00:35 UTC · build handover

**Production stays on hold.** Keep the release tracks separate:

| Track | Evidence | Next action |
| --- | --- | --- |
| Security [#24](https://github.com/gregclarkgsd/sitefinder/pull/24) | Open draft at f6a7a25, all four checks green. Earlier [hosted exercise](PHASE-0-SECURITY.md#approved-rerun--2301-utc) covered two synthetic contractors. | Keep the production reconciliation and scheduled import gates below. These checks do not cover the later app. |
| Workspace register | Local codex/project-register, not on origin. [Offline demo](../mini-crm/README.md) opened without network: both admins opened the correct project and trade draft, both viewers saw their own notes without edit controls. | Publish only after approval, review against #24 and run CI at that head. The extra workflow on codex/workspace-build-ci is separate. Never publish the paid template or generated bundle. |
| Hosted staging | [Dedicated web entry](../deploy/README.md) prepared, not deployed. Its read-only configuration intentionally omits history and private files. | Separate approval for the Render service. For the [operator exercise](../scripts/security/hosted/README.md), get approval for fixture sign-ins and password rotation, and separately for the history extension before using --history. Verify clean shutdown. |
| CRM and mail | [Sandbox mocks](PHASE-0-SANDBOX.md), not provider proof. | Only independently approved empty accounts. No sends, watches, CRM writes or customer onboarding. |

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

1. **Operations:** verify the first overnight import after the permissions
   change, feed errors, cache timestamp and signed-in reads. Do not invoke a
   sync manually. If stale, isolate importer, schedule and cache failures
   before any rollout; preserve the last good data.
2. **Database owner:** confirm source rights and historical ownership,
   quarantine unknowns, approve a masked restore outside synthetic staging,
   rehearse reconciliation and rollback. Require fresh backup and separate
   authorisation for any ledger work. Use the frozen guard for all three
   stages; no bulk database push, replay or automatic job recreation.
3. **Release owner:** securely preserve the exact deployed bundles, runtime
   settings, credential references and prior versions for recovery. Review
   the ten source diffs and caller dependencies. Reconcile by function and
   test in isolation. Keep the legacy Render and Edge settings separate:
   the eight guarded handlers require explicit legacy mode even for cron.
   Do not enable legacy mode for workspace traffic. Missing configuration
   must stop processing, not fall back to a shared credential.
4. **Integration owners:** separate importer, worker, CRM, watch and mail
   identities. Confirm account IDs, scopes, rotation and revocation per
   contractor. Keep auto-sync, watches, callback registration, queues and
   delivery off during rehearsal. Follow the [sandbox plan](PHASE-0-SANDBOX.md)
   only on separately approved accounts. Test wrong account, stale callback,
   duplicate claim, revoked access, suppression and uncertain delivery.
5. **Engineering:** run the hosted staging expiry and isolation repeat,
   full tenant-aware web path, private files and outage recovery for both
   contractors. Verify idle cleanup. Require green CI at the exact proposed
   head and separate approval for production. Start with reads, then the
   importer, with provider work gated independently. No outreach approval
   is implied by access to the app.
6. **Stop on mismatch:** keep writes and provider jobs closed. Reconcile
   pending deliveries before retry. With incident approval restore only
   verified prior artifacts and settings, recheck isolation and compare
   counts. Never reopen broad grants, replay cron SQL, or use a full restore
   to correct a history label. Record reviewer, source versions, evidence
   and explicit go/no-go before proceeding.
