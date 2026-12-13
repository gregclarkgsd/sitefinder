# Operational cron jobs (SiteFinder)

Cron jobs and their credentials are installed by hand on the production
project, never by a migration. A local or branch `supabase db reset` must not
schedule anything that calls production, sends email or writes to a CRM.

This page records what production has, so the repository is an honest mirror.
**Do not run any of these commands without explicit approval.**

## Current production jobs (read 25 Oct 2026, `cron.job`)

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

## Candidate only

The table above is historical, not instructions for configuring this branch.
The old shared `OUTREACH_CRON_SECRET` is not accepted by the candidate.
Do **not** apply these changes to the live schedules or to workspace staging.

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
