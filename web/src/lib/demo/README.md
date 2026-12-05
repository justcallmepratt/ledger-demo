# In-browser demo backend

The public demo has no server: the real API has no authentication, so it is never deployed
publicly (see docs/decisions/0008-defer-deployment-to-phase-2.md and
0010-public-frontend-demo-on-vercel.md). This folder gives each
visitor a private ledger in their own browser tab. It implements the REST and SSE
contract in `docs/API.md`, so every screen works without code changes.

| File | What it does |
|---|---|
| `ledger-engine.ts` | A pure, TigerBeetle-style double-entry engine ported from the backend's `TransferEngine` and `TransferService`. It covers the validation order and result codes, pending/post/void (partial and `"0"` = full), expiry, linked chains (all-or-nothing, `linked_event_failed`, `linked_event_chain_open`), idempotency, balance history, keyset cursors and reconciliation. Money is `bigint` minor units only. |
| `seed.ts` | A deterministic 30-day history for a fictional marketplace, plus the `Marketplace` flows that the live simulation reuses. |
| `runtime.ts` | The per-tab state. It seeds lazily, saves to `localStorage` (`ledger.demo.v1`) and falls back to memory if storage is unavailable or full. It also holds the activity hub and the background simulation. |
| `demo-fetch.ts` | `demoFetch(input, init)`: answers `/api/v1/...` with real `Response` objects, including RFC 9457 `application/problem+json` errors, after 40–120 ms of simulated latency. Other URLs go to the real `fetch`. It also serves `GET /activity/stream` as a streamed `text/event-stream`. |
| `demo-event-source.ts` | `DemoEventSource`: an `EventSource` look-alike that emits `activity` events. It fits `ActivityFeed`'s `makeSource` dependency. |
| `index.ts` | Exports `DEMO_MODE`, `demoFetch`, `DemoEventSource`, `resetDemo` and `installDemo`. |

## The scenario

**Northwind Market** is a cross-border craft marketplace. It is invented, and so are its
bank (Harborline Bank), its card processor (Tessellate Payments), all 31 buyers, the 12
merchants and the staff. No name refers to a real person or brand.

- **Ledgers:** USD 840, EUR 978, GBP 826 and INR 356 at scale 2; JPY 392 at scale 0.
- **Chart of accounts (account `code`), one set per ledger:**
  - 1010 operating cash, 1110 card settlement clearing, 1310 chargeback reserve, 1510 FX conversion position
  - 3010 founders' capital, 4010 platform fee revenue, 6010 payroll expense
  - 2010 customer wallets, 2110 merchant payables, 2210 refunds clearing
- **Flags:** wallets, payables and fee revenue use `debitsMustNotExceedCredits`. Cash and
  payroll use `creditsMustNotExceedDebits`. Most operational accounts keep `history`. One
  churned buyer's wallet is `closed`.
- **Flows (transfer `code`):**
  - 101 card top-ups
  - 201 wallet purchases, linked with the 202 fee of 2.9 % + a fixed amount. Cross-currency purchases add FX legs through the FX positions.
  - 203 guest card checkouts as 7-day pending holds. Most are posted (a few partially), some are voided, some expire, and the newest are still pending.
  - 301 weekly merchant payouts, 401 refunds, 701 chargebacks
  - 501 buyer FX conversions, 502 weekly treasury FX
  - 601 daily processor settlement, 801 month-end payroll, 901 opening capital, 902 a wallet cash-out
  - A few purchases are rejected with `exceeds_credits` because the buyer lacked funds. As in the real API, rejections store nothing.
- **Exchange rates are fixed and illustrative**, not market data: 1 USD = 0.92 EUR = 0.79 GBP
  = 150 JPY = 84 INR, with a 1 % markup on conversions.
- **Timing:** timestamps fall in each party's local business hours, using fixed
  November/December UTC offsets. The history ends at the moment of first use. One seed
  produces about 1,400–1,700 transfers in about 10 ms.

While the activity stream is open and the tab is visible, a background simulation adds a
purchase, top-up, card authorisation, capture/void, refund or payout every 2–5 s. Every
event goes through the engine, so the books stay balanced (check `GET /reconciliation`).
The simulation pauses when the tab is hidden and stops when the stream is closed.

## Toggling

Build or run with `NEXT_PUBLIC_LEDGER_DEMO=1` to enable demo mode (`DEMO_MODE` is inlined
at build time). Install it once on the client, before the first API call:

```ts
import { DEMO_MODE, installDemo } from '@/lib/demo';
if (DEMO_MODE) installDemo(); // routes fetch('/api/v1/...') and EventSource to the demo
```

`resetDemo()` throws away the visitor's data. The next request seeds a fresh month.

## Differences from the real backend

- Expiry runs lazily, before each request and each simulation step, instead of on a 5 s
  job. The results are the same.
- `account.created` activity items carry `seq: null`, as the backend sends them, even though
  API.md shows a string.
- There is no Kafka/CloudEvents layer. Activity items are produced directly, with a
  ~150 ms delivery lag. Only the fetch-based stream sends the 15 s heartbeat comments.
- A saved demo older than 30 days is re-seeded.
