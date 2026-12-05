# 8. Defer deployment to phase 2

- Status: accepted
- Date: 2026-12-04

## Context

The engineering baseline asks every project for a staging and a production deploy on day
one, with a health check and a smoke test after each release.

`ledger-core` v1 was scoped as local only (BRD section 5 and NFR-4). It has no
authentication and no rate limiting: both are phase-2 requirements (BR-11), and
[SECURITY.md](../../SECURITY.md) binds the API to localhost for that reason. Putting the
unauthenticated transfer API on a public host, even with fake money, would expose an open
write endpoint to the internet. The repo also has no `backend/Dockerfile` yet, and Flyway
runs on application startup instead of as a separate migration step. Both would have to
change before a deploy.

## Decision

v1 is not deployed. Deployment moves to phase 2 and happens after OAuth2/JWT
authentication and per-client rate limits are in place.

Until then:

- `make deploy` and `make migrate` stay as TODO targets that fail on purpose, so the
  pipeline cannot look green without a real release step.
- `make smoke` is run against the local Docker Compose stack
  (`BASE_URL=http://localhost:8080`), which covers the baseline's health check without a
  hosted environment.
- Gate G3 performance evidence (k6 p95, p99 and throughput against NFR-3) is collected on a
  developer laptop, as the BRD already states.

## Consequences

- Delivery Plan item B.3 (staging and production deploy) moves to phase 2. B.4 (SLO and
  alert) is defined in v1 but only alerts once there is a deployed environment to measure.
- No hosting cost and no public attack surface in v1.
- Reviewers cannot try a live demo; the README's clone-and-run path (under 10 minutes) is
  the way to see it working.
- Before the first deploy in phase 2: add a hardened `backend/Dockerfile` (pinned base
  image, non-root user, exec-form `CMD`), move Flyway to a one-off `make migrate`, choose
  the target platform, then replace the `deploy` TODO.
