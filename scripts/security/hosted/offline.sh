#!/usr/bin/env bash
# Disposable native equivalent of the database-fixture job, no Docker needed.
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
umask 077
PGHOST="$(mktemp -d /tmp/sitefinder-offline.XXXXXXXX)"
[[ "$PGHOST" =~ ^/tmp/sitefinder-offline\.[a-zA-Z0-9]{8}$ && -d "$PGHOST" && ! -L "$PGHOST" ]]
readonly PGHOST
readonly fixture_identity="$(node -e 'const s=require("node:fs").lstatSync(process.argv[1],{bigint:true}); console.log(s.dev+":"+s.ino)' "$PGHOST")"
cleanup_fixture() {
  local result=$?
  trap - EXIT
  if [[ -f "$PGHOST/data/postmaster.pid" ]]; then
    pg_ctl -D "$PGHOST/data" -m fast -w stop || {
      echo 'Could not confirm shutdown. Retaining the synthetic cluster for inspection.' >&2
      exit 1
    }
  fi
  node scripts/security/hosted/dispose-fixture.mjs "$PGHOST" "$fixture_identity" || exit 1
  exit "$result"
}
trap cleanup_fixture EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
export PGHOST PGPORT=5432 LC_ALL=C
initdb -D "$PGHOST/data" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C
pg_ctl -D "$PGHOST/data" -l "$PGHOST/test.log" -o "-k $PGHOST -c listen_addresses= -c wal_level=logical" -w start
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
