#!/usr/bin/env bash
# The parent psql holds an advisory lock. Inherit its private socket only.
set -euo pipefail
[[ "$PGHOST" = /* && -S "$PGHOST/.s.PGSQL.5432" ]] || exit 1
handoff=false
if [[ "$SF_CLAIM_SUITE" = handoff ]]; then handoff=true; fi
for i in 1 2 3 4; do
  (
    psql -v handoff="$handoff" -v contender="$i" -X -q -1 -v ON_ERROR_STOP=1 -d sf_ci -f scripts/security/staging/contender.sql
    touch "$PGHOST/$SF_CLAIM_SUITE-claim-$i.ok"
  ) &
done
