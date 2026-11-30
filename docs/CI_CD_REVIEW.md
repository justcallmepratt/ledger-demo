# CI/CD review

Audit of the pipeline in [`.github/workflows/`](../.github/workflows/) as of 2026-11-30,
with what was changed and what is left. How the pipeline works today is in
[CI_CD.md](CI_CD.md). Timings are from GitHub Actions runs on this repository.

## Verdict

The pipeline is already good for a demo: least-privilege token, SHA-pinned third-party
actions, safe `workflow_run` reporting, CodeQL, gitleaks, dependency review. A full CI run
takes about 1 to 1.5 minutes (Backend 68 s, Web 29 s in run 46456667719), so raw speed
is not the problem. The gaps are **reliability of the required checks**, **one real
failure nobody had seen**, and **supply-chain hygiene**. Findings are ranked by impact.

## Findings

| # | Impact | Finding | Evidence | Status |
|---|---|---|---|---|
| 1 | High | Release automation fails on every push to `main`: GitHub Actions may not create PRs | Release run 46456660807, "GitHub Actions is not permitted to create or approve pull requests" | Setting for Prat (below) |
| 2 | High | Required checks are fragile: branch protection lists two job names that change whenever a job is renamed, and a path-filtered workflow would leave "expected" checks pending forever | `CI_CD.md` listed 9 names; PR #13 adds 3 more jobs to `ci.yml` | Fixed: single `CI passed` check |
| 3 | Medium | Every PR runs the full Backend and Web build, even docs-only or compose-only ones. Dependabot PRs #8, #9, #10 each paid for a Backend and a Web build that cannot see a `docker-compose.yml` change (embedded PostgreSQL and Kafka are used in tests, so PR #9, postgres 17 to 19, went green without exercising the image) | Runs on the three Dependabot branches | Fixed: path filters. The false confidence in #9 remains: see follow-ups |
| 4 | Medium | Runs on `main` were cancelled by the next push, leaving commits with no complete result | CI runs 46456616562, 46456511794, 46456403157 (cancelled, main) | Fixed: only PR runs are cancelled |
| 5 | Medium | Actions are pinned by major tag, not SHA, for GitHub-owned actions (`checkout`, `upload-artifact`, `codeql-action`, ...). Tags can move; OpenSSF Scorecard counts them | 23 floating references across 8 workflows | Fixed in `pr-checks`, `codeql`, `stale`, `test-report`, `ci` (new steps). `ci.yml` and `docker-build.yml` existing steps are being pinned by the platform and perf PRs |
| 6 | Medium | No supply-chain scoring, no workflow linting | none existed | Fixed: `scorecard.yml`, `Workflow lint` job |
| 7 | Medium | Dependabot has no cooldown and no rule for the 3-month major rule in `AGENTS.md`; the compose job already proposed PostgreSQL 19 (PR #9) and Kafka 4.3.1 (PR #10) | Open PRs #9, #10 | Fixed: cooldowns, majors of `postgres` and `apache/kafka` ignored, images grouped |
| 8 | Low | Workflow-wide write token in `dependabot-auto-merge.yml` (job needs it, the workflow does not) | file header | Fixed: `permissions: {}` plus job-level grant |
| 9 | Low | Checkouts persist the token in `.git/config` where nothing pushes | `pr-checks`, `codeql` | Fixed: `persist-credentials: false` |
| 10 | Low | PR #13 turns on `push` for `platform/**` while keeping `pull_request`: each commit runs CI twice (runs 46456880701 and 46456898622, about 3 min each, 5 jobs) | Run history | Note for #13: drop the `push` branch trigger |

Already fine and left alone: caching (`setup-java` Maven cache, pnpm store cache, Buildx
`type=gha`; Install takes 3 s and the Maven step is test time, not downloads), `timeout-minutes` on
every job, PR-title lint (it correctly failed PR #14), the safe `workflow_run` reporting design, concurrency
groups, and CodeQL (java 2m12s, in parallel with CI).

## What changed in this PR

- `ci.yml`: `changes` path-filter job; Backend and Web run only for their area (always on
  `main`); `CI passed` aggregator (`if: always()`, fails on failure or cancel, accepts skips);
  the `event-file` artifact moved to the `changes` job so reporting works for web-only PRs;
  `cancel-in-progress` only for PRs. Expected effect: a docs-only or compose-only PR drops from 2
  builds (about 1.6 runner-minutes) to none, and a web-only PR skips the 68 s backend build.
- `pr-checks.yml`: `Workflow lint` (actionlint with shellcheck, yamllint).
- `scorecard.yml`: weekly OpenSSF Scorecard, results in the Security tab.
- `dependabot.yml`: 3-day cooldown (7 for images), 90 days for majors, `postgres` and
  `apache/kafka` majors ignored, conventional prefixes, `compose-images` group.
- All first-party actions pinned to SHAs in the files above; job-level permissions in
  auto-merge; `persist-credentials: false`.

## Settings for Prat (not changeable from files)

1. **Actions > General > Allow GitHub Actions to create and approve pull requests**: on. Fixes finding 1.
2. **Branch protection / ruleset for `main`**: require `CI passed`, `PR title (conventional commits)`,
   `Dependency review`, `Secret scan (gitleaks)`, `Docs links`, `Workflow lint` and the three `Analyze`
   checks; drop the two old job names. Exact spelling is in [CI_CD.md](CI_CD.md).
3. Allow auto-merge, delete head branches, Dependency graph on, Dependabot alerts on (already listed there).
4. Optional: *Require code scanning results* in the ruleset; a README badge for the Scorecard.

## Follow-ups (not done, with reasons)

- **SBOM and build provenance for the release image.** Needs `docker-build.yml`, which the
  platform PR (#13) is changing. After it merges, in the `build` job add
  `permissions: id-token: write, attestations: write`, set `provenance: mode=max` and `sbom: true`
  on `docker/build-push-action`, and add `actions/attest-build-provenance` (pinned) with the
  pushed digest, only when `push == 'true'`. All free for public repositories.
- **Add the new `ci.yml` jobs from #13** (`platform-stack`, `kubernetes`, `terraform`) to the `needs` list
  of `ci-ok`, and give them a `changes` filter (infra paths) so the roughly 2 minute kind and stack jobs
  do not run on web-only PRs. Do this in whichever PR merges second.
- **Compose image smoke test.** `platform-stack` in #13 starts the real PostgreSQL and Kafka images; once
  merged, Dependabot image PRs get meaningful signal. Until then, review #9 and #10 by hand.
- **Merge queue**: add `merge_group:` to the `on:` of `ci.yml`, `pr-checks.yml`, `codeql.yml` and enable the
  queue. Not worth it with one maintainer.
- **`step-security/harden-runner` in audit mode** and `zizmor` for deeper workflow security: marginal gain
  here, the workflows have no untrusted-input steps beyond the reviewed ones.
- **Deploy previews (free).** The artifact is a GHCR image plus `docker-compose.yml`; there is nothing to
  preview. If wanted, the Angular app in `web/` can use Vercel's Git integration for per-PR preview URLs,
  pointing at a mocked or local API.
- **Pin by digest for container images** used in `docker run` steps once #13 lands; Dependabot's docker
  ecosystem can also track `Dockerfile` bases.
