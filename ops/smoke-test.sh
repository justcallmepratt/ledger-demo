#!/usr/bin/env bash
# End-to-end check of the platform tier on a developer machine or in CI.
#
# Assumes, all on localhost:
#   docker compose up -d --wait postgres kafka
#   docker compose up -d otel-collector tempo prometheus grafana apicurio schema-init keycloak
#   ledger-service running with --spring.profiles.active=secure (default URLs, so traces and
#   metrics go to the collector and the issuer is the local Keycloak)
#
# It proves: schemas registered, Keycloak realm issues the right scopes and audience, the API answers
# 401/403/201 accordingly, Prometheus scrapes the service, Grafana has the dashboard and both
# datasources, traces arrive in Tempo, OTLP metrics reach the collector, the dead-letter topic
# exists and log lines carry trace ids. Needs curl, jq and docker compose.
#   LEDGER_LOG    path of the service's log file (optional, enables the log correlation check)
set -euo pipefail

API="${API_URL:-http://localhost:8080}"
KEYCLOAK="${KEYCLOAK_URL:-http://localhost:8180}"
REGISTRY="${REGISTRY_URL:-http://localhost:8082}"
PROM="${PROMETHEUS_URL:-http://localhost:9090}"
GRAFANA="${GRAFANA_URL:-http://localhost:3000}"
GRAFANA_AUTH="admin:${GRAFANA_ADMIN_PASSWORD:-local-only-grafana}"

pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1" >&2; exit 1; }

# retry <seconds> <description> <command...>: run until it succeeds or the time is up.
retry() {
  local seconds="$1" what="$2"
  shift 2
  local deadline=$((SECONDS + seconds))
  until "$@" >/dev/null 2>&1; do
    if [ "$SECONDS" -ge "$deadline" ]; then fail "$what (timed out after ${seconds}s)"; fi
    sleep 3
  done
  pass "$what"
}

http_code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

token() { # <client id> <client secret>
  curl -fsS -X POST "$KEYCLOAK/realms/ledger/protocol/openid-connect/token" \
    -d grant_type=client_credentials -d "client_id=$1" -d "client_secret=$2" | jq -r .access_token
}

claims() { jq -R 'split(".")[1] | gsub("-"; "+") | gsub("_"; "/") | @base64d | fromjson' <<<"$1"; }

# ── Schema registry ─────────────────────────────────────────────────────
retry 120 "schemas registered in Apicurio" \
  bash -c "[ \"\$(curl -fsS '$REGISTRY/apis/registry/v2/groups/ledger/artifacts' | jq .count)\" = 2 ]"

# ── Keycloak realm ──────────────────────────────────────────────────────
retry 180 "Keycloak issues tokens" bash -c "$(declare -f token); KEYCLOAK='$KEYCLOAK'; token ledger-demo local-only-demo-secret | grep -q ."
WRITE_TOKEN="$(token ledger-demo local-only-demo-secret)"
READ_TOKEN="$(token ledger-readonly local-only-readonly-secret)"
WRITE_CLAIMS="$(claims "$WRITE_TOKEN")"
READ_CLAIMS="$(claims "$READ_TOKEN")"
jq -e '.iss == "http://localhost:8180/realms/ledger" and (.aud | tostring | contains("ledger-api")) and .sub != null' \
  <<<"$WRITE_CLAIMS" >/dev/null || fail "demo token claims: $WRITE_CLAIMS"
jq -e '(.scope | split(" ") | index("ledger.read") != null) and (.scope | split(" ") | index("ledger.write") != null)' \
  <<<"$WRITE_CLAIMS" >/dev/null || fail "demo client must carry both scopes: $WRITE_CLAIMS"
jq -e '(.scope | split(" ") | index("ledger.read") != null) and (.scope | split(" ") | index("ledger.write") == null)' \
  <<<"$READ_CLAIMS" >/dev/null || fail "read-only client must carry only ledger.read: $READ_CLAIMS"
pass "tokens carry the expected issuer, audience and scopes"

# ── API: 401 / 403 / 2xx ────────────────────────────────────────────────
retry 120 "API is up (health)" bash -c "[ \"\$(curl -s -o /dev/null -w '%{http_code}' '$API/actuator/health/readiness')\" = 200 ]"
[ "$(http_code "$API/api/v1/ledgers")" = 401 ] || fail "no token must be 401"
pass "no token: 401"
[ "$(http_code -H "Authorization: Bearer ${WRITE_TOKEN}x" "$API/api/v1/ledgers")" = 401 ] || fail "tampered token must be 401"
pass "tampered token: 401"
[ "$(http_code -H "Authorization: Bearer $READ_TOKEN" "$API/api/v1/ledgers")" = 200 ] || fail "ledger.read must read"
pass "ledger.read can GET: 200"

new_uuid() { cat /proc/sys/kernel/random/uuid; }
A="$(new_uuid)"
B="$(new_uuid)"
account() { printf '{"id":"%s","ledger":840,"code":1,"name":"smoke %s"}' "$1" "$2"; }
post() { # <token> <path> <json>
  curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    -d "$3" "$API$2"
}
[ "$(post "$READ_TOKEN" /api/v1/accounts "$(account "$A" a)")" = 403 ] || fail "ledger.read must not write"
pass "ledger.read cannot POST: 403"
[ "$(post "$WRITE_TOKEN" /api/v1/accounts "$(account "$A" a)")" = 201 ] || fail "create account A"
[ "$(post "$WRITE_TOKEN" /api/v1/accounts "$(account "$B" b)")" = 201 ] || fail "create account B"
TRANSFER="$(printf '{"id":"%s","debitAccountId":"%s","creditAccountId":"%s","amount":"1050","ledger":840,"code":1}' "$(new_uuid)" "$A" "$B")"
[ "$(post "$WRITE_TOKEN" /api/v1/transfers "$TRANSFER")" = 201 ] || fail "create transfer"
pass "ledger.write can POST: 201"

# ── Prometheus scrapes the service ──────────────────────────────────────
prom_value() { curl -fsS --get "$PROM/api/v1/query" --data-urlencode "query=$1" | jq -r '.data.result[0].value[1] // empty'; }
retry 120 "Prometheus scrapes ledger-service" bash -c "$(declare -f prom_value); PROM='$PROM'; [ \"\$(prom_value 'up{job=\"ledger-service\"}')\" = 1 ]"
retry 120 "ledger_transfers_total{result=created} is exported" \
  bash -c "$(declare -f prom_value); PROM='$PROM'; [ -n \"\$(prom_value 'ledger_transfers_total{result=\"created\"}')\" ]"
retry 60 "ledger_outbox_lag_seconds is exported" \
  bash -c "$(declare -f prom_value); PROM='$PROM'; [ -n \"\$(prom_value 'ledger_outbox_lag_seconds')\" ]"
retry 60 "http_server_requests latency buckets are exported" \
  bash -c "$(declare -f prom_value); PROM='$PROM'; [ -n \"\$(prom_value 'http_server_requests_seconds_bucket{uri=\"/api/v1/transfers\"}')\" ]"

# ── Grafana ─────────────────────────────────────────────────────────────
retry 90 "Grafana is healthy" bash -c "curl -fsS '$GRAFANA/api/health' | jq -e '.database == \"ok\"'"
curl -fsS -u "$GRAFANA_AUTH" "$GRAFANA/api/dashboards/uid/ledger-core" | jq -e '.dashboard.panels | length >= 10' >/dev/null \
  || fail "dashboard ledger-core is not provisioned"
pass "dashboard ledger-core is provisioned"
for uid in prometheus tempo; do
  curl -fsS -u "$GRAFANA_AUTH" "$GRAFANA/api/datasources/uid/$uid/health" | jq -e '.status == "OK"' >/dev/null \
    || fail "datasource $uid is not healthy"
  pass "datasource $uid is healthy"
done

# ── Traces and OTLP metrics ─────────────────────────────────────────────
traces() {
  curl -fsS -u "$GRAFANA_AUTH" --get "$GRAFANA/api/datasources/proxy/uid/tempo/api/search" \
    --data-urlencode 'q={ resource.service.name = "ledger-service" }' --data-urlencode 'limit=5' | jq -e '.traces | length > 0'
}
retry 120 "traces from ledger-service arrive in Tempo" traces
retry 120 "OTLP metrics reach the collector" bash -c "docker compose logs otel-collector 2>&1 | grep -q 'Metrics'"

# ── Kafka hardening ─────────────────────────────────────────────────────
retry 60 "dead-letter topic exists" bash -c \
  "docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list | grep -qx 'ledger.activity-projector.dlt.v1'"

# ── Logs carry trace ids ────────────────────────────────────────────────
if [ -n "${LEDGER_LOG:-}" ]; then
  grep -Eq '\[ledger-service,[0-9a-f]{32},[0-9a-f]{16}\]' "$LEDGER_LOG" || fail "no log line with a trace id in $LEDGER_LOG"
  pass "log lines carry trace and span ids"
fi

echo "All platform checks passed."
