# Supabase migration-history repair (SiteFinder)

## Purpose and boundary

**Stop: this runbook is for the frozen 30-file baseline only.** Do not run
the repair directly from the Phase 0 branch. It also contains the pending
`20261212192645_bootstrap_ccs_import_access` prerequisite (ordered before the
existing assertion) and `20261212192838_add_tenants_and_memberships`. Neither
belongs in the history-only batches below. The guard recognises that exact
prerequisite separately and still rejects other unexpected older versions.
Review the remote effective grants, including schedule writes, and reconcile
the prerequisite separately after the baseline repair. Do not use
`--include-all` or assume a dry run of the full branch should be empty.

This runbook repairs **only** the Supabase migration-history ledger. It does not
run schema SQL, alter application data, change RLS, deploy Edge Functions, or
run `supabase db push`.

The mapping below records a previous semantic review, not current schema
proof. Reconfirm effective objects, policies, grants and schedule state
against the approved environment before considering any ledger change.
Two schedule files are deliberate no-ops, not copies of hosted job SQL.
The ledger recorded the first 20 migrations using the timestamps shown in
the first column below; repository timestamps are in the second column.

**Do not run `supabase db push`, `supabase db reset`, `supabase migration up`,
or any schema-changing command before this repair is reviewed and complete.**
Those commands can misinterpret history drift as unapplied schema work.

## Verified remote-to-local mapping

| Remote history version | Local migration filename (without `.sql`) |
| --- | --- |
| `20260716151011` | `202607160001_initial_team_workspace` |
| `20260716151126` | `202607160002_harden_team_workspace` |
| `20260716155210` | `20260716155113_add_ccs_history_and_pipeline` |
| `20260716155509` | `20260716155451_enable_nightly_ccs_sync` |
| `20260717050143` | `20260717050119_add_project_tasks` |
| `20260727091404` | `20260727091353_expand_ccs_project_details` |
| `20260727100418` | `20260727100331_add_outreach_queue_and_history` |
| `20260727100917` | `20260727104500_queue_new_ccs_projects_for_outreach` |
| `20260727101025` | `20260727105800_harden_outreach_policies_and_indexes` |
| _missing remotely_ | `20260727110105_add_public_ccs_schedule` |
| `20260727111614` | `20260727111332_add_attio_sync_tracking` |
| `20260727111857` | `20260727111827_optimise_sitefinder_rls_and_foreign_keys` |
| `20260727210802` | `20260727203557_add_attio_project_links_and_enrichment` |
| `20260728202441` | `20260728185448_add_research_agent_control_room` |
| `20260729115834` | `20260729122000_attio_contacts_and_gmail_outreach` |
| `20260729120830` | `20260729123000_multi_gsd_mailboxes` |
| `20260729213605` | `20260729185344_preserve_outreach_compliance_history` |
| `20260729213622` | `20260729185749_add_outreach_send_claim_state` |
| `20260729213633` | `20260729191614_scope_gmail_message_ids_to_mailboxes` |
| `20260729213700` | `20260729203556_enforce_research_candidate_approval` |
| `20260730112908` | `20260730103000_add_licensed_research_email_status` |

The expected final state is 30 local and remote history entries: the 20 mapped
entries above, `20260727110105_add_public_ccs_schedule` marked as applied, and
the 9 migrations production already records under their repository version
(`20260816111759` to `20261212192646`). The repair commands below never touch
those 9.

## Preflight and backup

1. Freeze database/schema deployments and tell the team that the ledger is
   being repaired.
2. Confirm that a restorable Supabase platform backup exists, then create a
   separate timestamped CLI database dump for this repair. Store the dump and
   relevant project-configuration record outside the repository. Do not commit
   exports, access tokens, connection strings, or snapshots containing
   secrets.

   ```sh
   npx --no-install supabase db dump --linked --file /secure/path/sitefinder-schema-before.sql
   npx --no-install supabase db dump --linked --data-only --use-copy --file /secure/path/sitefinder-data-before.sql
   npx --no-install supabase db dump --linked --role-only --file /secure/path/sitefinder-roles-before.sql
   ```

   Let the CLI prompt for the database password; never supply it as a command
   argument or place it in shell history.
3. Record the deployed application commit and a timestamped, access-controlled
   snapshot. Capture both the CLI's JSON output and a separately reviewed
   **name/version mapping**. The CLI output proves the exact local and remote
   timestamp sets; the mapping proves the semantic association in the table
   above.

   ```sh
   npx --no-install supabase migration list --linked --output-format json \
     > /secure/path/migration-list-before.json
   ```

   Also export `version`, `name`, and `statements` from
   `supabase_migrations.schema_migrations` using the Supabase SQL editor and
   store that export with the backup. Those values are required for a
   separately reviewed restoration after a fully completed repair because the
   old remote timestamps do not have corresponding local migration files.
4. Confirm the repository is clean and at the reviewed commit. Confirm that
   `supabase/migrations` contains the 21 repaired SQL filenames above plus the
   9 migrations production already records under their repository version
   (`20260816111759` … `20261212192646`, listed in
   `ALREADY_PAIRED_MIGRATIONS` in the guard). Use a separately reviewed frozen checkout, never remove
   files from an active branch to make a check pass. The CLI guard hashes the
   exact local SQL bytes (LF) against [the manifest](../scripts/security/migration-baseline.json)
   from 03f0057. Do not regenerate hashes to bypass drift. Changes require
   independent review. This does not compare remote SQL, prove the target's
   identity, or authorise a repair. Without `--frozen` this is diagnostic only;
   additional pairs and unpaired files are reported outside baseline counts.
   With `--frozen` either condition stops the check.
5. For a separately approved rehearsal, use the current reviewed guard
   with **only** the frozen 30 files in the migration directory. Capture
   [the metadata query](../scripts/security/migration-receipt.sql) as raw
   unaligned, tuples-only output with a single pipe separator, no headings,
   errors or row counts, using a trusted read-only PostgreSQL 17 session.
   Keep the independently reviewed 29-row receipt with the before backup;
   lock that file against replacement. Re-read into a separate file for
   each decision, including after any recovery. Never overwrite a prior
   receipt. Use the same verified target and deployment freeze as the
   listing. Stop on any concurrent activity or uncertainty. Separate
   files cannot prove their own origin, freshness or a shared snapshot.
   A valid private receipt contains only versions and SHA-256 hashes.
   It cannot replace the secure original ledger export or authorise any action.

   The metadata query checks the catalogue and reads the ledger in a single
   statement. It expects an ordinary permanent table with no inheritance,
   a primary key on `version`, text columns `version` and `name`, and a
   text array `statements`. It checks for extra columns even when they are
   invisible to the reader. Active row filtering, unexpected structure,
   an empty ledger or a malformed version can produce `|UNVERIFIED` or a
   database error. Stop on either result. Keep the evidence and review the
   reader and schema separately. Never remove the marker or change access
   to force a result.
6. Run the repository guard against the saved snapshot. It is read-only and
   must pass before any human enters a repair command:

   ```sh
   node scripts/verify-supabase-migration-drift.mjs \
     --frozen --state before \
     --receipts /secure/path/approved-before.txt /secure/path/recheck-before.txt \
     /secure/path/migration-list-before.json
   ```

   Recapture the CLI listing from the verified target for every decision.
   The offline guard cannot verify its origin or freshness. A separate
   semantic mapping for diagnostic review **without** `--frozen` may use:

   ```json
   {
     "remote_to_local": [
       ["20260716151011", "202607160001_initial_team_workspace"]
     ]
   }
   ```

   The tool accepts the CLI's JSON output and ANSI/backtick-decorated
   `LOCAL │ REMOTE │ TIME` tables. It requires the real before-state shape:
   20 remote-only rows, 21 local-only rows and nine pairs. A JSON mapping
   alone cannot establish the ledger state, even with the exact 29 expected
   entries. The frozen guard rejects it. The guard rejects missing, added, malformed,
   truncated, or duplicate versions; missing local columns; changed filenames;
   and changed mappings. It never connects to Supabase or performs a repair.
   Treat duplicate JSON keys, overlapping version fields, unrecognised
   columns and mixed or incomplete tables as failed captures. Preserve the
   unedited output. Require both the metadata match and the expected state
   and counts in the verification output, along with a successful exit.

## Disposable ledger rehearsal · 13 December 2026

Run `node scripts/security/rehearse-ledger.mjs` with Node 22, local PostgreSQL
17 tools (including pg_dump with --restrict-key) and the locked Supabase
CLI 2.110.0. The fixture takes no arguments,
uses a new private socket and random database role, disables TCP and
passes no Supabase credentials or linked project. The CLI uses only a
database URL for this ephemeral database, never a hosted project.
It uses only copies of the 30 named, hash-checked files. Neither pending
migration is included. The 03f0057 checkout itself contains 32 files; do
not use that checkout for a hosted repair.

**15 December · receipt visibility.** A restricted reader could see the
29 expected rows while a 30th row was hidden. The fixture now requires
the capture to withhold every digest in that case and when a hidden column,
changed type, malformed version, missing primary key, inherited table or
substitute view is present. Both real CLI listing formats pass through
the frozen command with separate files for each checkpoint. The command
also runs when invoked through a symbolic link. These checks use fictional
history and the pinned set of 30 local SQL files.

The separate `node --test verify-supabase-migration-drift.test.js` check
rejects each incomplete prefix of the two batches (20 additions scenarios,
19 removal scenarios) at all three checkpoints, including a partial addition
that happens to leave 30 rows. No repair or normal recovery is safe from
an unrecognised state; stop for incident review.

**15 December · entry contents.** The [21 additional fingerprints](../scripts/security/migration-additions.json)
come from CLI 2.110.0 recording the pinned files on disposable PostgreSQL
17.10, not from hosted statements. Each binds the version, name, ordered
statement array and dimensions. The 29 original entries use the supplied
before receipt; the nine retained entries must still match after removal.
The old check passed an edited addition with an unchanged version. The
rehearsal now rejects renamed, replaced, reordered and missing contents
before removal. Unexpected output requires review, not regeneration of
the manifest. The offline check does not hold a lock across CLI calls.

The real CLI produced these results on a fictional ledger:

| Path | Checked ledger rows | Recovery evidence |
| --- | --- | --- |
| Stop after adding the 21 versions | 29 → 50 → 29 | Reverting only the additions restored every original row. |
| Finish both batches, then simulate an incident | 29 → 50 → 30 → 29 | A later edit to an existing statement array and a newly committed version each stopped recovery without losing that change. A 28-row restore also failed before commit. Only the reviewed state plus a complete archive restored the original ledger. |

The local bootstrap executes 29 frozen files, skipping the nightly pg_cron /
pg_net installer. No jobs are installed. A trigger queues a fictional new
site alongside an older suppressed lead with a prior send, a note and two
site schedules. A custom-format backup restores into a fresh database on
the same cluster (shared roles). The fixture detects a changed note with
unchanged counts and a missing importer UPDATE grant on that copy.

Each checkpoint checks CLI JSON against the expected version topology,
hashes the copied SQL and compares a SHA-256 of the application dump
(excluding the ledger and fixture schemas) to the pre-repair baseline.
[Access probes](../scripts/security/staging/ledger-access.sql) recheck
RLS, public schedule visibility, legacy non-staff and staff reads, importer
grants and the four published research tables. These are mocked claims,
not hosted authentication or a two-tenant test. A separate psql
read verifies the exact versions and retained metadata at each step. Both restores
compare versions, names and statement arrays, including duplicates, not
only row counts. The original statements and names are synthetic. This
does not establish live schema equivalence, provide a real backup, approve
an incident procedure or grant permission to repair any hosted project.

## Human-only repair procedure

The repository pins Supabase CLI `2.110.0`. On the authorised operator's
machine, link the repository explicitly to the verified SiteFinder project;
the command may prompt for the database password, which must never be added to
shell history, a snapshot, or the repository:

```sh
npx --no-install supabase link --project-ref oihmehqrwdvajzyxvuhz
npx --no-install supabase migration list --linked --output-format json
```

After the read-only guard passes and a human confirms the output is the exact
verified fingerprint, use this two-phase **history-only** repair. Each batch is
transactional, but the two commands together are not. Applying the 21 local
versions first preserves the original remote entries until the intermediate
state has been proved.

`migration repair` executes supplied versions without a confirmation prompt.
Re-check the project ref and every version before pressing Enter.

### Phase 1: add all reviewed local versions

```sh
npx --no-install supabase migration repair --linked --status applied 202607160001 202607160002 20260716155113 20260716155451 20260717050119 20260727091353 20260727100331 20260727104500 20260727105800 20260727110105 20260727111332 20260727111827 20260727203557 20260728185448 20260729122000 20260729123000 20260729185344 20260729185749 20260729191614 20260729203556 20260730103000
```

Capture and verify the intermediate state before removing anything. It must
contain 30 paired local/remote versions (21 repaired plus 9 already paired)
plus the original 20 remote-only
versions:

```sh
npx --no-install supabase migration list --linked --output-format json \
  > /secure/path/migration-list-intermediate.json
node scripts/verify-supabase-migration-drift.mjs \
  --frozen --state intermediate \
  --receipts /secure/path/approved-before.txt /secure/path/intermediate.txt \
  /secure/path/migration-list-intermediate.json
```

If phase 1 or this guard fails, do not assume the CLI exit status proves whether
the server committed. Capture a fresh migration-list snapshot immediately:

- If the `before` guard passes, the original **version list** matches.
  Confirm names and statement arrays against the protected original export
  before calling it intact. Stop on any discrepancy.
- If the `intermediate` guard passes, either continue after review or restore
  the original state with the exact recovery command below.
- If neither guard passes, stop all ledger commands and begin incident review.
  Do not guess which rows committed.

The recovery command is allowed only from a proved intermediate state:

```sh
npx --no-install supabase migration repair --linked --status reverted 202607160001 202607160002 20260716155113 20260716155451 20260717050119 20260727091353 20260727100331 20260727104500 20260727105800 20260727110105 20260727111332 20260727111827 20260727203557 20260728185448 20260729122000 20260729123000 20260729185344 20260729185749 20260729191614 20260729203556 20260730103000
```

After recovery, capture a new snapshot and prove the `before` state. A
non-zero recovery exit also requires a fresh snapshot; never infer remote state
from the client response alone.

### Phase 2: remove the superseded remote timestamps

Only after the intermediate guard passes:

```sh
npx --no-install supabase migration repair --linked --status reverted 20260716151011 20260716151126 20260716155210 20260716155509 20260717050143 20260727091404 20260727100418 20260727100917 20260727101025 20260727111614 20260727111857 20260727210802 20260728202441 20260729115834 20260729120830 20260729213605 20260729213622 20260729213633 20260729213700 20260730112908
```

These commands change only the history ledger. If the CLI proposes executing
schema SQL, stop. That is outside this repair.

If the phase-2 command returns an error or loses its connection, recapture the
ledger before doing anything else. If the `after` guard passes, the server
has the expected final version list; verify the entire ledger and complete
postflight before accepting the repair. If the
`intermediate` guard passes, use the exact 21-version recovery command above
and prove the `before` state. If neither passes, stop and begin incident
review. Never infer server state from the CLI exit alone.

Never try to recreate an old remote entry with `--status applied`: CLI 2.110.0
requires a corresponding local migration file, and those 20 old filenames do
not exist.

## Postflight checks

1. Save and verify the final JSON snapshot. It must show all 21 local version
   timestamps applied remotely and no superseded remote timestamps:

   ```sh
   npx --no-install supabase migration list --linked --output-format json \
     > /secure/path/migration-list-after.json
   node scripts/verify-supabase-migration-drift.mjs \
     --frozen --state after \
     --receipts /secure/path/approved-before.txt /secure/path/after.txt \
     /secure/path/migration-list-after.json
   ```
2. Compare the schema/app health checks captured before repair with the same
   checks afterwards. The repair must not change table counts, policies,
   functions, storage, Edge Functions, or application behaviour.
3. Run the project's unit/integration checks and a short safe application smoke
   test. Keep the before/after snapshots and operator log with the deployment
   record.
4. Run the non-mutating schema-history proof:

   ```sh
   npx --no-install supabase db push --linked --dry-run
   ```

   It must report no pending migrations. If it proposes SQL, stop and restore
   the ledger from the before-snapshot; do not allow it to push.
5. Only then may a separately reviewed schema migration be planned. Never use a
   non-dry-run `db push` as a shortcut to test this repair.

## Rollback / stop conditions

Stop immediately if the guard fails, the schema does not match the verified
baseline, a remote version is not in the table, or the CLI proposes SQL/schema
execution.

Before phase 2 completes, use the phase-specific recovery above.

After a successful phase 2, there is no safe generic CLI rollback because the
20 old timestamps have no corresponding local files. Any restoration must be a
separately reviewed incident procedure that uses the secure pre-repair export
of `version`, `name`, and `statements` in a single database transaction. Before
changing any row, hold an exclusive ledger lock and compare the current rows in
both directions with the separately approved incident snapshot, including names,
complete statement arrays and multiplicity. A new migration or changed metadata
requires fresh review; do not recapture automatically to pass the comparison.
Compare the restored ledger with the original export before commit. The procedure then
re-runs the before-state guard and schema health checks. Do not improvise that
transaction during the repair, and never restore a full database backup merely
to change migration history unless incident response establishes a genuine
schema or data problem.
