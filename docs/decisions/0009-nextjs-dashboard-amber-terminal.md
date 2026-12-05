# 9. Next.js dashboard with an amber trading-terminal look

- Status: accepted
- Date: 2026-12-04
- Supersedes: the "Angular 22" frontend row in docs/TECH_STACK.md and the Neo Militarism look
  for this project's dashboard

## Context

The dashboard in `web/` was an Angular 22 app styled after the owner's personal site (a Neo
Militarism HUD). The owner wants the ledger to have its own identity: a nostalgic 1990s
computer screen. Three directions were researched (green-screen teller terminal, a Windows
3.x/95-style window desktop, an amber trading terminal) and the amber trading terminal was
chosen, plus a dot-matrix receipt when money posts. The owner also asked for the dashboard to
be built on Next.js, the framework of their personal site, instead of Angular.

Angular had been a deliberate portfolio choice (it is the owner's day-job frontend and Morgan
Stanley lists it as desired). React/Next.js is the more widely confirmed fintech frontend in
docs/INDUSTRY_STACKS.md, and the owner already runs Next.js 16 in production elsewhere, so
there is a working pattern to copy.

## Decision

- `web/` is rewritten as a Next.js 16 App Router app (React 19, TypeScript strict, pnpm),
  pinned to the same versions as the owner's other Next.js apps. Every screen is a client
  component; there is no server-side data access. Next.js proxies `/api/*` to the backend
  (`LEDGER_API_ORIGIN`, default `http://127.0.0.1:8080`) as `ng serve` did, and the dev and
  start servers keep port 4200 so the backend's CORS default does not change.
- The API contract, money handling (BigInt minor units), result-code messages and the SSE feed
  logic are carried over unchanged in behaviour, with their tests.
- The look is an amber-on-black trading terminal: panes with title bars, a ticker tape of live
  activity (with a pause key), a reconciliation status light in the header, a fixed message
  line instead of toasts, an F-key style status bar made of ordinary links (no key capture, so
  browser shortcuts still work) and a dot-matrix receipt for posted transfers. Fonts: IBM Plex
  Mono for data, VT323 for headings (both OFL, self-hosted).
- Accessibility rules from the shared baseline still hold: WCAG 2.1 AA contrast (asserted in
  `src/app/theme.test.ts`), axe checks in component tests, status shown by glyph and word as
  well as colour, `prefers-reduced-motion` stops the ticker, receipt animation and CRT
  texture, and the CRT texture never covers tables, fields or figures.
- Tooling: ESLint 9 with `eslint-config-next` (ESLint 10 breaks its React plugins today),
  Vitest with Testing Library and jsdom. `make verify-web` and the CI job are unchanged
  (`pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build`).

## Consequences

- Angular-specific docs and configs are gone; BRD FR-17 now refers to "the dashboard".
- The web performance baseline in `web/PERFORMANCE.md` was taken on the Angular build and must
  be re-measured; `perf/thresholds.cjs` keeps its limits until then. The perf harness now
  runs `next start` behind the mock API, which compresses responses like a CDN would.
- `@lhci/cli`, the k6 suite and the backend are untouched.
- The design exception (1990s look instead of the design bible) is recorded on the project's
  Tech Stack page in Notion.
