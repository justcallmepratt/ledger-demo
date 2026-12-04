# ledger-core

A double-entry ledger and payments API with a Kafka change feed and an Angular
dashboard. Built with Java 21, Spring Boot, PostgreSQL, Kafka and Angular.

The design follows [TigerBeetle](https://github.com/tigerbeetle/tigerbeetle)'s
accounting model (four balance counters per account, client-chosen ids as idempotency
keys, two-phase transfers, linked transfers that succeed or fail together, balance-limit
flags), re-implemented on PostgreSQL with a transactional outbox to Kafka.

## What it shows

- **Exact money.** Integer minor units end to end: `BIGINT` in SQL, `long` with
  overflow checks in Java, decimal strings in JSON, `BigInt` in the browser.
- **Idempotent writes.** Retrying a transfer with the same id returns the original
  result; the same id with different fields is rejected.
- **Authorise → capture.** Pending transfers reserve funds and can be posted (in full or
  in part), voided, or left to expire.
- **Atomic multi-leg movements.** Linked transfers in a batch all succeed or all fail.
- **Immutable history.** Transfers are append-only, enforced by the database.
- **No lost events.** Every committed transfer produces exactly one outbox row, published
  to Kafka at least once, and the dashboard's live feed is built from that stream.
- **Provably balanced books.** A reconciliation job recomputes every balance from the
  transfer history and checks that debits equal credits per ledger.
- **Safe under concurrency.** Accounts are locked in a fixed order, so heavy parallel
  load ends with exact balances and no deadlocks (tested).

## Layout

| Path | What |
|---|---|
| [`backend/`](backend/) | Maven multi-module: `ledger-domain` (pure rules) and `ledger-service` (Spring Boot API) |
| [`web/`](web/) | Angular dashboard |
| [`schemas/`](schemas/) | JSON Schemas of the Kafka event payloads (registered in Apicurio, validated by the service) |
| [`ops/`](ops/) | Collector, Tempo, Prometheus, Grafana dashboard, Keycloak realm, schema registration, smoke test |
| [`deploy/`](deploy/) | Helm chart and kind manifests; the Dockerfile is `backend/Dockerfile` |
| [`infra/terraform/`](infra/terraform/) | ECR, S3 reports bucket and IAM; LocalStack by default |
| [`docs/BRD.md`](docs/BRD.md) | Business requirements: problem, objectives, scope, requirements, risks |
| [`docs/MVP.md`](docs/MVP.md) | MVP definition: press release, FAQ, hypotheses, scope, exit criteria |
| [`docs/BUSINESS_PLAN.md`](docs/BUSINESS_PLAN.md) | Hypothetical business plan: market, competitors, pricing, projections |
| [`docs/TECH_STACK.md`](docs/TECH_STACK.md) | Stack choices, versions, libraries, standards, local setup |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Delivery plan: phases, gates, sprints |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Design, invariants and decision records |
| [`docs/API.md`](docs/API.md) | HTTP, SSE and Kafka event contract |
| [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) | Load test (k6), p95 baseline, tuning results, DBA review, phase 2 SLOs |
| [`perf/`](perf/) | k6 scenarios and run tooling; the `Perf` workflow runs them |
| [`docs/CI_CD.md`](docs/CI_CD.md) | Workflows, PR tooling, releases and branch-protection settings |

## Run it locally

Prerequisites: Java 21 (Amazon Corretto), Maven 3.9+, Node 22 with pnpm, Docker.

```bash
cp .env.example .env            # then set the two passwords to the same local value
docker compose up -d            # PostgreSQL 17 + Kafka (KRaft)

# API on :8080 with demo data (the profile seeds a few accounts)
set -a; . ./.env; set +a
cd backend && mvn -pl ledger-service -am spring-boot:run -Dspring-boot.run.profiles=dev

# Dashboard on :4200 (proxies /api to :8080)
cd web && pnpm install && pnpm start
```

- API docs: <http://localhost:8080/swagger-ui.html>
- Kafka topics UI (optional): `docker compose --profile tools up -d`, then <http://localhost:8081>

### Platform tier (optional)

```bash
docker compose --profile observability up -d   # Grafana :3000 (dashboard "ledger-core"), Prometheus :9090, Tempo, OTel Collector
docker compose --profile registry up -d        # Apicurio Registry :8082 with the event schemas registered
docker compose --profile auth up -d            # Keycloak :8180, realm "ledger" (scopes ledger.read, ledger.write)

# the same API, now requiring a JWT (see backend/README.md for getting a token)
cd backend && mvn -pl ledger-service -am spring-boot:run -Dspring-boot.run.profiles=secure

ops/smoke-test.sh                               # checks all of the above end to end
```

Kubernetes (kind) and Terraform (LocalStack) quick starts are in
[`docs/TECH_STACK.md`](docs/TECH_STACK.md#6-local-setup). The local-only demo credentials of
these stacks are listed in [SECURITY.md](SECURITY.md).

## Test

```bash
cd backend && mvn -B verify      # unit, property, slice and integration tests + coverage gates
cd web && pnpm lint && pnpm test && pnpm build
```

Integration tests use embedded PostgreSQL and embedded Kafka, so they need no Docker. CI also
runs the platform tier: the compose stacks next to the built jar (`ops/smoke-test.sh`), the Helm
chart on a kind cluster, and Terraform (`fmt`, `validate`, `tflint`, `plan` against LocalStack).

## Status

The default profile is for local use only. The `secure` profile adds OAuth2/JWT with scoped
access; rate limiting and audit logging are still planned before any public deployment (see
[SECURITY.md](SECURITY.md)).

## Credits

The dashboard's visual style is inspired by the Cyberpunk 2077 user interface. It is an
unofficial fan design and is not affiliated with CD PROJEKT RED.
