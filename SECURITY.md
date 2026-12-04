# Security

## Two modes

`ledger-core` is a portfolio project that holds no real money and no real personal data.

- **Default profile (phase 1):** the API has no authentication. Anyone who can reach port 8080
  can create accounts and transfers. Use it on a developer machine and in CI, bound to
  localhost.
- **Profile `secure` (phase 2):** the API is an OAuth2 resource server. Start it with
  `--spring.profiles.active=secure` (or `config.springProfiles=secure` in the Helm chart) and
  set `LEDGER_JWT_ISSUER_URI` (and `LEDGER_JWT_AUDIENCE`, default `ledger-api`).
  - `GET /api/**` needs scope `ledger.read`, `POST /api/**` needs `ledger.write`.
  - Tokens must be signed by the issuer, unexpired, and carry the audience.
  - 401 without a valid token, 403 without the scope. Everything outside `/api`, health,
    info, Prometheus and the API docs is denied.
  - Tests cover 401, 403 and success per scope; CI also runs real tokens from Keycloak
    against a running service (`ops/smoke-test.sh`).

Still planned before any public deployment: per-client rate limits and audit logging of
every write. The dashboard has no login yet, so it works against the default profile only.

## Local demo credentials (not secrets)

The optional compose stacks and the Keycloak realm in `ops/keycloak/ledger-realm.json` use
fixed, obviously local-only values so they work out of the box: Keycloak admin
`local-only-keycloak`, Grafana admin `local-only-grafana`, demo client secrets
`local-only-demo-secret` (scopes `ledger.read` and `ledger.write`) and
`local-only-readonly-secret` (`ledger.read` only), and the kind PostgreSQL password. All ports are
bound to 127.0.0.1. They protect nothing: never reuse them anywhere reachable by others, and
generate new client secrets (Keycloak admin console, or a different realm export) for any
shared environment. Override the compose ones with `KEYCLOAK_ADMIN_PASSWORD` and
`GRAFANA_ADMIN_PASSWORD` in `.env`.

## What is already in place

- Input validation on every request, batch size limits and request size limits.
- CORS restricted to the configured web origin.
- Actuator limited to health, info and Prometheus metrics. These stay anonymous so probes and
  scrapers need no token: keep them off the public network (cluster-internal Service, no
  ingress route to `/actuator`).
- No secrets in the repository; configuration comes from environment variables, and the Helm
  chart reads database credentials from an existing Secret. The container runs as a numeric
  non-root user with a read-only root filesystem and no capabilities.
- Terraform: S3 reports bucket private, versioned, encrypted, TLS-only; IAM role limited to
  `reports/*` in that bucket; the code carries no credentials (LocalStack uses the dummy
  values `test`/`test`; a real account uses the standard AWS environment).
- The transfer history is append-only, enforced in the database.

## Reporting

Please report a vulnerability through GitHub's private vulnerability reporting on this
repository rather than in a public issue.
