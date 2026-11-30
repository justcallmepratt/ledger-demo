<!-- PR title must follow Conventional Commits, e.g. `feat(backend): add transfer expiry job`. -->

## What

<!-- One or two sentences: what does this change do? -->

## Why

<!-- The problem or requirement behind it. Link the issue, ADR or doc section. -->

Closes #

## How it was tested

<!-- Commands run and results, e.g. `mvn -B verify`, `pnpm lint && pnpm test && pnpm build`. -->

## Performance impact

<!-- Hot paths touched? Extra queries, locks, allocations, bundle size? Say "none" if none. -->

## Checklist

- [ ] The PR title follows Conventional Commits and the change is one small, focused unit
- [ ] Tests added or updated (property tests for ledger invariants)
- [ ] Docs updated (`docs/ARCHITECTURE.md` / `docs/API.md` if behaviour or contract changed)
- [ ] No secrets, emails, phone numbers or other personal data in code, docs, fixtures or commits
- [ ] Money stays in integer minor units; no floating point
- [ ] CI is green (build, tests, coverage gates, code scanning)
