#!/usr/bin/env bash
# The parent psql holds an advisory lock. Inherit its private socket only.
set -euo pipefail
[[ "$PGHOST" = /* && -S "$PGHOST/.s.PGSQL.5432" ]] || exit 1
handoff=false
case "$SF_CLAIM_SUITE" in
  handoff|allowance) handoff=true ;;
  research) ;;
  *) exit 1 ;;
esac
for i in 1 2 3 4; do
  (
    project=$((1 + i % 2))
    if [[ "$SF_CLAIM_SUITE" = allowance ]]; then project=$((2 + i)); fi
    psql -v handoff="$handoff" -v project="$project" -X -q -1 -v ON_ERROR_STOP=1 -d sf_ci -f scripts/security/staging/contender.sql
    touch "$PGHOST/$SF_CLAIM_SUITE-claim-$i.ok"
  ) &
done
