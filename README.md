# ledger-core

Double-entry ledger and payments API (Java, Postgres, Kafka) with a 1990s amber terminal dashboard.

[![CI](https://github.com/justcallmepratt/ledger-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/justcallmepratt/ledger-demo/actions/workflows/ci.yml)
[![CodeQL](https://github.com/justcallmepratt/ledger-demo/actions/workflows/codeql.yml/badge.svg)](https://github.com/justcallmepratt/ledger-demo/actions/workflows/codeql.yml)
<!-- TODO(licence): no licence chosen yet. Add a LICENSE file, then a licence badge here. -->

**Live demo: <https://ledger-core-demo.vercel.app>**

![The ledger-core dashboard: reconciliation balanced across five ledgers, a live activity feed and the ticker tape](docs/images/dashboard.jpg)

> **Fintech notice.** No real money moves anywhere. The live demo runs a simulated copy of the
> API inside your browser, seeded with a fictional marketplace ("Northwind Market"): every
> company, person and amount is synthetic, and FX rates are illustrative. Nothing you type
> leaves your browser. When you run it locally, the data is whatever you create. This is an
> educational portfolio project, not financial advice, and it executes no trades or payments.

## Contents

- [What and why](#what-and-why)
- [Quick start](#quick-start)
- [Architecture](#architecture)
- [Key decisions](#key-decisions)
- [Tech stack](#tech-stack)
- [Run it locally](#run-it-locally)
- [Testing and quality](#testing-and-quality)
- [Performance](#performance)
- [Data sources and terms](#data-sources-and-terms)
- [Where to look](#where-to-look)
- [Limitations, what I learned, what's next](#limitations-what-i-learned-whats-next)
- [Licence](#licence)

## What and why

ledger-core records money movements the way a payments company has to: every transfer debits
one account and credits another by the same exact integer amount, retries are safe, holds can be
captured or released, multi-leg payments succeed or fail together, and a reconciliation job proves
the books balance. It follows [TigerBeetle](https://github.com/tigerbeetle/tigerbeetle)'s
accounting model, rebuilt on PostgreSQL with a transactional outbox to Kafka, so the dashboard's
live feed comes from committed events rather than guesses.

**Status: MVP, phase 1.** The API, events, jobs and dashboard are done and tested. Only the
dashboard is deployed (with an in-browser simulated API); the backend runs locally only until
authentication and rate limiting land in phase 2. Load-test evidence after a reconciliation
check (gate G3) is still to come.

## Quick start

Needs Docker, Java 21+, Maven 3.9+ and `jq`. From the repo root:

```bash
cp .env.example .env    # set POSTGRES_PASSWORD and LEDGER_DB_PASSWORD to the same local value
docker compose up -d    # PostgreSQL 17 + Kafka 4.1 (KRaft)
set -a; . ./.env; set +a
(cd backend && mvn -q -pl ledger-service -am install -DskipTests \
  && mvn -q -pl ledger-service spring-boot:run -Dspring-boot.run.profiles=dev) &
until curl -fs localhost:8080/actuator/health >/dev/null; do sleep 2; done
```

Open two USD accounts, move $10.50 from Alice to Bob, then read both balances:

```bash
API=http://localhost:8080/api/v1
ALICE=11111111-1111-4111-8111-111111111111
BOB=22222222-2222-4222-8222-222222222222
for a in "$ALICE Alice wallet" "$BOB Bob wallet"; do set -- $a
  curl -s -X POST $API/accounts -H 'Content-Type: application/json' \
    -d "{\"id\":\"$1\",\"ledger\":840,\"code\":1,\"name\":\"$2 $3\"}" >/dev/null; done
curl -s -X POST $API/transfers -H 'Content-Type: application/json' \
  -d "{\"id\":\"33333333-3333-4333-8333-333333333333\",\"debitAccountId\":\"$ALICE\",\"creditAccountId\":\"$BOB\",\"amount\":\"1050\",\"ledger\":840,\"code\":1}" >/dev/null
for a in $ALICE $BOB; do curl -s $API/accounts/$a | jq -c '{name, debitsPosted, creditsPosted}'; done
```

Expected output (amounts are integer cents):

```text
{"name":"Alice wallet","debitsPosted":"1050","creditsPosted":"0"}
{"name":"Bob wallet","debitsPosted":"0","creditsPosted":"1050"}
```

Run the transfer again with the same id and nothing changes: that is the idempotency guarantee.
`curl -s $API/reconciliation | jq .balanced` prints `true`.

## Architecture

```mermaid
flowchart LR
  subgraph Local["Local (real API, your data)"]
    W[Next.js dashboard] -- "REST /api/v1" --> A[ledger-service<br/>Spring Boot]
    A -- "SQL, one transaction" --> P[(PostgreSQL<br/>accounts, transfers, outbox)]
    A -- "outbox publisher" --> K[[Kafka]]
    K -- "activity projector" --> A
    A -- "SSE /activity/stream" --> W
  end
  subgraph Demo["Public demo (simulated, fictional data)"]
    V[Same dashboard on Vercel] -- "same API contract" --> B[In-browser demo ledger<br/>web/src/lib/demo]
    B --> L[(localStorage)]
  end
```

The rules live in a framework-free domain module (`ledger-domain`); the service adds persistence,
the outbox, jobs and HTTP. Accounts are locked in a fixed order so concurrent transfers cannot
deadlock. The deep dive (components, invariants, concurrency, events, jobs) is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the HTTP, SSE and Kafka contract is in
[docs/API.md](docs/API.md).

## Key decisions

- **No public backend in v1**: the API has no authentication yet, so it stays local until phase 2.
  [ADR 0008](docs/decisions/0008-defer-deployment-to-phase-2.md)
- **Next.js dashboard with an original amber-terminal look**, accessible (WCAG AA, reduced motion,
  no colour-only status). [ADR 0009](docs/decisions/0009-nextjs-dashboard-amber-terminal.md)
- **Public demo with an in-browser ledger** that implements the same contract, so anyone can try it
  with no public write endpoint. [ADR 0010](docs/decisions/0010-public-frontend-demo-on-vercel.md)

Earlier design decisions are recorded in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#decisions-adrs).

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Language | Java 21 (LTS), Amazon Corretto | Exact `long` arithmetic with overflow checks; the team's core stack |
| Framework | Spring Boot 4.2 | Mature REST, validation, scheduling and Actuator health |
| Database | PostgreSQL 17 + Flyway | Row locks, `BIGINT` money and an append-only trigger for immutable history |
| Events | Apache Kafka 4.1 (KRaft), CloudEvents | Transactional outbox gives at-least-once events with no lost writes |
| Web | Next.js 16, React 19, TypeScript 6 | App Router, strict types, `BigInt` money in the browser |
| Runtime | Node 24 (LTS), pnpm 10 | LTS line per the project baseline |
| Demo hosting | Vercel | Static-plus-Next deploy with no server-side API |

Full versions and libraries: [docs/TECH_STACK.md](docs/TECH_STACK.md).

## Run it locally

Prerequisites: Java 21+ (Corretto), Maven 3.9+, Node 24 with pnpm, Docker. Copy
[`.env.example`](.env.example) to `.env` and fill it in; never commit `.env`.

```bash
docker compose up -d                       # PostgreSQL + Kafka
# API on :8080 with demo data: see Quick start
cd web && pnpm install && pnpm dev         # dashboard on :4200, proxies /api to :8080
```

- API docs: <http://localhost:8080/swagger-ui.html>
- Kafka topics UI (optional): `docker compose --profile tools up -d`, then <http://localhost:8081>
- Dashboard without a backend: `NEXT_PUBLIC_LEDGER_DEMO=1 pnpm dev` uses the in-browser demo ledger.

The `make` contract CI uses:

| Command | What it does today |
|---|---|
| `make verify` | Backend tests and coverage gates, then web install, lint, test and build |
| `make build` | Builds the backend image (fails with a TODO until `backend/Dockerfile` exists) |
| `make migrate` | TODO: Flyway runs on app start for now |
| `make deploy` | TODO: no backend deploy in v1 (ADR 0008) |
| `make smoke BASE_URL=http://localhost:8080` | Checks the health endpoint answers |

## Testing and quality

```bash
make verify            # or separately:
cd backend && mvn -B verify                     # unit, property, slice and integration tests + JaCoCo gates
cd web && pnpm lint && pnpm test && pnpm build  # ESLint + tsc, Vitest (with axe), production build
```

- **Backend:** property tests for double entry, limits and idempotent replay; integration tests
  for linked chains, two-phase transfers and concurrent load. They use embedded PostgreSQL and
  Kafka, so they need no Docker.
- **Web:** 508 Vitest tests, including money parsing, every screen's states, axe accessibility
  checks and the demo ledger engine (money stays conserved across random operations).
- **CI** ([docs/CI_CD.md](docs/CI_CD.md)): build and test, CodeQL, gitleaks secret scan,
  dependency review, OpenSSF Scorecard, Conventional Commit PR titles, Lighthouse CI and k6 perf
  workflows.

## Performance

k6 against the API on a 4 vCPU GitHub runner, about 460 requests per second in total, 0 % errors.
p95 and p99 in milliseconds after tuning (two rounds each):

| Scenario | Rate | p95 | p99 |
|---|---:|---|---|
| Single transfers | 150 req/s | 17.6, 18.2 | 66, 60 |
| Hot account | 60 req/s | 21.2, 20.8 | 90, 88 |
| Linked batches | 15 req/s (113 transfers/s) | 46.5, 50.4 | 96, 97 |
| Reads | 120 req/s | 4.5, 5.1 | 14, 13 |

Targets for phase 2: `POST /transfers` p95 < 25 ms at 150/s, p99 < 150 ms everywhere, errors
< 0.1 %. Runner noise is large, so read the method and caveats in
[docs/PERFORMANCE.md](docs/PERFORMANCE.md). The dashboard has Lighthouse CI budgets in
[web/PERFORMANCE.md](web/PERFORMANCE.md); they are being re-baselined after the Next.js rewrite.

## Data sources and terms

ledger-core uses no external data providers. Local data is whatever you create (the `dev`
profile seeds a few demo accounts). The public demo's data is generated in the browser from a
fixed seed (see [web/src/lib/demo/README.md](web/src/lib/demo/README.md)): fictional names,
illustrative FX rates, no real institutions. TigerBeetle is credited as prior art only and does
not endorse this project. Fonts: IBM Plex Mono and VT323 (SIL Open Font License), self-hosted.

## Where to look

| Feature | Source |
|---|---|
| Transfer rules and result codes | [`TransferEngine.java`](backend/ledger-domain/src/main/java/dev/justcallmepratt/ledger/rules/TransferEngine.java), [`BalanceRules.java`](backend/ledger-domain/src/main/java/dev/justcallmepratt/ledger/rules/BalanceRules.java) |
| REST API | [`TransferController.java`](backend/ledger-service/src/main/java/dev/justcallmepratt/ledger/api/TransferController.java) and the other controllers in `api/` |
| Transactional outbox to Kafka | [`OutboxPublisher.java`](backend/ledger-service/src/main/java/dev/justcallmepratt/ledger/events/OutboxPublisher.java) |
| Live activity feed (SSE) | [`ActivityProjector.java`](backend/ledger-service/src/main/java/dev/justcallmepratt/ledger/events/ActivityProjector.java) |
| Reconciliation | [`ReconciliationService.java`](backend/ledger-service/src/main/java/dev/justcallmepratt/ledger/app/ReconciliationService.java) |
| Pending expiry | [`PendingExpiryJob.java`](backend/ledger-service/src/main/java/dev/justcallmepratt/ledger/jobs/PendingExpiryJob.java) |
| Schema and immutability trigger | [`V1__ledger_schema.sql`](backend/ledger-service/src/main/resources/db/migration/V1__ledger_schema.sql) |
| Dashboard shell (ticker, command line, mode indicator) | [`web/src/components/`](web/src/components/) |
| Transfer form and basket job log | [`web/src/features/transfers/`](web/src/features/transfers/) |
| In-browser demo ledger | [`web/src/lib/demo/`](web/src/lib/demo/) |
| Load tests | [`perf/k6/`](perf/k6/) |

## Limitations, what I learned, what's next

**Limitations.** No authentication or rate limiting, so the backend is local only. Single
region, single database. No backend container image yet. The public demo can drift from the
real API until a shared contract test exists.

**What I learned.** Idempotency is mostly about what you compare on a retry, not the retry
itself. Lock ordering removes deadlocks without serialising everything. On shared CI runners,
performance noise can be larger than the gains you are measuring, so every change needs A/B
rounds. Accessible retro UI is possible if effects stay off the data.

**What's next.** End-to-end run against compose and a reconciliation check after a load test
(gate G3), a contract test between the demo ledger and the real API, a hardened Dockerfile and
health/smoke checks, then OAuth2 and rate limiting before a public backend. The sprint plan is in
[docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md).

## Licence

TODO: no licence has been chosen yet, so all rights are reserved by default. The fonts keep
their own SIL Open Font License.
