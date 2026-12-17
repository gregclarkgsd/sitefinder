#!/usr/bin/env bash
# Run at repository root inside a network-disabled PostgreSQL 17 container.
set -euo pipefail
export LC_ALL=C
socket=${1:?supply a fresh private socket directory}
[[ "$socket" = /* && -S "$socket/.s.PGSQL.5432" ]] || exit 1
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGPORT=5432 PGHOST="$socket"
stage=scripts/security/staging
createdb sf_ci
base=(psql -X -q -v ON_ERROR_STOP=1 -d sf_ci)
"${base[@]}" -1 -f "$stage/bootstrap.sql"

# Pin reviewed input and stop on drift. Hosted cron/HTTP setup is never replayed.
files=(
  202607160001_initial_team_workspace.sql
  202607160002_harden_team_workspace.sql
  20260716155113_add_ccs_history_and_pipeline.sql
  20260717050119_add_project_tasks.sql
  20260727091353_expand_ccs_project_details.sql
  20260727100331_add_outreach_queue_and_history.sql
  20260727104500_queue_new_ccs_projects_for_outreach.sql
  20260727105800_harden_outreach_policies_and_indexes.sql
  20260727110105_add_public_ccs_schedule.sql
  20260727111332_add_attio_sync_tracking.sql
  20260727111827_optimise_sitefinder_rls_and_foreign_keys.sql
  20260727203557_add_attio_project_links_and_enrichment.sql
  20260728185448_add_research_agent_control_room.sql
  20260729122000_attio_contacts_and_gmail_outreach.sql
  20260729123000_multi_gsd_mailboxes.sql
  20260729185344_preserve_outreach_compliance_history.sql
  20260729185749_add_outreach_send_claim_state.sql
  20260729191614_scope_gmail_message_ids_to_mailboxes.sql
  20260729203556_enforce_research_candidate_approval.sql
  20260730103000_add_licensed_research_email_status.sql
  20260816111759_schedule_outreach_watch_and_followups.sql
  20260816114627_add_sitefinder_outreach_reply_outcomes.sql
  20260816123552_add_outreach_programme_snapshot.sql
  20260816152759_humanise_sitefinder_outreach_copy.sql
  20260816175256_schedule_initial_outreach.sql
  20261004214803_phase3_presend_check.sql
  20261007145812_sitefinder_multi_contact_per_project.sql
  20261212190930_harden_legacy_access.sql
  20261212192645_bootstrap_ccs_import_access.sql
  20261212192646_restrict_client_table_privileges.sql
  20261212192838_add_tenants_and_memberships.sql
)
args=()
for file in "${files[@]}"; do
  args+=(-f "supabase/migrations/$file")
done
all=(supabase/migrations/*.sql)
[[ ${#all[@]} -eq $((${#files[@]} + 1)) && -f supabase/migrations/20260716155451_enable_nightly_ccs_sync.sql ]] ||
  { echo 'Review new migrations before expanding offline staging.' >&2; exit 1; }
"${base[@]}" -1 "${args[@]}"
# Existing installations must keep their grants exactly, even on a second
# run. Removing just UPDATE must stop the upgrade, not repair it silently.
bootstrap=supabase/migrations/20261212192645_bootstrap_ccs_import_access.sql
"${base[@]}" -c 'begin; create temp table prior_acl as select oid, relacl from pg_class where relnamespace = $$public$$::regnamespace;' \
  -f "$bootstrap" \
  -c 'select 1 / (not exists (select from prior_acl p join pg_class c using (oid) where p.relacl is distinct from c.relacl))::int; rollback;'
if failure=$("${base[@]}" -c 'begin; revoke update on public.ccs_projects from service_role;' -f "$bootstrap" 2>&1); then
  echo 'Bootstrap unexpectedly succeeded with a missing grant after tenant setup' >&2
  exit 1
fi
[[ "$failure" == *'Incomplete service access on existing database'* ]] || { echo "$failure" >&2; exit 1; }
echo 'Upgrade ACLs unchanged; incomplete access rejected'
pg_dump -Fc -f "$socket/synthetic.dump" sf_ci
createdb sf_restore
pg_restore -e -d sf_restore "$socket/synthetic.dump"
restore=(psql -X -q -v ON_ERROR_STOP=1 -d sf_restore)
if [[ "${SF_REGISTER_CONTRACT:-}" == 1 ]]; then
  createdb sf_history
  pg_restore -e -d sf_history "$socket/synthetic.dump"
  history_db=(psql -XqAt -v ON_ERROR_STOP=1 -d sf_history)
  "${history_db[@]}" -f "$stage/seed-history.sql"
  "${restore[@]}" -1 -f "$stage/history-hold.sql"
  # Confirm the reader cannot change a source record even outside the read-only
  # transaction. The predicate also prevents any change on a broken fixture.
  if failure=$("${history_db[@]}" -U sf_history_reader -c 'begin read write; update public.outreach_leads set sent_at=null where false; rollback' 2>&1); then
    echo 'Source reader unexpectedly has update access' >&2
    exit 1
  fi
  [[ "$failure" == *'permission denied for table outreach_leads'* ]] || exit 1
  for probe in 'select marker_email,source_data from public.ccs_projects limit 0' \
    'select email from auth.users limit 0' 'select email from public.outreach_suppressions limit 0' \
    'select recipient_email from public.outreach_leads limit 0' \
    'select send_error from public.outreach_leads limit 0' \
    'select last_bounce_at from public.outreach_leads limit 0' \
    'select actor from history_input.staff limit 0' 'set role sf_mask_owner'; do
    if failure=$("${history_db[@]}" -U sf_history_reader -c "$probe" 2>&1); then
      echo 'Unexpected source access for export login' >&2; exit 1
    fi
    [[ "$failure" == *'permission denied'* ]] || { echo 'Unexpected export login probe failure' >&2; exit 1; }
  done
  echo 'PASS: export login denied source columns and masking role'
  for role in anon authenticated service_role; do
    if failure=$("${history_db[@]}" -c "begin read only; set local role $role;
        select item from history_export.masked limit 0; rollback" 2>&1); then
      echo 'Unexpected export visibility to an application role' >&2; exit 1
    fi
    [[ "$failure" == *'permission denied for schema history_export'* ]] || exit 1
  done
  echo 'PASS: private export denied to anon, authenticated and service_role'
  export_rows=("${history_db[@]}" -U sf_history_reader -f "$stage/read-history.sql")
  # These changes leave the masked data and source column grants intact.
  # The check must also catch roles outside the application role list.
  "${history_db[@]}" -c 'create role fixture_extra nologin'
  for drift in membership delegate column option; do
    case "$drift" in
      membership) change='grant fixture_extra to sf_history_reader'
                  undo='revoke fixture_extra from sf_history_reader' ;;
      delegate) change='grant sf_mask_owner to fixture_extra'
                undo='revoke sf_mask_owner from fixture_extra' ;;
      column) change='grant select(item) on history_export.masked to fixture_extra'
              undo='revoke select(item) on history_export.masked from fixture_extra' ;;
      option) change='grant usage on schema history_export to sf_history_reader with grant option'
              undo='revoke grant option for usage on schema history_export from sf_history_reader' ;;
    esac
    "${history_db[@]}" -c "$change"
    if failure=$("${export_rows[@]}" 2>&1); then
      echo "Unexpected history access accepted: $drift" >&2; exit 1
    fi
    [[ "$failure" == *'Unexpected private history access'* && "$failure" != *'"token"'* ]] || exit 1
    "${history_db[@]}" -c "$undo"
    echo "PASS: export rejected $drift before output"
  done
  "${restore[@]}" -c 'grant usage on schema history_hold to fixture_extra;
    grant select on history_hold.records to fixture_extra'
  for login in review audit; do
    if failure=$("${restore[@]}" -At -U "sf_history_$login" -v sealed=0 -v empty=1 \
      -f "$stage/$login-history.sql" </dev/null 2>&1); then
      echo "Unexpected target grant accepted by $login" >&2; exit 1
    fi
    [[ "$failure" == *'Unexpected private history access'* ]] || exit 1
    echo "PASS: $login rejected an extra archive grant before intake"
  done
  "${restore[@]}" -c 'revoke select on history_hold.records from fixture_extra;
    revoke usage on schema history_hold from fixture_extra'
  "${history_db[@]}" -c 'grant execute on function history_export.reviewed_recovery_schema() to authenticated'
  if failure=$("${export_rows[@]}" 2>&1); then
    echo 'Unreviewed schema check grant allowed an export' >&2; exit 1
  fi
  [[ "$failure" == *'Not an isolated history reader'* && "$failure" != *'"token"'* ]] || exit 1
  "${history_db[@]}" -c 'revoke execute on function history_export.reviewed_recovery_schema() from authenticated'
  echo 'PASS: unreviewed schema check grant stopped history before output'
  # No new grants and identical source counts. Even an unreadable field
  # could contain a restriction that the reviewed projection would miss.
  for drift in column relation; do
    case "$drift" in
      column) change='alter table public.outreach_leads add column manual_stop boolean not null default true'
              undo='alter table public.outreach_leads drop column manual_stop' ;;
      relation) change='create table history_input.extra_decisions (held boolean)'
                undo='drop table history_input.extra_decisions' ;;
    esac
    "${history_db[@]}" -c "$change"
    if [[ "$("${export_rows[@]}")" != '{"error": "Unreviewed recovery schema"}' ]]; then
      echo "History did not stop on unreviewed $drift" >&2; exit 1
    fi
    "${history_db[@]}" -c "$undo"
    echo "PASS: unreviewed $drift stopped history before any masked rows"
  done
  # Fictional source only. Refuse even a single extra readable column,
  # a missing reviewed field, or a table grant covering future columns.
  for drift in extra missing bounce table; do
    case "$drift" in
      extra) change='grant select(reply_excerpt) on public.outreach_reply_outcomes to sf_mask_owner'
             undo='revoke select(reply_excerpt) on public.outreach_reply_outcomes from sf_mask_owner' ;;
      missing) change='revoke select(assigned_to) on public.lead_tracking from sf_mask_owner'
               undo='grant select(assigned_to) on public.lead_tracking to sf_mask_owner' ;;
      bounce) change='revoke select(last_bounce_at) on public.outreach_leads from sf_mask_owner'
              undo='grant select(last_bounce_at) on public.outreach_leads to sf_mask_owner' ;;
      table) change='grant select on auth.users to sf_mask_owner'
             undo='revoke select on auth.users from sf_mask_owner;
               grant select(id,email,email_confirmed_at,deleted_at,banned_until,is_anonymous) on auth.users to sf_mask_owner' ;;
    esac
    "${history_db[@]}" -c "$change"
    if failure=$("${export_rows[@]}" 2>&1); then
      echo "History read allowed $drift permission drift" >&2; exit 1
    fi
    [[ "$failure" == *'Unreviewed history column permissions'* && "$failure" != *'"token"'* ]] ||
      { echo "Unexpected response to $drift permission drift" >&2; exit 1; }
    "${history_db[@]}" -c "$undo"
    echo "PASS: $drift permission drift stopped before history export"
  done
  # A competing decision can disappear without changing any exported
  # row count. Check the response itself without printing any records.
  for drift in decision staff suppression account; do
    case "$drift" in
      decision) relation=history_input.decisions; condition="team <> 'unmapped'" ;;
      staff) relation=history_input.staff; condition="team <> 'beta' or actor <> '10000000-0000-4000-8000-000000000004'" ;;
      suppression) relation=public.outreach_suppressions; condition="email <> 'blocked@example.test'" ;;
      account) relation=auth.users; condition="email <> 'alias@example.test'"
        "${history_db[@]}" -c "alter table auth.users enable row level security;
          create policy fixture_accounts on auth.users for select to sf_mask_owner using (true)" ;;
    esac
    "${history_db[@]}" -c "create policy fixture_subset on $relation as restrictive
      for select to sf_mask_owner using ($condition)"
    [[ "$("${export_rows[@]}")" == '{"error": "Incomplete history source"}' ]] || {
      echo "History projection failed to stop on a hidden $drift" >&2; exit 1;
    }
    "${history_db[@]}" -c "drop policy fixture_subset on $relation"
    if [[ "$drift" == account ]]; then
      "${history_db[@]}" -c "drop policy fixture_accounts on auth.users; alter table auth.users disable row level security"
    fi
    echo "PASS: hidden $drift stopped the whole history batch"
  done
  createdb sf_archive
  node "$stage/history-contract.js"
  # A successful dump and receipt comparison do not cover changes to
  # the restored copy's grants. Test the auditor on the sealed copy too.
  archive=(psql -XqAt -v ON_ERROR_STOP=1 -d sf_archive)
  "${archive[@]}" -c 'grant select(token) on history_hold.records to fixture_extra'
  if failure=$("${archive[@]}" -U sf_history_audit -v sealed=1 -v empty=1 \
    -f "$stage/audit-history.sql" 2>&1); then
    echo 'Sealed audit ignored a column grant on the restored archive' >&2; exit 1
  fi
  [[ "$failure" == *'Unexpected private history access'* ]] || exit 1
  "${archive[@]}" -c 'revoke select(token) on history_hold.records from fixture_extra'
  "${archive[@]}" -U sf_history_audit -1 -v history_closed=true -f "$stage/history-access.sql"
  echo 'PASS: sealed archive rejected an additional column grant and rechecked original access'
  # Separate owner-run aggregate preflight, not a privilege of the export login.
  key_counts=("${history_db[@]}" -c 'set role sf_mask_owner' -f scripts/security/ccs-reference-counts.sql)
  [[ "$("${key_counts[@]}")" == '2000|1996|3|2|0|2000' ]] || {
    echo 'Incorrect source key review counts' >&2; exit 1;
  }
  # Replace an address with a padded alias without changing the row count.
  "${history_db[@]}" -c "update public.outreach_suppressions set email=U&'\00a0blocked@example.test' where email='other@example.test'"
  [[ "$("${export_rows[@]}")" == '{"error": "History suppression needs review"}' ]] || {
    echo 'Malformed suppression did not stop output' >&2; exit 1;
  }
  "${history_db[@]}" -c "update public.outreach_suppressions set email='other@example.test' where email=U&'\00a0blocked@example.test'"
  echo 'Padded suppression rejected before masking'
  "${restore[@]}" -f "$stage/check-interruption.sql"
  # Two valid foreign keys that contradict each other must not be silently joined.
  "${history_db[@]}" -c "update public.outreach_reply_outcomes set project_id='fiction-1'"
  [[ "$("${export_rows[@]}")" == '{"error": "History link mismatch"}' ]] || {
    echo 'Conflicting history references did not stop output' >&2; exit 1;
  }
  echo 'Inconsistent reply and project rejected at source'
  # A second spelling exists only on a note. No history is joined by alias.
  "${history_db[@]}" -c "update public.ccs_projects set project_id='49' where project_id='fiction-1997';
    update public.project_notes set project_id='site0049' where project_id='fiction-9'"
  [[ "$("${key_counts[@]}")" == '2000|1995|3|3|1|2000' ]] || {
    echo 'Child-only source alias not counted' >&2; exit 1;
  }
  echo 'PASS: aggregate reference review including note-only alias'
  # End source access explicitly. Refuse to claim closure with a reader
  # still connected. Never disconnect another session to force a pass.
  "${history_db[@]}" -1 -c 'alter role sf_history_reader nologin;
    revoke connect on database sf_history from sf_history_reader;
    revoke select on history_export.masked from sf_history_reader;
    revoke execute on function history_export.reviewed_recovery_schema() from sf_history_reader;
    revoke usage on schema history_export from sf_history_reader'
  "${history_db[@]}" -1 -v history_closed=true -f "$stage/history-access.sql"
  [[ "$("${history_db[@]}" -c "select not exists(select from pg_stat_activity
    where usename='sf_history_reader') and not has_database_privilege('sf_history_reader','sf_history','connect')
    and not has_schema_privilege('sf_history_reader','history_export','usage,create')
    and not has_function_privilege('sf_history_reader','history_export.reviewed_recovery_schema()','execute')
    and not has_table_privilege('sf_history_reader','history_export.masked','select')")" == t ]] || exit 1
  if failure=$("${history_db[@]}" -U sf_history_reader -c 'select 1' 2>&1); then
    echo 'History reader still able to connect' >&2; exit 1
  fi
  [[ "$failure" == *'not permitted to log in'* ]] || exit 1
  echo 'PASS: source export closed with zero reader sessions and no remaining schema check access'
  for fault in missing_review swap_mapping missing_history_signal missing_date_signal missing_child_signal wrong_hold_scope narrow_unknown_scope; do
    if failure=$("${restore[@]}" -At -v feed_replay=1 -v "$fault=1" -f "$stage/transfer-test.sql" 2>&1); then
      echo "Recovery accepted $fault" >&2; exit 1
    fi
    case "$fault" in
      missing_review) expected='Missing or extraneous exclusion review' ;;
      swap_mapping) expected='Recovery mapping changed' ;;
      missing_history_signal|missing_date_signal|missing_child_signal) expected='Requires isolated blank restore and fresh batch' ;;
      wrong_hold_scope|narrow_unknown_scope) expected='Incomplete or incompatible recovery scope' ;;
    esac
    [[ "$failure" == *"$expected"* ]] || { echo "$failure" >&2; exit 1; }
    "${restore[@]}" -f "$stage/check-interruption.sql"
    echo "PASS: stopped recovery at $fault and confirmed rollback"
  done
  "${restore[@]}" -At -v feed_replay=1 -f "$stage/transfer-test.sql" | node "$stage/register-contract.js" --feed
  "${restore[@]}" -f "$stage/check-interruption.sql"
  "${restore[@]}" -At -v emit_register=1 -f "$stage/transfer-test.sql" | node "$stage/register-contract.js"
  "${restore[@]}" -f "$stage/check-interruption.sql"
  "${restore[@]}" -At -v split_optout=1 -v emit_register=1 -f "$stage/transfer-test.sql" | node "$stage/register-contract.js" --split
  "${restore[@]}" -f "$stage/check-interruption.sql"
fi
for fault in swap_staff_roles swap_project_reviews change_suppression_review change_project_hold; do
  if failure=$("${restore[@]}" -v "$fault=1" -f "$stage/transfer-test.sql" 2>&1); then
    echo "Recovery accepted $fault" >&2; exit 1
  fi
  [[ "$failure" == *'Masked recovery envelope changed'* ]] || { echo "$failure" >&2; exit 1; }
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "PASS: $fault stopped before membership setup; rollback checked"
done
result=$("${restore[@]}" -v explicit_null_detail=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: explicit null detail withheld with dependants'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: explicit null detail withheld; both authenticated views and rollback checked'
for field in detail_data detail_error source_data; do
  result=$("${restore[@]}" -v missing_detail_signal="$field" -f "$stage/transfer-test.sql")
  [[ "$result" == *'HOLD: missing detail signal withheld with dependants'* ]] || exit 1
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "HOLD: absent $field marker; both authenticated views and rollback checked"
done
for history in future reversed unbounded future-check closure visit start; do
  result=$("${restore[@]}" -v invalid_history="$history" -f "$stage/transfer-test.sql")
  [[ "$result" == *'HOLD: invalid project history withheld with dependants'* ]] || exit 1
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "HOLD: project history ($history) withheld; both authenticated views and rollback checked"
done
for kind in note save tracking call future reversed missing early open due; do
  result=$("${restore[@]}" -v invalid_child="$kind" -f "$stage/transfer-test.sql")
  [[ "$result" == *'HOLD: related history withheld with project'* ]] || exit 1
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "HOLD: related history ($kind) withheld; both views, planned dates and rollback checked"
done
result=$("${restore[@]}" -v invalid_suppression=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: invalid suppression time preserved'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: suppression date disputed, matching project withheld and independent suppression kept'
result=$("${restore[@]}" -v unknown_owner=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: disputed ownership preserved'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: disputed project and opt-out ownership preserved'
result=$("${restore[@]}" -v split_optout=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: split opt-out withheld'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: split opt-out withheld without sharing the suppression'
for history in queued draft reply unassigned internal call; do
  result=$("${restore[@]}" -v shared_history="$history" -f "$stage/transfer-test.sql")
  [[ "$result" == *'HOLD: shared buyer withheld with dependants'* ]] || exit 1
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "HOLD: shared buyer ($history) withheld; both authenticated views and rollback checked"
done
result=$("${restore[@]}" -v inactive_staff=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: inactive staff'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: inactive staff and ambiguous access excluded; 7 restored, 63 held'
result=$("${restore[@]}" -v all_raw=1 -f "$stage/transfer-test.sql")
[[ "$result" == *'HOLD: zero projects restored'* ]] || exit 1
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'HOLD: 11070 inputs; all 2027 raw projects withheld, 44 lead opt-outs; no prospects in either team'
if failure=$("${restore[@]}" -v swap_receipts=1 -f "$stage/transfer-test.sql" 2>&1); then
  echo 'Swapped project decisions were accepted' >&2
  exit 1
fi
[[ "$failure" == *'Receipt decisions differ from original batch'* ]] || { echo "$failure" >&2; exit 1; }
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'Swapped project decisions rejected despite unchanged counts'
if failure=$("${restore[@]}" -v misclassify_receipt=1 -f "$stage/transfer-test.sql" 2>&1); then
  echo 'Misclassified receipt was accepted' >&2
  exit 1
fi
[[ "$failure" == *'Receipt reconciliation failed'* ]] || { echo "$failure" >&2; exit 1; }
"${restore[@]}" -f "$stage/check-interruption.sql"
echo 'Receipt misclassification rejected; no partial restore or receipts'
for point in transfer receipts; do
  result=$("${restore[@]}" -v "disconnect_$point=1" -f "$stage/transfer-test.sql")
  [[ "$result" == *"disconnecting-with-$point-uncommitted"* ]] || {
    echo "Did not reach $point interruption" >&2; exit 1;
  }
  "${restore[@]}" -f "$stage/check-interruption.sql"
  echo "Client disconnected during $point; no partial restore or receipts"
done
# Simulate a caller that retained the pre-commit digest but no acknowledgement.
# The previous interrupted attempt has the same counts and different IDs.
previous=$(awk '/^expected-digest /{print $2}' <<<"$result")
[[ "$previous" =~ ^[0-9a-f]{64}$ ]] || exit 1
if result=$("${restore[@]}" -v competing_operator=1 -v lose_confirmation=1 -f "$stage/transfer-test.sql" 2>&1); then
  echo 'Expected the original client to fail after receipt commit' >&2; exit 1
fi
[[ "$result" == *'Synthetic confirmation unavailable'* ]] || { echo "$result" >&2; exit 1; }
[[ "$result" == *'Recovery in progress'* && "$result" == *'competing-operator-stopped'* ]] ||
  { echo 'Concurrent recovery did not stop at the session guard' >&2; exit 1; }
echo 'Second operator refused between workspace rollback and receipt commit'
digest=$(awk '/^expected-digest /{print $2}' <<<"$result")
[[ "$digest" =~ ^[0-9a-f]{64}$ && "$digest" != "$previous" ]] || exit 1
if failure=$("${restore[@]}" -v expected_digest="$previous" -f "$stage/check-receipts.sql" 2>&1); then
  echo 'An earlier attempt was incorrectly confirmed' >&2; exit 1
fi
[[ "$failure" == *'Receipt decisions differ from original batch'* ]] || { echo "$failure" >&2; exit 1; }
"${restore[@]}" -v expected_digest="$digest" -f "$stage/check-receipts.sql"
if failure=$("${restore[@]}" -f "$stage/transfer-test.sql" 2>&1); then
  echo 'Repeated restore was accepted' >&2; exit 1
fi
[[ "$failure" == *'Recovery receipts already exist'* ]] || { echo "$failure" >&2; exit 1; }
"${restore[@]}" -v expected_digest="$digest" -f "$stage/check-receipts.sql"
echo 'Only the committed batch matched on reconnect; duplicate restore refused'
echo 'Legacy transfer: masking, both contractor views, rollback and restricted receipts verified'
for db in sf_ci sf_restore; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$db" -1 -f "$stage/workspace.sql"
  psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$stage/isolation.sql"
  echo "Isolation passed on $db"
done
"${restore[@]}" -f "$stage/import-recovery.sql"

# Require real overlap, not just parallel process launches. psql's shell
# command runs after the coordinator locks the start gate.
"${base[@]}" -1 -f "$stage/race.sql"
for suite in research handoff allowance; do
  export SF_CLAIM_SUITE="$suite"
  "${base[@]}" -c 'select pg_advisory_lock(82307)' \
    -c '\! bash scripts/security/staging/contend.sh' \
    -c "do \$\$
      begin
        for i in 1..100 loop
          if (select count(*) from pg_locks where locktype='advisory' and objid=82307
              and not granted)=4 then return; end if;
          perform pg_sleep(0.02);
        end loop;
        raise exception 'Failed to synchronise all four claimants';
      end \$\$;" -c 'select pg_advisory_unlock(82307)'
  for i in 1 2 3 4; do
    for round in {1..100}; do
      [[ -f "$socket/$suite-claim-$i.ok" ]] && break
      sleep 0.05
    done
    [[ -f "$socket/$suite-claim-$i.ok" ]] || { echo "Claimant $i failed" >&2; exit 1; }
  done
done
"${base[@]}" -c "do \$\$
begin
  if (select count(*) from sitefinder_authz.handoffs where state='claimed' and project_id in ('1','2'))<>1 or
    (select count(*) from sitefinder_authz.handoffs where state='blocked' and project_id in ('1','2'))<>1
    then raise exception 'Expected exactly one handoff per buyer'; end if;
  if (select count(*) from sitefinder_authz.handoffs where state='claimed')<>2 or
    (select count(*) from sitefinder_authz.handoffs where state='blocked')<>4
    then raise exception 'Mailbox allowance exceeded or unused'; end if;
  if (select count(*) from sitefinder_authz.claim_receipts)<>12 or
    (select count(*) from public.research_runs r join sitefinder_authz.claim_receipts c
      on r.id=c.job where r.status='running' and r.worker_binding is not null)<>12
    then raise exception 'Claim conflict or missing claim'; end if;
end \$\$;"
echo 'Four sessions, 12 shared jobs, exactly one successful claim per job'
echo 'Four sessions, two projects, one claim for a shared recipient'
echo 'Four different buyers, one remaining mailbox slot, exactly one extra claim'
"${base[@]}" -f "$stage/allowance-test.sql"
