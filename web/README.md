# ledger-web

The dashboard for the `ledger-core` double-entry ledger: a 1990s amber trading terminal
(ADR [0009](../docs/decisions/0009-nextjs-dashboard-amber-terminal.md)). It talks to the HTTP and
SSE contract in [docs/API.md](../docs/API.md) and holds no data of its own.

- Next.js 16 App Router, React 19, TypeScript strict (`noUncheckedIndexedAccess`), pnpm
- Every screen is a client component; Next.js proxies `/api/*` to the backend
  (`LEDGER_API_ORIGIN`, default `http://127.0.0.1:8080`)
- Tests: Vitest + Testing Library on jsdom, axe for accessibility; lint: ESLint with `eslint-config-next`, then `tsc`

## Run

```bash
pnpm install
pnpm dev             # http://localhost:4200, proxies /api to :8080
pnpm lint            # ESLint, then tsc --noEmit
pnpm test            # Vitest, once
pnpm build           # production build
pnpm start           # serve the production build on :4200
```

Start the backend first (see the root README). The dev and start servers use port 4200 so the
backend's default CORS origin (`LEDGER_WEB_ORIGIN`) still matches.

## Screens

| Route                | Screen                                                                     |
| -------------------- | -------------------------------------------------------------------------- |
| `/`                  | Accounts grid with keyset paging, reconciliation pane, new-account dialog  |
| `/accounts/[id]`     | Account header and counters, transfer history, balance history             |
| `/transfers/new`     | Order ticket: single, pending (reserve), post or void, and a linked basket |
| `/transfers/pending` | Pending blotter with expiry countdowns, post and void                      |
| `/activity`          | Full activity log from the live SSE feed                                   |

Every page shares the frame in `src/components/AppShell.tsx`: the menu and reconciliation light
on top, the ticker tape, the message line (notices) and the F-key status bar at the bottom, and
the dot-matrix receipt that prints when money posts.

## Layout

```
src/app/            routes (page.tsx files), layout, globals.css (theme), theme.test.ts
src/features/       one folder per screen, with its tests
src/components/     the frame and shared pieces (Pane, StatusTag, Money, Ticker, Receipt, ...)
src/lib/            API client and models, money, time, ids, the live feed, providers, usePager
src/test/           fixtures (mockFetch), renderApp, axe helper, FakeEventSource
perf/               Lighthouse CI and interaction metrics against a deterministic mock API
```

## Rules

- **Money** is a minor-unit integer string from the API and a `bigint` in the browser
  (`src/lib/money.ts`). Never `Number`, `parseFloat` or floating point.
- **Idempotency:** accounts and transfers get a client UUID. A retry after a network or 5xx
  failure reuses it; a new request gets a new one.
- **Status** is always a glyph and a word as well as a colour: ● posted / balanced (cyan),
  ◆ pending (amber), ○ voided or expired (muted), ✕ rejected or mismatch (reverse video).
- **Effects** (CRT texture, ticker scroll, receipt print, cursor blink) run only under
  `prefers-reduced-motion: no-preference`, never cover tables, fields or figures, and switch
  off under `prefers-contrast: more`, forced colours or the "Screen effect" toggle. The ticker
  pauses on hover, on focus and with its Pause key.
- **Contrast:** every text and border colour pair is asserted in `src/app/theme.test.ts`.

## Look

Amber `#FFB000` and paper `#F4E9D4` on near-black `#110B02`, cyan `#5FD3E6` for good states,
coral `#FF7B6B` for bad ones. IBM Plex Mono for data (tabular figures), VT323 for headings, both
SIL Open Font License, self-hosted with `@fontsource`. The look is an original take on the era;
it copies no specific product.
