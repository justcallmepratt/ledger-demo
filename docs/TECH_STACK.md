# Tech Stack: ledger-core

Companion to [BRD.md](BRD.md), [ARCHITECTURE.md](ARCHITECTURE.md) and
[PROJECT_PLAN.md](PROJECT_PLAN.md). Version rule: prefer LTS lines; a new major or
non-LTS release waits about three months before adoption. Versions below name the line;
exact versions are pinned in `pom.xml` and `pnpm-lock.yaml`.

## 1. Stack table

| Layer | Choice | Version policy | Why | Alternatives considered |
|---|---|---|---|---|
| Language / runtime | Java 21 LTS, Amazon Corretto | LTS only; move to the next LTS after about 3 months | Owner's core stack; records, pattern matching and virtual threads; `long` with `Math.addExact` for exact money. Industry-standard (7 of 18 companies confirmed, 11 incl. job signals) | Kotlin (extra language for no gain here); Java 25 LTS (next upgrade target once it is about 3 months old) |
| Framework | Spring Boot 4.1.x (4.1.2 pinned) | Stay one minor behind newest until it is about 3 months old (4.2.0 is not adopted yet) | Industry-standard (6 of 18 companies incl. job signals; 2 confirmed): Actuator, Security, Kafka and validation built in | Quarkus, Micronaut (smaller hiring signal); Go (not the owner's stack) |
| Data store | PostgreSQL 17 | Major line, current minor via the image tag | ACID, row locks (`FOR UPDATE`, `SKIP LOCKED`), `BIGINT`, triggers for immutability. Industry-standard (5 of 18 companies incl. job signals; 2 confirmed, with Flyway at Revolut) | TigerBeetle itself (purpose-built, but the goal is to show the model on a common stack); MySQL |
| Data access | Spring JDBC (`JdbcClient`) and Flyway migrations | Managed by Spring Boot | Explicit, reviewable SQL on the money path; no hidden dirty-checking writes | JPA/Hibernate (hides locking and writes); jOOQ (extra codegen) |
| Messaging / streaming | Apache Kafka 4.1, KRaft mode, Spring for Apache Kafka | 4.1 line; no ZooKeeper | Durable ordered log; the same topics feed later projects. Industry-standard (10 of 18 companies incl. job signals; 8 confirmed); dead-letter topic for the activity projector | RabbitMQ (no replayable log); Redpanda (compatible, but Apache Kafka is the reference) |
| Event format | CloudEvents 1.0, structured JSON; `data` described by JSON Schema 2020-12 in `schemas/`, registered in Apicurio Registry 3.3 | Spec 1.0; schemas versioned `.v1` | Standard envelope with `id` for consumer dedupe; a contract consumers can fetch and CI can enforce. Registry: portfolio choice (Confluent Schema Registry is the more common one, but Apicurio is open source and one small container) | Avro with Confluent Schema Registry; ad-hoc JSON |
| API style | REST, JSON, RFC 9457 problem details, OpenAPI 3 (springdoc), SSE for the live feed | `/api/v1`; breaking changes need `/v2` | Simple for clients; SSE needs no extra infrastructure | GraphQL (not needed for a transactional API); gRPC; WebSocket |
| Frontend | Angular 22.x, TypeScript, SCSS, pnpm | Latest major that is at least 3 months old | Owner's core frontend stack; strict typing; `bigint` for money. Portfolio choice (Angular is only an accepted or desired skill at Morgan Stanley and Citi, job signals) | React (the most-confirmed fintech frontend; used in project 3) |
| AI / ML | None in v1 | n/a | The ledger is deterministic by design. The Kafka topic feeds the fraud-scoring project later | n/a |
| Testing | JUnit 5, jqwik (property tests), AssertJ, Spring Boot test slices, embedded PostgreSQL (`io.zonky.test:embedded-postgres`), embedded Kafka (`spring-kafka-test`, KRaft); web: unit and component tests plus axe | Managed by Spring Boot where possible | Whole suite runs without Docker; property tests prove ledger invariants | H2 (not real PostgreSQL behaviour). Testcontainers for Kafka and PostgreSQL integration tests is a planned option where Docker is available (portfolio choice); the embedded suite stays the default |
| Coverage | JaCoCo gates: 95% instructions on `ledger-domain`, 90% on `ledger-service` | Gates fail the build | Keeps the money path tested | Sonar (more setup than needed) |
| Build and dependencies | Maven 3.9+ multi-module (`ledger-domain`, `ledger-service`); pnpm for web; Dependabot weekly | Pinned exact versions; grouped update PRs | Owner's standard; reproducible; Spring Boot updates grouped | Gradle; npm or yarn |
| CI/CD | GitHub Actions: backend job (JDK 21 Corretto, `mvn -B verify`), web job (Node 22, pnpm lint, test, build), platform-stack job (compose stack, Keycloak, Grafana and registry smoke test), kubernetes job (Helm lint/template, kind install), terraform job (fmt, validate, tflint, plan on LocalStack); read-only token; no deployment | Actions pinned to major tags and updated by Dependabot | Free for public repositories; fails if no integration tests ran or any were skipped | GitLab CI, Jenkins |
| Observability | Spring Boot Actuator, Micrometer Tracing with the OpenTelemetry bridge (OTLP traces and metrics) to an OpenTelemetry Collector 0.159, Tempo 2.10, Prometheus 3.15 and Grafana 12.4 (provisioned dashboard `ops/grafana/ledger.json`); trace ids in log lines | Managed by Spring Boot; images pinned | Prometheus and Grafana are confirmed at 4 finance employers, OpenTelemetry at 1 (see section 7); the dashboard shows request rate, p95 per endpoint, transfer outcomes, outbox lag, reconciliation mismatches and the connection pool | Datadog, Splunk (paid); Jaeger instead of Tempo |
| Local dev | Docker Compose: `postgres:17-alpine`, `apache/kafka:4.1.0`, plus opt-in profiles `observability`, `registry`, `auth` (Keycloak 26.8) and `tools` (Kafka UI); ports bound to 127.0.0.1; database password from `.env`, other stacks use documented local-only placeholders | Image tags pinned | One command for infrastructure; compose fails if the database password is unset | Running PostgreSQL and Kafka natively |
| Auth (phase 2) | Spring Security OAuth2 resource server (JWT) behind the `secure` profile; Keycloak locally with the realm in `ops/keycloak`; scopes `ledger.read` and `ledger.write`, audience `ledger-api` | Keycloak 26.8; profile off by default | Standard for Spring services; no account or licence needed. Portfolio choice (no employer-specific evidence gathered) | Auth0, Cognito (hosted); Spring Authorization Server |
| Packaging and runtime | Multi-stage Dockerfile (Corretto 21, layered jar, non-root); Helm chart in `deploy/helm/ledger-service`; kind for the cluster in CI | Helm 3.22, kind 0.33; chart `apiVersion: v2` | Kubernetes in 12 of 18 employers incl. job signals, Helm in 3 job signals | Plain manifests, Kustomize; a managed cluster (cost) |
| Infrastructure as code | Terraform 1.16 with the AWS provider 6.69.1: ECR, S3 reports bucket, IAM; LocalStack 4.14.0 by default, a real free-tier account with `-var aws=true` | Exact pins; `plan` only in CI, no apply to a real account | Terraform appears in 5 job-posting signals and no confirmed source: a hiring-market skill, not a proven standard. LocalStack is the zero-cost target | CloudFormation/CDK (Capital One's own stack), OpenTofu |
| Deployment target (public demo) | A small container host or the Helm chart on a managed cluster, behind TLS, with managed PostgreSQL and Kafka | Decided at deployment | Public demo only with the `secure` profile and rate limiting in place (rate limiting is still open) | A single VM |

## 2. Architecture sketch

```
   Angular dashboard  ── REST /api/v1 + SSE ──►  ledger-service (Spring Boot)
                                                  │
        api (controllers, problem handler)        │
          └─► TransferService / AccountService    │
                └─► ledger-domain (pure rules)    │
        one DB transaction per linked chain:      │
          lock accounts (ascending id)            │
          → apply rules → insert transfer         │
          → update counters → insert outbox row   │
                                                  ▼
   PostgreSQL 17  ◄── JDBC ──  OutboxPublisher (poll, SKIP LOCKED) ──► Kafka 4.1 (KRaft)
        ▲                                                              ledger.transfers.v1
        │                                                              ledger.accounts.v1
   ActivityProjector (consumer) ◄─────────────────────────────────────────┘
        └─► activity table ─► SSE stream to the dashboard
   PendingExpiryJob (5 s) · ReconciliationJob (5 min) · GET /reconciliation
```

Data flow: a request enters the API, the service locks the touched accounts in id order,
the pure domain rules return new account snapshots or a rejection code, and the service
writes counters, the immutable transfer and an outbox row in one transaction. The
publisher sends outbox rows to Kafka at least once; the projector consumes them to build
the activity table and the SSE feed. Jobs release expired reservations and recompute
balances to prove the books balance.

## 3. Key libraries

- Spring Web MVC: REST controllers.
- Spring JDBC (`JdbcClient`): explicit SQL and `FOR UPDATE` locking.
- Flyway: versioned schema migrations.
- Spring Security: headers, CORS and actuator restrictions; OAuth2 resource server (JWT) with
  the `secure` profile.
- Spring Validation (Jakarta Validation): request validation.
- Spring for Apache Kafka: producer (idempotent, `acks=all`) and consumer.
- springdoc-openapi: OpenAPI at `/v3/api-docs` and Swagger UI.
- Micrometer with the Prometheus registry: metrics. Micrometer Tracing with the OpenTelemetry
  bridge and OTLP exporters (`spring-boot-starter-opentelemetry`): traces and pushed metrics.
- networknt `json-schema-validator` 3.0 (Jackson 3): validates event payloads against `schemas/`.
- JUnit 5, AssertJ and jqwik: unit and property tests.
- `io.zonky.test:embedded-postgres` and `spring-kafka-test`: Docker-free integration tests.
- JaCoCo: coverage gates.
- Angular, RxJS and Angular CLI: dashboard; pnpm for packages.
- Planned in Sprint 3 platform PR: OpenTelemetry (Java agent or Micrometer bridge), Apicurio or Confluent Schema Registry client, Testcontainers, Keycloak (OAuth2 resource server), kind, Helm, Terraform with LocalStack.
- ESLint (angular-eslint) and axe: lint and accessibility checks for the web app.

## 4. Data sources and external APIs

None. `ledger-core` calls no third-party APIs and uses no paid services.

| Source | Free tier / terms | Limits |
|---|---|---|
| Demo data | Generated by the `dev` Spring profile and tests | Fake accounts only; no real personal data |
| GitHub Actions | Free for public repositories | Job timeouts: 20 min backend, 15 min web, 25 min platform stack, 30 min Kubernetes, 15 min Terraform |
| Docker Hub, GHCR and Quay images | Public images (`postgres`, `apache/kafka`, `kafbat/kafka-ui`, `otel/opentelemetry-collector-contrib`, `grafana/tempo`, `prom/prometheus`, `grafana/grafana`, `apicurio/apicurio-registry`, `keycloak/keycloak`, `localstack/localstack` 4.14.0) | Pulls are rate limited for anonymous users |
| AWS | Only if you run Terraform with `-var aws=true`; CI never does | ECR, S3 and IAM at demo volumes cost cents at most and may fall under the free tier, whose terms changed in 2025: check them before applying. Not needed for LocalStack |
| Maven Central and the npm registry | Public | Respect normal rate limits |

## 5. Engineering standards

- Money is integer minor units: `long` in Java, `BIGINT` in SQL, decimal strings in JSON,
  `bigint` in TypeScript. Never `double`, `float`, or `BigDecimal` for stored amounts.
  Overflow-prone arithmetic uses `Math.addExact` and `Math.subtractExact`.
- Time is UTC (`timestamptz`, `Instant`). A `Clock` is injected; business code never calls
  `Instant.now()`.
- Idempotency: client-generated UUIDs for accounts and transfers; same id and same body
  returns the stored result; same id and different body is a 409.
- The ledger is append-only: transfers are never updated or deleted. Corrections are new
  transfers. The database enforces it with a trigger.
- Secrets only in environment variables. `.env.example` and `docker-compose.yml` carry
  names only; the opt-in stacks (Grafana, Keycloak and its realm clients) use obvious
  `local-only-*` placeholders, never real credentials. Kubernetes reads database credentials
  from an existing Secret.
- Tests with every change. Ledger invariants get property tests. Coverage gates: 95%
  (domain) and 90% (service). No skipped tests.
- Conventional commits, one small focused change per branch, one PR per area, never push
  to `main`.
- Public repo hygiene: no email addresses, phone numbers, home addresses or secrets in
  code, docs, test data or commit history.
- Docs and code stay in step: change the contract in the same PR as the code.
- Dependencies pinned; new majors wait about three months.
- Web: follows the owner's design system tokens and WCAG 2.1 AA.

## 6. Local setup

Prerequisites: Java 21 (Amazon Corretto), Maven 3.9+, Node 22, pnpm, Docker.

```bash
cp .env.example .env            # set the two passwords to the same local value
docker compose up -d            # PostgreSQL 17 + Kafka 4.1 (KRaft)

# API on :8080 with demo data
set -a; . ./.env; set +a
cd backend && mvn -pl ledger-service -am spring-boot:run -Dspring-boot.run.profiles=dev

# Dashboard on :4200 (proxies /api to :8080)
cd web && pnpm install && pnpm start

# Tests (no Docker needed: embedded PostgreSQL and Kafka)
cd backend && mvn -B verify
cd web && pnpm lint && pnpm test && pnpm build
```

API docs: <http://localhost:8080/swagger-ui.html>. Kafka topics UI (optional):
`docker compose --profile tools up -d`, then <http://localhost:8081>.

Platform tier (all optional, all local):

```bash
docker compose --profile observability up -d   # Grafana http://localhost:3000, Prometheus :9090
docker compose --profile registry up -d        # Apicurio http://localhost:8082, schemas registered
docker compose --profile auth up -d            # Keycloak http://localhost:8180, realm `ledger`
# secure mode: LEDGER_JWT_ISSUER_URI defaults to the local Keycloak
cd backend && mvn -pl ledger-service -am spring-boot:run -Dspring-boot.run.profiles=secure
ops/smoke-test.sh                              # end-to-end check of the stacks above

docker build -f backend/Dockerfile -t ledger-service:kind .          # image
kind create cluster --name ledger && kind load docker-image ledger-service:kind --name ledger
kubectl apply -f deploy/kind/00-namespace.yaml -f deploy/kind/postgres.yaml -f deploy/kind/kafka.yaml
helm install ledger deploy/helm/ledger-service -n ledger -f deploy/kind/values-kind.yaml

cd infra/terraform && terraform init && terraform plan   # LocalStack on :4566 by default
```

## 7. Platform tier: evidence behind the choices

From the industry stack research (18 finance employers, 2026-11-30). [C] confirmed in a
primary source, [J] job-posting signal only.

| Choice | Industry-standard? |
|---|---|
| Prometheus + Grafana | Industry-standard (4 confirmed: Monzo, Stripe, Nubank, Block; 2 more by job signal) |
| OpenTelemetry | Portfolio choice with some evidence (1 confirmed: Monzo); Jaeger at Block |
| Kubernetes, Helm | Industry-standard (Kubernetes 12 of 18 incl. job signals; Helm [J] at 3) |
| Terraform | Hiring-market skill ([J] at 5, no confirmed source); AWS is the most-confirmed cloud |
| Kafka dead-letter topic, schema registry | Recommended practice for Kafka projects; Apicurio over Confluent is a portfolio choice |
| OAuth2 resource server, Keycloak | Portfolio choice: no company-specific evidence gathered |

## 8. Industry alignment (Nov 2026)

Checked against [INDUSTRY_STACKS.md](INDUSTRY_STACKS.md) (18 finance companies, 51 sources;
evidence tags: confirmed / job-posting signal / unverified). Counts are "of 18 companies,
including job signals" unless the text says confirmed. Each choice in the table above is
tagged "industry-standard (n of 18 companies)" or "portfolio choice".

What changed and why:

- **Schema Registry** (Apicurio or Confluent community, JSON Schema) for `ledger.transfers.v1`
  and `ledger.accounts.v1`, plus a dead-letter topic for the projector. Kafka is the broadest
  streaming signal (10 of 18; 8 confirmed).
- **Platform tier (built in the platform PR):** OpenTelemetry to
  Prometheus + Grafana (Prometheus-style metrics 6 of 18; OpenTelemetry confirmed at 1,
  Monzo); `kind` + Helm chart (Kubernetes 12 of 18); Terraform for one LocalStack or AWS
  free-tier target (5 of 18, job signals only; Capital One itself uses CloudFormation/CDK);
  Keycloak OAuth2 resource server, which is the phase-2 auth already planned.
- **Testcontainers** for Kafka and PostgreSQL integration tests is a planned option where
  Docker is available. The Docker-free embedded suite stays the default.
- **Java 25 LTS** is now named as the next upgrade target instead of "too new".

Unchanged: Flyway, transactional outbox, CloudEvents, k6. Angular and Keycloak are portfolio
choices, not market-standard claims.
