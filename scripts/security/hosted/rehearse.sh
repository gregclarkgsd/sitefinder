#!/usr/bin/env bash
# Disposable PostgreSQL 17 on a private socket. No TCP or external services.
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
PGHOST="$(mktemp -d /tmp/sitefinder-check.XXXXXXXX)"
[[ -n "$PGHOST" && -d "$PGHOST" ]]
export PGHOST PGPORT=5432
stage=scripts/security/hosted
render() {
  if [[ -n "${SF_RENDERED_DIR:-}" ]]; then
    cat "$SF_RENDERED_DIR/$1.sql"
  else
    node "$stage/$1.mjs"
  fi
}
initdb -D "$PGHOST/data" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C
pg_ctl -D "$PGHOST/data" -l "$PGHOST/test.log" -o "-k $PGHOST -c listen_addresses= -c wal_level=logical" -w start
trap 'pg_ctl -D "$PGHOST/data" -m fast -w stop' EXIT
createdb sf_stage
pg=(psql -Xq -1 -v ON_ERROR_STOP=1 -d sf_stage)
"${pg[@]}" -f scripts/security/staging/bootstrap.sql
render prepare | "${pg[@]}"
"${pg[@]}" -c "insert into auth.users(id,email,email_confirmed_at)
  select ('10000000-0000-4000-8000-00000000000'||n)::uuid,
    'sf-'||(array['alpha','beta','viewer'])[n]||'-abc123@example.test',now()
  from generate_series(1,3) n"
sed -e 's/{alpha}/10000000-0000-4000-8000-000000000001/g' \
    -e 's/{beta}/10000000-0000-4000-8000-000000000002/g' \
    -e 's/{viewer}/10000000-0000-4000-8000-000000000003/g' "$stage/seed.sql" | "${pg[@]}"
"${pg[@]}" -c 'create table auth.sessions(id uuid)'
"${pg[@]}" -f "$stage/assert.sql"
sed 's/{viewer}/10000000-0000-4000-8000-000000000003/g' "$stage/restore-viewer.sql" | "${pg[@]}"
"${pg[@]}" -f "$stage/assert.sql"
sed 's/{viewer}/10000000-0000-4000-8000-000000000003/g' "$stage/restore-viewer.sql" | "${pg[@]}"
"${pg[@]}" -f "$stage/platform-test.sql"
render expand | "${pg[@]}"
"${pg[@]}" -f "$stage/file-gate.sql"
"${pg[@]}" -c "insert into auth.users(id,email,email_confirmed_at)
  select gen_random_uuid(),'sf-'||bot||'-abc123@example.test',now()
  from unnest(array['botone','bottwo']) bot"
"${pg[@]}" -f "$stage/token-expiry.sql"
# Recreate the old function body only inside this temporary database.
# The update must reproduce the fingerprint of the current fresh schema.
"${pg[@]}" -f - <<'SQL'
create or replace function sitefinder_authz.active_account(actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from auth.users u where u.id=actor and u.deleted_at is null
    and u.is_anonymous is false and u.email_confirmed_at<=statement_timestamp()
    and (u.banned_until is null or u.banned_until<=statement_timestamp()))
$$;
\ir scripts/security/hosted/finite-account-dates.sql
SQL
"${pg[@]}" -f "$stage/evidence-receipts.sql"
"${pg[@]}" -f "$stage/session-test.sql"
"${pg[@]}" -f "$stage/bind.sql"
"${pg[@]}" -f "$stage/evidence-revocation.sql"
render rehearse-claims | "${pg[@]}"
"${pg[@]}" -f "$stage/close.sql"
# Verify the fresh constraint, simulate the previous schema locally, and
# rehearse the guarded upgrade on both idle synthetic bindings.
"${pg[@]}" -f - <<'SQL'
do $$ begin
  begin
    update public.research_workers set expires_at='infinity';
    raise exception 'Fresh worker accepted indefinite access';
  exception when check_violation then null; end;
end $$;
alter table public.research_workers drop constraint worker_expiry_finite;
\ir scripts/security/hosted/finite-worker-dates.sql
do $$ begin
  begin
    update public.research_workers set expires_at='infinity';
    raise exception 'Upgraded worker accepted indefinite access';
  exception when check_violation then null; end;
end $$;
SQL
"${pg[@]}" -f "$stage/bind.sql"
"${pg[@]}" -f "$stage/close.sql"
"${pg[@]}" -c 'select 1/(count(*)=0)::int from public.research_workers where expires_at>now()'
echo 'Staging contract: synthetic isolation, role restrictions and revocation passed'
