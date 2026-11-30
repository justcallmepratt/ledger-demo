#!/bin/sh
# Registers the event JSON Schemas from schemas/ in Apicurio Registry and turns on the
# BACKWARD compatibility rule. Safe to run repeatedly: unchanged schemas are returned as they are.
#   REGISTRY_URL  default http://localhost:8082
#   SCHEMA_DIR    default ./schemas (relative to the repo root)
#   GROUP         default ledger
# POSIX sh and curl only, so it runs on the host and in the curlimages/curl container.
set -eu

REGISTRY_URL="${REGISTRY_URL:-http://localhost:8082}"
SCHEMA_DIR="${SCHEMA_DIR:-schemas}"
GROUP="${GROUP:-ledger}"
API="$REGISTRY_URL/apis/registry/v2"

echo "Waiting for the registry at $REGISTRY_URL ..."
attempt=0
until curl -fsS -o /dev/null "$API/system/info"; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then
    echo "registry did not become ready" >&2
    exit 1
  fi
  sleep 2
done

# Global rule; 409 means it already exists.
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$API/admin/rules" \
  -H 'Content-Type: application/json' -d '{"type":"COMPATIBILITY","config":"BACKWARD"}')
case "$code" in
  200|204|409) ;;
  *) echo "could not set the compatibility rule (HTTP $code)" >&2; exit 1 ;;
esac

for file in "$SCHEMA_DIR"/*.schema.json; do
  # transfer-event-data.v1.schema.json -> artifact id transfer-event-data.v1
  artifact="$(basename "$file" .schema.json)"
  curl -fsS -X POST "$API/groups/$GROUP/artifacts?ifExists=RETURN_OR_UPDATE" \
    -H 'Content-Type: application/json' \
    -H "X-Registry-ArtifactId: $artifact" \
    -H 'X-Registry-ArtifactType: JSON' \
    --data-binary "@$file" -o /dev/null
  echo "registered $GROUP/$artifact"
done
