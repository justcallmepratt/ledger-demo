# Changelog

## 1.0.0 (2026-12-05)


### Features

* Angular ledger dashboard ([cc10d26](https://github.com/justcallmepratt/ledger-demo/commit/cc10d26608b57178466885bd3153eeb7e40b7025))
* **api:** REST controllers, DTO validation and RFC 9457 problem mapping ([f2edeea](https://github.com/justcallmepratt/ledger-demo/commit/f2edeeac199d75ae6001883230e8c5db0b0e18d2))
* **app:** AccountService, TransferService with linked chains, cursors, event factory ([f747518](https://github.com/justcallmepratt/ledger-demo/commit/f747518c793c43c0f185e40b59ec5c16055c3122))
* **config:** application.yml, dev seeder, security, CORS and headers ([69c8340](https://github.com/justcallmepratt/ledger-demo/commit/69c8340eae35da67cae958f5523a4883371987a7))
* **db:** Flyway V1 schema with append-only transfers ([2642533](https://github.com/justcallmepratt/ledger-demo/commit/264253354139c5e9559feee86dc3669f016a9d8a))
* **domain:** ledger-domain model, pure TransferEngine, unit and property tests ([a73ca6c](https://github.com/justcallmepratt/ledger-demo/commit/a73ca6c401a7532bbaa8011f99c866403a2d4932))
* **events:** outbox publisher, activity projector and SSE stream ([851be1a](https://github.com/justcallmepratt/ledger-demo/commit/851be1a060c520c4bf8b9553d77b162880e8965b))
* **jobs:** pending expiry and reconciliation jobs, GET /reconciliation, gauge ([ff0faaa](https://github.com/justcallmepratt/ledger-demo/commit/ff0faaafb9f67a2fcf53b6525891a4bcc34303f8))
* ledger service (domain, API, outbox, jobs) ([f83f273](https://github.com/justcallmepratt/ledger-demo/commit/f83f27351151cc3e57cbac75869e53a5e25c8923))
* **persistence:** JdbcClient repositories for accounts, transfers, history, outbox, activity ([d86270f](https://github.com/justcallmepratt/ledger-demo/commit/d86270f3d7a66f5cc16aadc501761d2e92974444))
* **web:** BigInt money and time utilities with property tests ([820222f](https://github.com/justcallmepratt/ledger-demo/commit/820222f18af42c12098adc5834d731dc09ff743e))
* **web:** dashboard, account detail, live activity, 404 and app shell ([7781939](https://github.com/justcallmepratt/ledger-demo/commit/77819398ccce97ed53e50cc566b1af03a11c2a30))
* **web:** design tokens, HUD styles, live activity feed and shared components ([15c00e6](https://github.com/justcallmepratt/ledger-demo/commit/15c00e6aac5a8f935fc6fe59e4eee0a681f0382b))
* **web:** next.js amber terminal dashboard, UX features and public Vercel demo ([#25](https://github.com/justcallmepratt/ledger-demo/issues/25)) ([9ca2440](https://github.com/justcallmepratt/ledger-demo/commit/9ca24406774dbbb875618a5c7de6e71c9370f576))
* **web:** transfer form with stable idempotency key and pending transfer actions ([9fe4d4f](https://github.com/justcallmepratt/ledger-demo/commit/9fe4d4f7910aeb41ae56602d09eff1705ef94e81))
* **web:** typed API clients, problem+json interceptor and result-code messages ([9fb4b81](https://github.com/justcallmepratt/ledger-demo/commit/9fb4b81feb3ed14905f1c51feaeb43eb5c3916e8))


### Bug fixes

* **perf:** crypto-backed randomness in k6, pin actions and k6 version ([3e1eaf1](https://github.com/justcallmepratt/ledger-demo/commit/3e1eaf16b754090c539f89b09af3854c2db0c115))
* **perf:** escape selectors spliced into evaluated code ([#26](https://github.com/justcallmepratt/ledger-demo/issues/26)) ([f07b0fa](https://github.com/justcallmepratt/ledger-demo/commit/f07b0fadc1aee0044ca6701cdf886c7617e52b4b))
* **web:** tolerate Chrome profile cleanup race in the interaction script ([5d17885](https://github.com/justcallmepratt/ledger-demo/commit/5d17885b83464b23e1587065b90414448af405e2))


### Performance

* A/B phase order input; docs rows in README and PROJECT_PLAN ([99d2c13](https://github.com/justcallmepratt/ledger-demo/commit/99d2c134fb110067ce87d4ec49f5a34912b93994))
* **app:** answer single-transfer replays without locks, drop duplicate SELECT ([ec95996](https://github.com/justcallmepratt/ledger-demo/commit/ec95996b3d1f32606b00178f00c40d5fb686c5de))
* **app:** write all touched account counters in one statement ([c2d9cdc](https://github.com/justcallmepratt/ledger-demo/commit/c2d9cdc8e8a9abf833f53ae9d67c00fca54d0118))
* capture EXPLAIN ANALYZE, table/index health and print digests in the job log ([37fa9e7](https://github.com/justcallmepratt/ledger-demo/commit/37fa9e76c85052704dbd1210123c384a83761b17))
* interleaved A/B job (base, cand, cand, base on one runner) ([197a612](https://github.com/justcallmepratt/ledger-demo/commit/197a612983c1ef5193b006ba92a1e08e7482cf60))
* k6 load test, Perf workflow and run tooling ([b71f99a](https://github.com/justcallmepratt/ledger-demo/commit/b71f99ae2dbde9474650ad2233be53f899e5d193))
* k6 load tests, p95 baseline and tuning ([0676b5c](https://github.com/justcallmepratt/ledger-demo/commit/0676b5c36660c82556e902333780b5c557d2d79c))
* show the job summary in the log too ([01fccf7](https://github.com/justcallmepratt/ledger-demo/commit/01fccf74a5fa3eb2aead963d18e31794a464ff77))
* **web:** Lighthouse CI, budgets and p95 interaction metrics ([05fc3d1](https://github.com/justcallmepratt/ledger-demo/commit/05fc3d11bd9dea636611de763a5bb82c86d0cb16))
* **web:** mock API, Lighthouse CI runner and CDP interaction metrics ([05e2ddc](https://github.com/justcallmepratt/ledger-demo/commit/05e2ddcdcd5e0348bf07a081c80d8c66c0a6b4dd))
* **web:** remove the page-wide layout shift (footer, loading states, ticker) ([21e224c](https://github.com/justcallmepratt/ledger-demo/commit/21e224c5047002ba736a9db51d52213717c4b53a))


### Documentation

* add BRD and tech stack, link from README ([7b7a31c](https://github.com/justcallmepratt/ledger-demo/commit/7b7a31c34aacdc0832cd646fe51b34c199344768))
* add CI/CD guide with workflow list and branch-protection settings ([5e10a0e](https://github.com/justcallmepratt/ledger-demo/commit/5e10a0e6a06145313a2ca6d735b6574cb256875c))
* add CI/CD review and update required checks ([0251d4d](https://github.com/justcallmepratt/ledger-demo/commit/0251d4d91c2eec05099845ee02491ee00445b0ca))
* add MVP definition and business plan, link from README ([45fd936](https://github.com/justcallmepratt/ledger-demo/commit/45fd9367641a65f07de58813298c82b806b2270f))
* add PR template, issue forms, CODEOWNERS and CONTRIBUTING ([f89fc83](https://github.com/justcallmepratt/ledger-demo/commit/f89fc8383768a7ace3d183ceb498e00a51b5637d))
* align tech stack with industry research ([01fb16e](https://github.com/justcallmepratt/ledger-demo/commit/01fb16e0f4a4ef81a780e22f419af9c8a242e4fa))
* align tech stack with industry research ([c65e028](https://github.com/justcallmepratt/ledger-demo/commit/c65e0280cbd8f89cc3244005b1649bdc7e6d8944))
* architecture, API contract and agent rules ([069db64](https://github.com/justcallmepratt/ledger-demo/commit/069db64840ad6bc41437f439b3b12f618e2fa38b))
* backend README and API/architecture clarifications ([8e952ea](https://github.com/justcallmepratt/ledger-demo/commit/8e952eaac178234b16cad2d104c900fd76afe5c6))
* **decisions:** defer deployment to phase 2 (ADR 0008) ([#24](https://github.com/justcallmepratt/ledger-demo/issues/24)) ([e6cd67b](https://github.com/justcallmepratt/ledger-demo/commit/e6cd67b302fcbd881be7c15826ee71ca85b684e9))
* hybrid waterfall/scrum project plan with sprints and gates ([9566c27](https://github.com/justcallmepratt/ledger-demo/commit/9566c27626f328a36f05323af8bfc7b1b61fac88))
* note solo-maintainer review caveat in CI/CD guide ([d805126](https://github.com/justcallmepratt/ledger-demo/commit/d8051261dac2b9e2e703829568342b02d4d49bea))
* PERFORMANCE.md (method, results, DBA review, SLO targets) ([e6f82e1](https://github.com/justcallmepratt/ledger-demo/commit/e6f82e1034f276139acfdc2344d5f61d554e067c))
* pin Spring Boot 4.1.2 ([6b873b3](https://github.com/justcallmepratt/ledger-demo/commit/6b873b3a323c9651dbb2eaf1001949a49773f845))
* require ECC skills and reviewer agents for coding work ([c370f74](https://github.com/justcallmepratt/ledger-demo/commit/c370f7477ddbcd5a4286d2f933379b97d983f30b))
* rewrite README to the project baseline ([#27](https://github.com/justcallmepratt/ledger-demo/issues/27)) ([433d062](https://github.com/justcallmepratt/ledger-demo/commit/433d0625397d4f0196ed1965f8fde614a4d263a6))
* sprint 1-2 log entry ([b4d02ca](https://github.com/justcallmepratt/ledger-demo/commit/b4d02caf7ddcad0bd9549ff6a103152fda7f0d55))
* **web:** note CI runner measurements ([00e49e7](https://github.com/justcallmepratt/ledger-demo/commit/00e49e79217dc695e3475f98b257052355338689))
* **web:** PERFORMANCE.md with method, results, hypotheses and budgets ([206294a](https://github.com/justcallmepratt/ledger-demo/commit/206294a458be659937ab5dc28414fd37664e5e16))
* **web:** README, page layout fix and app tsconfig excludes test helpers ([15dd84c](https://github.com/justcallmepratt/ledger-demo/commit/15dd84c7c1480eabf2edb7128326472da49b98f1))
