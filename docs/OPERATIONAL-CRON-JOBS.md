# Operational cron jobs (SiteFinder)

Cron jobs and their credentials are installed by hand on the production
project, never by a migration. A local or branch `supabase db reset` must not
schedule anything that calls production, sends email or writes to a CRM.

These dated observations cannot establish the current state.
**Live inspection and any change each require separate approval.**

## Historical production jobs (read 25 Oct 2026, `cron.job`)

| jobid | jobname | schedule (UTC) | active | calls | auth |
| --- | --- | --- | --- | --- | --- |
| 1 | `nightly-ccs-project-sync` | `0 2 * * *` | yes | `sync-ccs-projects` | Vault secret |
| 4 | `renew-gmail-watches-daily` | `15 3 * * *` | yes | `renew-gmail-watches` | Vault `outreach_cron_secret` |

## Jobs created by migrations that are no longer scheduled

Two production migrations scheduled jobs directly. In the repository those two
files are kept as no-ops (`select 1;`) so the migration ledgers line up:

| Migration | Jobs it scheduled | In `cron.job` today |
| --- | --- | --- |
| `20260816111759_schedule_outreach_watch_and_followups` | `renew-gmail-watches-daily` (`15 3 * * *`), `process-outreach-followups` (`*/15 * * * *`) | only `renew-gmail-watches-daily` |
| `20260816175256_schedule_initial_outreach` | `process-scheduled-initial-outreach` (`10 8-17 * * 1-5`), `process-outreach-followups-hourly` (`25 8-17 * * 1-5`) | neither |

The outreach jobs were unscheduled out of band after those migrations ran.

## Read-only operations review

The 13 December readback recorded the same two active daily jobs. The
[historical Edge inventory](PHASE-0-RELEASE.md#what-is-actually-deployed)
included ten functions. The candidate omits the scheduled initial sender
because its old approval path is unsafe for this cutover. Its omission
cannot disable an already deployed handler or an external scheduler.

1. Run `node --test supabase-config.test.js` locally. The check expects
   nine explicit routes, each with its own gateway flag and regular
   `index.ts`. Review any change to the supported TOML format, including
   alternate entry points, before accepting a new baseline.
2. Only with scoped live read approval, independently verify the target
   and capture complete function metadata before and after the inspection.
   Use [compareEdgeInventory](../scripts/security/edge-inventory.mjs)
   in memory with two arrays of records containing only `slug`, integer
   `version`, boolean `verify_jwt` and `status`. Compare against the
   ten historical entries, including the omitted route. Keep both sets of
   findings. Never pass source code, credentials or full service responses.
3. The [scheduler review](../scripts/security/job-status.sql) is one
   read-only statement for the approved target. It reads no commands,
   usernames or return messages. Stop if it errors, reports incomplete
   visibility, lacks confirmed UTC and launch settings, has a total other
   than two, counts an unexpected active job, or reports anything other
   than `scheduler_succeeded` for both slots. A slot is due at the start
   of its scheduled UTC minute. A delayed, unfinished, missing or repeated
   run requires review. Never trigger a job to clear a finding.
4. Even a match cannot establish current code, credential scopes,
   account ownership, scheduler targets, external schedulers or the result
   of a downstream request. Reconcile those separately. No operational
   result grants permission to deploy, modify jobs, rotate keys or send.

For a local check, `node scripts/security/rehearse-schedule.mjs` requires
PostgreSQL 17 tools. It uses temporary plain tables, a private socket and
a fictional reader with access only to the selected columns. Both the
job settings and run records are simulated. It installs no scheduler.

## Candidate only

The table above is historical, not instructions for configuring this branch.
The old shared `OUTREACH_CRON_SECRET` is not accepted by the candidate.
Do **not** apply these changes to the live schedules or to workspace staging.

In a single-company cutover rehearsal, leave these switches **unset**.
Each accepts only the literal `enabled`, in addition to normal authentication:

| Switch | Candidate operation |
| --- | --- |
| SITEFINDER_LEGACY_WATCH | Manual and scheduled watch renewal |
| SITEFINDER_LEGACY_MAILBOX_SETUP | Gmail begin and callback; also requires WATCH and a canonical HTTPS SITEFINDER_URL origin |
| SITEFINDER_LEGACY_PROJECT_SYNC | Manual Attio project operations, including inspection |
| SITEFINDER_LEGACY_LEAD_SYNC | Approved-lead handoff |
| SITEFINDER_LEGACY_DELIVERY | Approved initial send and prerequisite for follow-ups |
| SITEFINDER_LEGACY_FOLLOWUPS | Follow-up scheduler **and** dispatcher; also requires DELIVERY |

These controls do not pause inbound reply/opt-out handling, cancel an existing
Google watch or unschedule jobs. Keep the separate `CCS_ATTIO_AUTO_SYNC_ENABLED`
off and the importer unscheduled. Do not enable sends without working reply
tracking. Setup and manual watch/disconnect are owner-only; shared or
unattributed mailbox connections need separate review before cutover.

Outbound also requires a distinct webhook secret, an active error-free
connection, a positive text checkpoint and more than 30 seconds of watch
coverage. Check the subscription itself separately. A configured secret is
not proof of delivery. If the Gmail profile is ahead, the sender checks
the complete message additions without moving the checkpoint. Only a
bounded sent-only gap or no additions can pass. Leave other gaps for the
inbound processor; do not reset the checkpoint to unblock a send.
Both renewal endpoints verify the current grant and account before token
refresh and again before calling watch. Revoking the grant does not
disable inbound reply or opt-out processing.

### Legacy operator permissions (candidate only)

A confirmed, non-anonymous staff login is not a provider grant. In addition
to the switches above, the candidate checks separate **server-only** lists
of authorised Auth user IDs. Each list is comma-separated lowercase UUIDs
without spaces, duplicates or wildcards. Missing or invalid lists deny that
operation. Leave them unset during rehearsal. Do not populate from company
domain, metadata, job history or a default owner. Never commit real IDs.

| Setting | Permitted action |
| --- | --- |
| SITEFINDER_LEGACY_PROJECT_OPERATORS | Manual project inspection or sync, not automatic mirroring |
| SITEFINDER_LEGACY_LEAD_OPERATORS | Handoff of own approved lead with matching sender |
| SITEFINDER_LEGACY_MAILBOX_OPERATORS | Own mailbox list, setup, callback and manual or scheduled watch renewal |
| SITEFINDER_LEGACY_DELIVERY_OPERATORS | Own approved initial send or continuing approval for scheduled follow-ups |

A verified owner can still disconnect after grant removal. For outbound
mail, both the operator ID and email must match the current connection.
The scheduler must resolve the approver through Auth, not trust a stored
ID. Both paths recheck the account and connection after claiming. An
uncertain result at that point holds the claim for review. This is not a
transaction with the provider; do not rely on instantaneous revocation
across deployed instances. Removing a grant does not revoke OAuth tokens,
terminate active watches, restrict direct database access or change any
machine credential. Require explicit owner and scope review, approval and
a tested rotation/rollback plan before configuring these settings.

| Caller → recipient | Required separate server setting | Scope |
| --- | --- | --- |
| Nightly job → CCS importer | CCS_SYNC_TOKEN | POST, x-sync-token; never forwarded to the CRM |
| Importer → project mirror | CCS_ATTIO_MIRROR_TOKEN | x-sync-token; enabled at both ends; explicit batches of 1–10 IDs only |
| Watch job → renewal | GMAIL_WATCH_CRON_SECRET | Watch renewal only, including the legacy connect endpoint |
| Follow-up job → due queue | FOLLOWUP_CRON_SECRET | Scheduled check only; delivery flag also required |
| Due queue → sender | FOLLOWUP_DISPATCH_SECRET | Follow-up only; separate gateway JWT, no forwarded service role |
| Gmail push → webhook | GMAIL_WEBHOOK_SECRET | Incoming notifications only; preserve callback confidentiality |

Before replacing any pair, confirm its owner, inventory callers and pending
work, and preserve the previous code and settings privately for rollback.
Plan independent random values, rotation and revocation on both sides.
Confirm the legacy anon JWT is accepted by the gateway; if unavailable,
stop rather than substituting a service key or disabling verification.
Require an isolated rehearsal with real provider actions disabled. A missing
or duplicated job key blocks that job. Wrong machine headers are not retried
as signed-in users. This separates incoming requests, **not** the shared
legacy Edge environment or database privileges. Do not use this as a
multi-tenant worker or enable previously unscheduled jobs.

### Legacy mailbox settings (candidate only)

Keep Gmail client ID and topic distinct from credentials. Use separate
client, mailbox encryption, service, CRM and job secrets. Reuse can block
setup, callback, refresh or renewal before provider access. An authorised
owner can still disconnect. The original mailbox encryption key is raw
UTF-8 material, not a bearer token. Do not trim or replace it: existing
ciphertext depends on those exact bytes. No automatic rotation or
re-encryption is performed. This check does not enable mailbox access.

### Legacy CRM bindings (candidate only)

Leave unset. The single-company candidate rejects the old shared
`ATTIO_ACCESS_TOKEN` and requires independently recorded lowercase UUIDs:
`ATTIO_WORKSPACE_ID` plus the matching `ATTIO_PROJECT_TOKEN_ID` for
`ATTIO_PROJECT_TOKEN` (inspection and mirror), or `ATTIO_LEAD_TOKEN_ID`
for `ATTIO_LEAD_TOKEN` (approved handoff). The importer credential
`CCS_ATTIO_MIRROR_TOKEN` is neither provider token.

Before any approved cutover, confirm the intended destination and token IDs
independently. The candidate checks [Identify](https://docs.attio.com/rest-api/endpoint-reference/meta/identify)
for an active non-expiring workspace token, matching subject and audience,
and exactly `object_configuration:read` and `record_permission:read-write`.
This is the candidate's allowlist, not proof of record-level isolation.
Check [attribute mappings](https://docs.attio.com/rest-api/endpoint-reference/attributes/list-attributes),
including the exact projects object, unique CCS key for creation, contact
relationships, writable fields and active options. No schema provisioning.
Reconcile partial writes manually: a rejected response cannot undo an
already accepted write. Keep the shared runtime and service-role risk open.

## Command shape (for an approved reinstall only)

Example for watch renewal only. The CCS importer uses a different header.
Every job reads its own secret from Vault at run time. Never write a secret inline.

```sql
select cron.schedule(
  '<job-name>',
  '<schedule>',
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/<function-slug>',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sitefinder-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = '<vault-secret-name>')
    ),
    body := '{}'::jsonb
  );
  $$
);
```
