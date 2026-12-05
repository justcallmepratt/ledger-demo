# The one contract between people, CI and the deployment pipeline.
# CI calls these targets and nothing else, so `make verify` on a laptop is the same check
# CI runs. Replace each TODO with your stack's commands. A target left as TODO fails on
# purpose: an unconfigured pipeline must not look green.

SHELL := /bin/bash
.SHELLFLAGS := -euo pipefail -c
.DEFAULT_GOAL := help

IMAGE       ?= app:local
ENV         ?= local
BASE_URL    ?= http://localhost:8080
HEALTH_PATH ?= /actuator/health

.PHONY: help verify verify-backend verify-web build migrate deploy smoke

help: ## List the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-8s %s\n", $$1, $$2}'

verify: verify-backend verify-web ## Lint, type check and test: the commit stage. Keep it under ~10 minutes

verify-backend: ## Backend: unit, slice and integration tests, packaging, JaCoCo gates
	cd backend && mvn -B -ntp verify

verify-web: ## Web: install from the lockfile, lint, test, build
	cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build

build: ## Build the image once. The same image is promoted to every environment
	@test -f backend/Dockerfile || { echo "TODO: no backend/Dockerfile yet; add one (exec-form CMD, non-root, pinned base)"; exit 1; }
	docker build -f backend/Dockerfile --pull --label org.opencontainers.image.revision="$$(git rev-parse HEAD)" -t "$(IMAGE)" backend

migrate: ## One-off admin process: apply pending migrations to ENV (expand/contract only)
	@echo "TODO: Flyway runs on app startup today (spring.flyway); move it to a one-off 'flyway migrate' against $(ENV) before the first deploy"; exit 1

deploy: ## Release IMAGE (a digest) to ENV
	@test -n "$(IMAGE)" || { echo "IMAGE is required"; exit 1; }
	@echo "TODO: no deployment in v1 (docs/decisions/0008-defer-deployment-to-phase-2.md); release $(IMAGE) to $(ENV) in phase 2"; exit 1

smoke: ## After a deploy: the health endpoint answers within about a minute
	curl --fail --silent --show-error --retry 10 --retry-delay 6 --retry-all-errors --max-time 10 "$(BASE_URL)$(HEALTH_PATH)"
