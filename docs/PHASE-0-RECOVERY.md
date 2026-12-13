# Phase 0 recovery boundary · 13 December 2026

**Decision: synthetic staging only.** No live transfer or release. Greg reports
GSD was the sole historical operator and has written permission covering other
contractors. The agreement and record attribution still require review. This
does not make existing GSD data available to new subscribers. A future
contractor starts empty and needs its own confirmed source entitlement.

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
   A reviewed operator is not proof of record ownership. Obtain evidence of
   permitted purposes, territories, history, fields, retention, exports and
   access by agents. Record reviewer and expiry for each contractor.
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
   tools on PATH. Eleven input types: 56 synthetic rows, 14 accepted across
   seven tables, 42 held. Both authenticated users saw only their own seven
   rows. Two-way row comparison, zero activated leads/handoffs and rollback
   passed. This does not implement a live importer or a persistent quarantine.

See [release order](PHASE-0-RELEASE.md#release-order-and-stop-conditions) for
the separately gated ledger, function, recovery and release decisions.
