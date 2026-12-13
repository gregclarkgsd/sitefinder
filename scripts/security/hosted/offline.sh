#!/usr/bin/env bash
# Disposable native equivalent of the database-fixture job, no Docker needed.
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
PGHOST="$(mktemp -d /tmp/sitefinder-offline.XXXXXXXX)"
[[ -n "$PGHOST" && -d "$PGHOST" ]]
export PGHOST PGPORT=5432
initdb -D "$PGHOST/data" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C
pg_ctl -D "$PGHOST/data" -l "$PGHOST/test.log" -o "-k $PGHOST -c listen_addresses= -c wal_level=logical" -w start
trap 'pg_ctl -D "$PGHOST/data" -m fast -w stop' EXIT
pg=(psql -XqAt -v ON_ERROR_STOP=1)
"${pg[@]}" -d postgres -v migration=supabase/migrations/20261212190930_harden_legacy_access.sql -f scripts/security/legacy-access-fixture.sql
"${pg[@]}" -d postgres -v migration=supabase/migrations/20261212192838_add_tenants_and_memberships.sql -f scripts/security/tenant-access-fixture.sql
SF_REGISTER_CONTRACT=1 bash scripts/security/staging/rehearse.sh "$PGHOST"
"${pg[@]}" -d sf_restore -v emit_queue=1 -f scripts/security/staging/isolation.sql | node scripts/security/staging/queue-contract.js
if [[ -n "${SF_PGTAP_SQL:-}" ]]; then
  createdb sf_tap
  pg_restore -e -d sf_tap "$PGHOST/synthetic.dump"
  "${pg[@]}" -d sf_tap -c 'set search_path=extensions,public' -f "$SF_PGTAP_SQL"
  for test in supabase/tests/database/*.test.sql; do
    sed '/^create extension if not exists pgtap with schema extensions;/d' "$test" |
      "${pg[@]}" -d sf_tap -c 'set search_path=public,extensions' -f - |
      awk '/^1\.\./ {plan=substr($0,4)+0} /^ok / {n++} /^not ok/ {print; fail=1} END {print n " of " plan " pgTAP assertions"; exit (fail || !n || n!=plan)}'
  done
fi
