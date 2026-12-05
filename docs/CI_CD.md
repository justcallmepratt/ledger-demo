# CI/CD and pull-request tooling

Every PR into `main` is checked, scanned, labelled and summarised automatically. All
workflows live in [`.github/workflows/`](../.github/workflows/). Jobs that need code
(`backend/pom.xml`, `web/package.json`, `backend/Dockerfile`) skip cleanly while it is
absent, so docs-only PRs stay green.

## Workflows

| Workflow | Trigger | What it does | Permissions |
|---|---|---|---|
| [`ci.yml`](../.github/workflows/ci.yml) | PR, push to `main` | `changes` path filter, then Backend: `mvn verify` (tests, coverage gates, integration tests must run) and Web: lint, test, build, each only when its area changed (always on `main`). Uploads JUnit, JaCoCo and Vitest-summary artifacts. The `CI passed` job aggregates the result | `contents: read` |
| [`pr-checks.yml`](../.github/workflows/pr-checks.yml) | PR | Conventional-commit title, path labels ([`labeler.yml`](../.github/labeler.yml)), size label, dependency review (fails on high severity), gitleaks secret scan, Markdown link check ([`lychee.toml`](../.github/lychee.toml)), workflow lint (actionlint with shellcheck, yamllint) | read; `pull-requests: write` only for the two label jobs |
| [`codeql.yml`](../.github/workflows/codeql.yml) | PR, push to `main`, Mondays 08:00 UTC | CodeQL for `java-kotlin`, `javascript-typescript`, `actions` (build mode none) | `security-events: write` |
| [`test-report.yml`](../.github/workflows/test-report.yml) | after `CI` completes | Posts JUnit results and the JaCoCo and Vitest coverage summaries on the PR | per job, write on checks and PR comments |
| [`summary.yml`](../.github/workflows/summary.yml) | PR; after CI, PR checks, CodeQL | Job summaries: changed areas, and the result of every check on the commit | read-only |
| [`scorecard.yml`](../.github/workflows/scorecard.yml) | Tuesdays 07:17 UTC, push to `main`, branch protection changes | OpenSSF Scorecard; SARIF goes to the Security tab and the result is published for a badge | `security-events`, `id-token: write` (this job only) |
| [`dependabot-auto-merge.yml`](../.github/workflows/dependabot-auto-merge.yml) | PR by Dependabot | Patch and minor: `gh pr merge --auto --squash`, so GitHub merges only after required checks pass. Major: comment and `major-update` label, no merge | `contents`, `pull-requests: write` |
| [`stale.yml`](../.github/workflows/stale.yml) | daily | Warns after 60 idle days, closes after 7 more. Dependabot, security and release PRs are exempt | `issues`, `pull-requests: write` |
| [`release.yml`](../.github/workflows/release.yml) | push to `main` | release-please: keeps a `chore: release x.y.z` PR open; merging it updates `CHANGELOG.md`, tags `vX.Y.Z` and creates the GitHub Release, then calls `docker-build.yml` | `contents`, `pull-requests`, `issues: write` |
| [`docker-build.yml`](../.github/workflows/docker-build.yml) | release (from `release.yml`), manual, PRs touching `backend/` | Builds `backend/Dockerfile`; pushes `ghcr.io/<owner>/ledger-demo/backend:<version>` and `latest` **only for release tags**. PR builds never push | `packages: write` |

Every workflow pins actions to a full commit SHA with a version comment (the `# vX.Y.Z`
suffix is what Dependabot updates), sets `timeout-minutes` on every job, has a concurrency
group, and declares the least `permissions` per job. Review of the pipeline and the
reasons behind these choices: [CI_CD_REVIEW.md](CI_CD_REVIEW.md).

### Path filters and the `CI passed` check

`ci.yml` runs a `changes` job (path filter) first. A PR that touches only `docs/` skips the
Backend and Web jobs; a PR that touches `web/` skips the backend. Skipped jobs do not
block, and the `CI passed` job always runs and fails only when a job it needs failed or
was cancelled. Branch protection requires that one name, so adding or renaming a CI job
never needs a settings change: add the job to `needs` of `ci-ok` instead. Pushes to `main`
always build everything, and a run on `main` is never cancelled by a newer push.

### Dependabot rules

[`dependabot.yml`](../.github/dependabot.yml) groups updates (`actions`, `spring-boot`,
`next-react`, `minor-and-patch`, `compose-images`), waits 3 days (7 for images) before
proposing a minor or patch, and 90 days before proposing a new major, which is the
"new majors wait about three months" rule in [AGENTS.md](../AGENTS.md). Major bumps of
`postgres` and `apache/kafka` are ignored entirely: they are deliberate migrations.
Patch and minor PRs auto-merge once required checks pass; majors never do.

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
  - `CI passed` (the aggregate of Backend and Web, and of any job added to `ci.yml` later)
  - `PR title (conventional commits)`
  - `Dependency review`
  - `Secret scan (gitleaks)`
  - `Docs links`
  - `Workflow lint`
  - `Analyze (java-kotlin)`
  - `Analyze (javascript-typescript)`
  - `Analyze (actions)`
  Do not list `Backend — Java 21 (Corretto) / Maven` or `Web — Node 24 / pnpm` any more:
  they are skipped when their area is untouched, and `CI passed` already covers them.
- Require conversation resolution before merging.
- Require linear history (optional; matches squash-only merging).
- Block force pushes and deletions.
- Solo-maintainer caveat: GitHub does not count an author's own approval, so with one
  required review Prat cannot merge his own PRs unless admins may bypass. Either leave
  "Do not allow bypassing the above settings" off, or drop the approval requirement until
  a second reviewer exists (the required checks still gate every merge).

Do not require `Label by path`, `PR size label`, `Detect changed areas`, the reporting jobs
or `Build backend image`: they are skipped for Dependabot and fork PRs or only run on some
paths. A required check that is skipped counts as passing, but a path-filtered *workflow*
that never starts leaves its check "expected" forever, which is why `CI passed` lives in
a workflow that always runs.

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
- Optional: **Settings > Rules > Rulesets**: turn on *Require code scanning results*
  (CodeQL) in place of the three `Analyze` checks, and *Require a merge queue* later (the
  workflows then need a `merge_group` trigger, see [CI_CD_REVIEW.md](CI_CD_REVIEW.md)).
- First release: the manifest starts at `0.0.0`, so the first `feat` becomes `v0.1.0`
  (the G4 gate in [PROJECT_PLAN.md](PROJECT_PLAN.md)).

## Run the same checks locally

```bash
cd backend && mvn -B verify
cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build
actionlint && yamllint -c .yamllint.yml .github   # workflow lint (same as the `Workflow lint` job)
```
