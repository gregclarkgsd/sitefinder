#!/usr/bin/env bash
# Render on Node; replay only on an isolated Postgres cluster without a network.
set -euo pipefail
rendered="$(mktemp -d)"
for part in prepare expand rehearse-claims; do
  node "scripts/security/hosted/$part.mjs" > "$rendered/$part.sql"
done
chmod 755 "$rendered"
chmod 644 "$rendered/prepare.sql" "$rendered/expand.sql" "$rendered/rehearse-claims.sql"
docker run --rm --network none -v "$PWD:/review:ro" -w /review \
  -v "$rendered:/rendered:ro" -e SF_RENDERED_DIR=/rendered \
  --user postgres --entrypoint bash postgres:17 scripts/security/hosted/rehearse.sh
