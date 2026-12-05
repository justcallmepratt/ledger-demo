# 10. Public frontend demo on Vercel with an in-browser ledger

- Status: accepted (amends [0008](0008-defer-deployment-to-phase-2.md))
- Date: 2026-12-04

## Context

[ADR 0008](0008-defer-deployment-to-phase-2.md) keeps v1 off the internet because the
transfer API has no authentication or rate limits. That reasoning still holds for the
backend. But reviewers then have no way to see the dashboard without cloning the repo,
and the dashboard ([ADR 0009](0009-nextjs-dashboard-amber-terminal.md)) is the part most
people look at first.

## Decision

Deploy **only the Next.js dashboard** to Vercel as a public demo. In demo mode
(`NEXT_PUBLIC_LEDGER_DEMO=1`) the dashboard does not call any server. It talks to an
in-browser implementation of the same API contract (`web/src/lib/demo/`):

- A double-entry engine that follows docs/API.md: result codes, pending/post/void,
  linked batches, idempotency, keyset pages, reconciliation.
- A deterministic seed for a fictional cross-border marketplace across USD, EUR, GBP,
  JPY and INR: wallets, merchant payouts, card settlement, fees, refunds, chargebacks,
  FX conversions and card holds. Names are invented and FX rates are illustrative.
- State saved per visitor in `localStorage`, plus a gentle background simulation that
  feeds the live activity stream.

The Java backend, Postgres and Kafka stay undeployed. The 0008 conditions for deploying
them (auth, rate limits, hardened image, separate migrations) are unchanged.

## Consequences

- No public write endpoint and no shared state: each visitor gets their own ledger, and
  nothing they type leaves the browser.
- The demo can drift from the real API. The engine's tests follow docs/API.md; a
  contract test that runs the same cases against the real backend is a follow-up.
- Vercel hosts a static-plus-Next build with no secrets and no server routes for the API.
  The `/api/:path*` rewrite to `LEDGER_API_ORIGIN` is not used in demo mode.
- The demo page states clearly that the money and companies are fictional.
- Delivery Plan B.3 is now split: the frontend demo deploy is done here; the backend
  staging and production deploy stays in phase 2.
