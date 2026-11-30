# Contributing

Thanks for helping. This repo is small and strict about a few things; the rules for
coding agents in [AGENTS.md](AGENTS.md) apply to people too.

## Branches

- Branch from `main`; never push to `main` directly. Everything lands through a pull request.
- Name branches `type/short-description`, e.g. `feat/transfer-expiry`, `fix/outbox-retry`, `docs/api-errors`.
- One small, focused change per branch.

## Commits and PR titles

Use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`.

- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
- Scopes (optional): `backend`, `web`, `docs`, `ci`, `infra`, `deps`.
- Breaking change: `feat(api)!: ...` plus a `BREAKING CHANGE:` footer.
- The subject starts lowercase (`feat: add x`, not `feat: Add x`). The PR title is checked and becomes the squash-merge commit, which drives the
  version bump and `CHANGELOG.md` (see [docs/CI_CD.md](docs/CI_CD.md)).

## Checks to run before pushing

```bash
# backend/: unit, property, slice and integration tests, coverage gates
cd backend && mvn -B verify

# web/
cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build
```

CI also runs CodeQL, a dependency review, a secret scan and a docs link check on every PR.

## Pull requests

- Fill in the PR template: what, why, how tested, performance impact, checklist.
- Add tests with every fix or feature; update `docs/ARCHITECTURE.md` and `docs/API.md` in
  the same PR if behaviour or the contract changes.
- Never commit secrets, email addresses, phone numbers or other personal data. This repo is public.
- Report vulnerabilities privately, see [SECURITY.md](SECURITY.md).
