# CI/CD and pull-request tooling

Every PR into `main` is checked, scanned, labelled and summarised automatically. All
workflows live in [`.github/workflows/`](../.github/workflows/). Jobs that need code
(`backend/pom.xml`, `web/package.json`, `backend/Dockerfile`) skip cleanly while it is
absent, so docs-only PRs stay green.

## Workflows

| Workflow | Trigger | What it does | Permissions |
|---|---|---|---|
| [`ci.yml`](../.github/workflows/ci.yml) | PR, push to `main` | Backend: `mvn verify` (tests, coverage gates, integration tests must run). Web: lint, test, build. Uploads JUnit, JaCoCo and Vitest-summary artifacts on every run | `contents: read` |
| [`pr-checks.yml`](../.github/workflows/pr-checks.yml) | PR | Conventional-commit title, path labels ([`labeler.yml`](../.github/labeler.yml)), size label, dependency review (fails on high severity), gitleaks secret scan, Markdown link check ([`lychee.toml`](../.github/lychee.toml)) | read; `pull-requests: write` only for the two label jobs |
| [`codeql.yml`](../.github/workflows/codeql.yml) | PR, push to `main`, Mondays 08:00 UTC | CodeQL for `java-kotlin`, `javascript-typescript`, `actions` (build mode none) | `security-events: write` |
| [`test-report.yml`](../.github/workflows/test-report.yml) | after `CI` completes | Posts JUnit results and the JaCoCo and Vitest coverage summaries on the PR | per job, write on checks and PR comments |
| [`summary.yml`](../.github/workflows/summary.yml) | PR; after CI, PR checks, CodeQL | Job summaries: changed areas, and the result of every check on the commit | read-only |
| [`dependabot-auto-merge.yml`](../.github/workflows/dependabot-auto-merge.yml) | PR by Dependabot | Patch and minor: `gh pr merge --auto --squash`, so GitHub merges only after required checks pass. Major: comment and `major-update` label, no merge | `contents`, `pull-requests: write` |
| [`stale.yml`](../.github/workflows/stale.yml) | daily | Warns after 60 idle days, closes after 7 more. Dependabot, security and release PRs are exempt | `issues`, `pull-requests: write` |
| [`release.yml`](../.github/workflows/release.yml) | push to `main` | release-please: keeps a `chore: release x.y.z` PR open; merging it updates `CHANGELOG.md`, tags `vX.Y.Z` and creates the GitHub Release, then calls `docker-build.yml` | `contents`, `pull-requests`, `issues: write` |
| [`docker-build.yml`](../.github/workflows/docker-build.yml) | release (from `release.yml`), manual, PRs touching `backend/` | Builds `backend/Dockerfile`; pushes `ghcr.io/<owner>/ledger-demo/backend:<version>` and `latest` **only for release tags**. PR builds never push | `packages: write` |

Every workflow pins third-party actions to a full commit SHA with a version comment, and
GitHub-owned `actions/*` to a released major and has a concurrency group. Dependabot keeps the pins current.

### How coverage reporting stays safe

`ci.yml` runs on `pull_request` with a read-only token and uploads reports as artifacts.
`test-report.yml` is a separate `workflow_run` workflow that downloads them and comments.
It never checks out or runs PR code (no `pull_request_target` checkout), and it treats
the artifacts as untrusted data. Because `workflow_run` workflows only run from the
default branch, the report comments appear after this PR is merged.

The web coverage comment needs Vitest to emit `web/coverage/coverage-summary.json`
(coverage reporter `json-summary`). The JaCoCo report must be generated at
`target/site/jacoco*/jacoco.xml` in each module (the default for `jacoco:report`).

### Commit and release flow

PRs are squash-merged with the PR title as the commit message, so the title must be a
conventional commit (`feat(backend): ...`). release-please reads those commits: `feat`
bumps the minor version, `fix` the patch, `!` or `BREAKING CHANGE:` the next breaking
level (minor while below 1.0). The release PR lists the changelog; merge it to release.

## Settings for Prat to enable

These cannot be set from the repository files. All are under **Settings** on GitHub.

**Branch protection for `main`** (Settings > Branches > Add rule, or a ruleset)

- Require a pull request before merging; require 1 approval (CODEOWNERS applies).
- Dismiss stale pull request approvals when new commits are pushed.
- Require review from Code Owners.
- Require status checks to pass before merging, and require branches to be up to date.
  Add these checks, spelled exactly as the job names:
  - `Backend — Java 21 (Corretto) / Maven`
  - `Web — Node 22 / pnpm`
  - `PR title (conventional commits)`
  - `Dependency review`
  - `Secret scan (gitleaks)`
  - `Docs links`
  - `Analyze (java-kotlin)`
  - `Analyze (javascript-typescript)`
  - `Analyze (actions)`
- Require conversation resolution before merging.
- Require linear history (optional; matches squash-only merging).
- Block force pushes and deletions.
- Solo-maintainer caveat: GitHub does not count an author's own approval, so with one
  required review Prat cannot merge his own PRs unless admins may bypass. Either leave
  "Do not allow bypassing the above settings" off, or drop the approval requirement until
  a second reviewer exists (the required checks still gate every merge).

Do not require `Label by path`, `PR size label`, the reporting jobs or `Build backend
image`: they are skipped for Dependabot and fork PRs or only run on some paths.
A skipped required check counts as passing, but listing path-filtered ones can block PRs.

**Other settings**

- General > Pull Requests: allow squash merging only, default message "Pull request title";
  enable **Allow auto-merge** and **Automatically delete head branches**.
- Actions > General > Workflow permissions: read repository contents by default, and tick
  **Allow GitHub Actions to create and approve pull requests** (release-please needs it).
- Code security: enable **Dependency graph** (Settings > Code security; the `Dependency review`
  job warns and skips while it is off, and fails PRs that add high-severity vulnerabilities once it is on), Dependabot alerts and private vulnerability
  reporting. Leave CodeQL "default setup" **off**: `codeql.yml` is the advanced setup and
  the two conflict.
- Optional: add a fine-grained token as secret `RELEASE_PLEASE_TOKEN` (contents and pull
  requests write). PRs opened with the default token do not trigger CI, so without it the
  release PR shows no checks; with it they run normally.
- First release: the manifest starts at `0.0.0`, so the first `feat` becomes `v0.1.0`
  (the G4 gate in [PROJECT_PLAN.md](PROJECT_PLAN.md)).

## Run the same checks locally

```bash
cd backend && mvn -B verify
cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build
pipx run actionlint-py && yamllint -c .yamllint.yml .github   # workflow lint
```
