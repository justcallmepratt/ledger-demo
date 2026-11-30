# Industry Stacks: What Finance Employers Run (and What Prat's Projects Should Mirror)

Research date: 2026-11-30. Scope: 18 companies (JPMorgan Chase, Goldman Sachs, Morgan Stanley, Capital One, Bank of America, Citi, Wells Fargo, Stripe, PayPal, Block/Cash App, Robinhood, Coinbase, Nubank, Revolut, Monzo, Nasdaq, LSEG, CME).

## 0. How to read this (evidence rules)

Every claim is tagged:

- **[C]** = confirmed in a primary or near-primary source (company blog, conference talk, official release/case study). Source number in brackets, e.g. [C S1].
- **[J]** = job-posting signal only. Real, but postings list wish-lists, vary by team, and many were removed (dates noted in Sources). Never treat as proof a company standardises on it.
- **[U]** = unverified. I looked and found nothing, or the source was blocked. Absence of evidence here is NOT evidence of absence.

Important caveats:

1. **Many sources are old.** Several confirmed items are 2017-2022 (Nubank 2017/2019, Monzo 2023, Robinhood 2021, JPM Kafka 2019, Morgan Stanley Kafka 2019). Banks rarely publish engineering internals; the 2024-2026 evidence is mostly job postings. Dates are given in Sources.
2. **Thin coverage:** Bank of America, Wells Fargo, Block (recent), Nasdaq and CME internals, Goldman cloud/Kafka, and Revolut messaging had no primary stack evidence. Some pages were blocked or errored (GitHub, SlideShare, Revolut/Wells careers pages, robinhood.com); those were not retried.
3. I did not verify JPMorgan "Athena" or Goldman "Legend" internals beyond what is cited below. Legend is confirmed as open-sourced (2020) with its own "Legend-PURE" language [C S16]; I did not read the repo source.
4. Version statements about Java 25 LTS, Spring Boot 4.1 and Angular 22 in section 4 come from my background knowledge, not from this research. Prat should verify them against his own "new majors wait ~3 months" rule.

## 1. Matrix: company x layer

Legend: [C]/[J]/[U] as above. Blank/`-` = nothing found.

| Company | Backend | Frontend / Mobile | Data stores | Streaming / messaging | API style | Cloud / orchestration | IaC / CI / Observability | Data / ML / AI |
|---|---|---|---|---|---|---|---|---|
| **JPMorgan Chase** | Java + Spring Boot, Python [J S23] | React preferred [J S23] | Oracle, Postgres, Cassandra [J S23]; Cassandra + CockroachDB, Oracle, Postgres [J S24] | Kafka at scale: ~400 apps, 102 clusters, 13k topics on Confluent 5.2.2, SASL/TLS multi-tenant [C S10] (2019) | REST microservices [J S23] | Hybrid: private DCs, colo, hyperscalers; mainframe for payments; workload-by-workload cloud choice [C S17] (Jan 2025). AWS Glue/Athena/S3 [J S23]; Kubernetes [J S24] | Terraform [J S23] | Python/PySpark/Kafka roles [J]; AI pilots started in cloud [C S17] |
| **Goldman Sachs** | Java + Spring Boot APIs, Flink/Spark-based transformation framework [C S25] (undated, (c)2026 page); Java/Python/C++ growing as Slang declines [C S26] (2020) | React + TypeScript for web UIs [C S25] | - | Flink/Spark [C S25]; Kafka [U] | Spring Boot APIs [C S25] | "Moving toward AWS and APIs" for SecDB [C S26] (2020); Legend hosted on FINOS public cloud [C S16] | Legend source control on GitLab [C S16] | Legend open-source data modelling platform, own Legend-PURE language (2020) [C S16, S4] |
| **Morgan Stanley** | Java 8+, Spring/Spring Boot required [J S19] | Angular or React; Angular "desired" [J S19] | Relational, unnamed [J S19] | Confluent Kafka "lynchpin" (2019) [C S40]; Kafka Streams liquidity-management calc engine with state stores, Saga patterns (2023) [C S41]; IBM MQ + Confluent admin roles [J] | Microservices [C S41] | Azure named as example [J S19] | DevOps/SRE desired, no tools named [J S19] | Fraud/lending analytics on Kafka [C S40] |
| **Capital One** | Java (Spring app sample) on Lambda [C S6]; Java, Scala, Python, Go, Node, TS listed [J S18] | JS/TS frameworks [J S18] | RDBMS + NoSQL (Cassandra, MongoDB) [J S39]; RDS/DynamoDB in title of a posting [J] | Kafka named in many posting titles [J S18]; Flink/Kafka/Spark in data-engineer roles [J S39] | Sync + async APIs [J S18]; GraphQL + Apollo Federation supergraph for data marketplace (Jan 2026) [C S49] | All-in AWS; last data centre closed 2021; 2,000+ apps in AWS; serverless-first [C S6] (2023). Docker + Kubernetes [J S18] | CloudFormation via SAM, AWS CDK, CodeDeploy [C S6] (not Terraform in that source) | Snowflake [J S39]; multi-agent AI on open-weight models, NVIDIA Triton/TensorRT-LLM (Jul 2025) [C S51] |
| **Bank of America** | Python, Bash on platform teams [J S22] | - | PostgreSQL, Redis, ClickHouse [J S22] | - | - | On-prem Red Hat OpenShift/Kubernetes/Helm, RHEL [J S22] | Splunk, Dynatrace, Prometheus, Grafana [J S22] | LangChain / OpenAI-compatible APIs "desired" for AI platform role [J S22] |
| **Citi** | Java + Spring Boot (and Spring Reactive) microservices [J S20, S45]; Kotlin a plus [J S20]; Go on platform roles [J] | Angular or React [J S20] | Oracle/SQL [J S20] | Kafka (RabbitMQ acceptable) [J S20] | REST microservices [J S45] | AWS/Azure/GCP; GCP preferred; Kubernetes, Docker, Helm [J S20, S45]; GKE/EKS, ArgoCD/Flux [J S46] | Terraform [J S45, S46]; Jenkins [J S20] | - |
| **Wells Fargo** | Java Spring Boot, RESTful APIs [J S21] | - | - | Kafka in title but body describes IBM MQ [J S21] | REST [J S21] | Hybrid AWS/Azure/GCP; Kubernetes/OCP [J S21] | Terraform + Ansible, GitOps; Prometheus, Grafana, ELK [J S21] | - |
| **Stripe** | Ruby (15M+ lines, Sorbet) plus new backends in Java; Go for infra [C S5] (2022); JVM monorepo "Zoolander", Bazel Java/Scala rules, moved most JVM services to JDK 17, next Java 21/25 [C S35] (May 2026) | TypeScript frontend [C S5] | MongoDB-based in-house DocDB: 5M+ QPS, 2,000+ shards, Go proxies [C S37] (2024) | Kafka: shard oplogs streamed to Kafka then S3 [C S37] | - | AWS (managed Prometheus) [C S36] | Amazon Managed Prometheus + Grafana, ~300M metrics, replaced third-party vendor (Nov 2024) [C S36] | - |
| **PayPal** | Java and Node.js first-class; Go for infra (NoSQL proxy, build/release, SDN) [C S9] (2020); Clients in Java, Python, Spark, Node, Go [C S8] | React + Node.js [C S47] (2019) | - | Kafka: 1.3T msgs/day peak, 1,500+ brokers, 85+ clusters (Sep 2023) [C S8] | GraphQL on Node at ~50 products, alongside REST [C S47] (2019) | Kafka QA clusters on GCP; prod on-prem bare metal [C S8]; GKE evaluation [C S9] | - | - |
| **Block / Cash App** | Kotlin (OkHttp, Okio, KotlinPoet) [C S13] (2018-19) | - | MySQL sharded with Vitess [C S12, S13] | - | - | Kubernetes, Prometheus, Envoy, Jaeger on private cloud [C S12] (2019) | Prometheus, Jaeger [C S12] | - |
| **Robinhood** | Python/Django moving to Go; some Java, Rust [C S27] (2021, relaying a 2020 interview); many Kafka microservices in Python [C S28] (2021) | Mobile-first [C S27] | AWS RDS PostgreSQL, Elasticsearch [C S27] | Kafka "almost every mission-critical step"; Confluent Platform self-managed, migrating from EC2 to Kubernetes with in-house operator (Current 2024) [C S2]; Rust sidecar kafkaproxy [C S28] | - | AWS-native [C S27]; Kubernetes [C S2] | Saltstack for old EC2 Kafka [C S2] | - |
| **Coinbase** | Ruby + MongoDB historically (blog title) [U]; Java/Go [U] | - | DynamoDB [C S30]; Snowflake-era ETL replaced by Delta Lake [C S7] | Kafka as event source for CDC; Spark Structured Streaming ingestion (Sept 2024) [C S7]; AWS MSK blog title [U body] | REST to GraphQL migration, now federating the GraphQL monolith (Nov 2024) [C S48] | AWS (Odin + ASGs, ALB, Route53) [C S30]; Kubernetes evaluated, not adopted as of 2022 post [C S30] | - | Databricks, Spark, Delta Lake, Delta Sharing [C S7] |
| **Nubank** | Clojure main language; Kotlin/Scala [U]; Thrift/Finagle (2017) [C S14] | - | Datomic (most transactional), DynamoDB [C S3, S14] | Kafka default inter-service comms [C S14, S3] | Thrift/Finagle (2017) [C S14] | AWS public cloud + IaC; card authorizer on physical DCs [C S14]; Kubernetes + Prometheus [C S3] (2019); Docker/Kubernetes, core banking architecture [C S42] (Aug 2025) | CloudFormation in early days [C S42]; Prometheus [C S3] | - |
| **Revolut** | Java 21; jOOQ; Flyway; SparkJava; Clean Architecture, DDD, CQRS [C S31] (Mar 2025). Spring and Kafka not mentioned there | Swift iOS, Clean Arch + MVVM, ~60 modules in one monorepo; no RxSwift; SwiftUI not mentioned [C S50] (undated) | PostgreSQL via jOOQ, Redis [C S31] | Kafka [U] | - | GCP, Kubernetes, Docker [C S31] | - | - |
| **Monzo** | Go (Kafka libs on Sarama; job posting says Go) [C S1, J S34]; Python for ML services [C S38] | React for internal dashboards [J S34] | Cassandra (keyspace per service), etcd [C S1] | Kafka clusters; earlier RabbitMQ; Pub/Sub and NSQ in ML stack [C S1, S38] | Protobuf-defined RPC over HTTP; Envoy [C S1, J S34] | AWS, Kubernetes since 2016, migrating to EKS; ~2,500 microservices (talk Mar 2023) [C S1]. GCP for data/ML [C S38] | Prometheus, Grafana, Jaeger, OpenTelemetry, Elasticsearch [C S1] | BigQuery, dbt, Airflow, Python; own feature store into Cassandra (2022) [C S38] |
| **Nasdaq** | - [U] | - | - | - [U] | - | AWS-preferred cloud; AWS Outposts; Kubernetes being introduced for trading deployments (Dec 2022) [C S15]; Calypso on AWS (CapCloud) (Sep 2025) [C S43]; modernization blueprint on AWS (2025/26) [C S44] | - | AI/analytics mentioned only generically [C S44] |
| **LSEG** | Java in languages list [C S32]; Python, Bash, SQL [J S33] | - | Azure SQL/PostgreSQL [J S33] | Azure Event Hubs nice-to-have; Kafka not named [J S33] | - | Azure (Synapse, Fabric, Purview); Microsoft partnership [C S32] (Feb 2026); Docker/Kubernetes exposure [J S33] | Terraform mandatory; GitLab/GitHub/Azure DevOps; Datadog/Splunk [J S33] | Azure Databricks [J S33]; Amazon Bedrock for risk analysis [C S32] |
| **CME Group** | - [U] | - | - | - [U] | - | Globex migrating to Google Cloud; private Aurora cloud region + colo, Dallas DR open for testing since Jun 2026 (Oct 2026) [C S11] | - | - |

## 2. Common denominators (n = 18 companies)

Counts distinguish confirmed [C] from job-signal [J]. "Incl. J" adds job-posting-only signals. These are floors, not true prevalence, because banks publish little.

| Technology | Confirmed [C] | Incl. job signals | Notes |
|---|---|---|---|
| **Java** (as a main or first-class language) | 7: Goldman, Capital One, Stripe, PayPal, Revolut, LSEG, Robinhood (minor) | 11: + JPM, Morgan Stanley, Citi, Wells | Not the main language at Monzo (Go), Nubank (Clojure), Block (Kotlin signal), Robinhood (Python/Go). |
| **Spring / Spring Boot** | 2: Goldman, Capital One | 6: + JPM, Morgan Stanley, Citi, Wells | Revolut's confirmed Java stack names jOOQ/SparkJava/Flyway, not Spring. Spring is a bank/enterprise pattern more than a fintech one. |
| **Kafka** | 8: JPM, Morgan Stanley, Stripe, PayPal, Robinhood, Coinbase, Nubank, Monzo | 10: + Capital One, Citi (Wells weak) | Strongest cross-cutting streaming signal. Flink/Spark appear at Goldman and Coinbase; IBM MQ shows up at banks [J]. |
| **Kubernetes** | 6: Monzo, Robinhood, Nubank, Nasdaq, Revolut, Block (PayPal and Coinbase only evaluating at the time) | 12: + Capital One, Citi, Wells, BofA (OpenShift), JPM, LSEG | |
| **AWS** | 7: Capital One, Monzo, Robinhood, Nubank, Coinbase, Stripe, Nasdaq | 9: + JPM, Citi | GCP confirmed at CME, Revolut (and PayPal partly); Azure at LSEG. No single cloud monopoly. |
| **Terraform** | 0 | 5: JPM, Citi, Wells, LSEG (mandatory), Wells Ansible too | Capital One's own source uses CloudFormation/SAM/CDK. Treat Terraform as a hiring-market skill, not a confirmed standard. |
| **PostgreSQL** | 2: Robinhood, Revolut | 5: + JPM, BofA, LSEG | Oracle appears only as [J] at Citi and JPM. Cassandra confirmed at Monzo, [J] at JPM, Capital One. |
| **GraphQL** | 3: PayPal (2019, ~50 products), Coinbase (federating, 2024), Capital One (Apollo Federation, 2026) | 3 | All three evidence Apollo/Node-style gateways; I found no evidence of Spring for GraphQL or Netflix DGS at these companies. |
| **Python** (data/ML/services) | 3: Robinhood, Monzo, PayPal clients | 7: + JPM, Capital One, BofA, Citi, LSEG | |
| **Prometheus/Grafana** | 4: Monzo, Stripe, Nubank (Prometheus), Block (Prometheus) | 6: + Wells, BofA | Splunk/Dynatrace/Datadog [J] at BofA, LSEG. OpenTelemetry only at Monzo [C]. |
| **React vs Angular** | React confirmed at Goldman, PayPal, Stripe (TypeScript); [J] at JPM, Monzo | Angular appears only in postings: Morgan Stanley ("Angular or React", Angular desired), Citi ("Angular or React") | **The "Angular at banks, React at fintechs" premise is only weakly supported.** React is the more frequently confirmed framework; Angular appears as an accepted alternative or a desired skill. |
| **Swift/iOS** | 1: Revolut | - | Block/Cash App mobile stack not verified. |
| **Snowflake / Databricks / Spark** | Databricks+Spark+Delta at Coinbase; Flink/Spark at Goldman | Snowflake [J] Capital One; Azure Databricks [J] LSEG | |

Other observations:

- **Platform-heavy, not framework-heavy.** The consistent confirmed themes are Kafka, Kubernetes, managed cloud, Prometheus-style metrics and strongly typed languages; the framework layer (Spring vs Go vs Clojure) varies.
- **Fintechs diversify languages** (Go at Monzo/Robinhood/PayPal infra, Ruby+Java at Stripe, Clojure at Nubank, Kotlin at Block); **banks consolidate on Java + Python.**
- **Low-latency / market infrastructure** (Nasdaq, CME) publishes cloud-migration news, not language/stack detail. I found no source confirming LMAX Disruptor, QuickFIX/J or C++ stack at Nasdaq/CME. The Goldman source confirms Java/Python/C++ growth over Slang (2020) [C S26].
- **AI/agents:** Capital One's multi-agent architecture (planner, evaluator, explainer agents) on open-weight models with NVIDIA inference is confirmed (2025) [C S51]; BofA lists LangChain as desired [J S22]; LSEG names Amazon Bedrock [C S32]. I found no source confirming Spring AI or LangGraph by name in production at any of these 18.

## 3. Recommended "industry-standard" stack for Prat's projects

Constraints applied: LTS/mature versions, new majors wait about 3 months, demos stay proportionate, free tiers only.

### Core tier (every project)
- **Java 21 LTS + Spring Boot** (keep). Java is first-class at 7 confirmed / 11 incl. job signals; Stripe is moving 17 -> 21/25 [C S35]; Revolut confirms Java 21 [C S31]. (Java 25 is the newer LTS per my background knowledge; moving is optional, not required by the evidence.)
- **PostgreSQL** with Flyway migrations (Revolut confirms Postgres + Flyway [C S31]; Robinhood Postgres [C S27]).
- **Apache Kafka** for any event flow (8 confirmed / 10 incl. J).
- **REST/OpenAPI** as the default API, GraphQL only where a project calls for it.
- **Typed frontend:** keep Angular (he already has it, and Morgan Stanley lists it as desired [J S19]); treat React/TypeScript as an optional second skill since it is more often confirmed.
- **Docker + GitHub Actions** (no source evidence either way for GitHub Actions; Jenkins [J S20], GitLab [C S16 / J S33], Azure DevOps [J S33] appear in postings, and the concepts transfer).
- **Testing:** JUnit + Testcontainers (judgement call, not evidence-based), k6 stays.

### Platform / DevOps tier (deployment, IaC, observability)
- **Kubernetes via local `kind` + Helm chart** (12 of 18 incl. J; Helm [J S20, S22, S46]). Optionally Argo CD locally (GitOps [J S46]).
- **Terraform for ONE cloud target** (5 job-signal mentions; zero confirmed). Use the AWS free tier or LocalStack; AWS is the most-confirmed cloud (7). Do not build multi-region.
- **Observability:** OpenTelemetry instrumentation -> Prometheus + Grafana (+ Jaeger/Tempo optional) (Monzo [C S1], Stripe [C S36], Square [C S12]). Datadog/Splunk are paid; mention only.
- **Security/compliance basics:** OAuth2/OIDC resource server (Spring Security), secrets via environment/Kubernetes secrets, dependency scanning (Dependabot/Trivy) -- judgement call; no company-specific evidence gathered.

### Specialist tier (per project type)
- **Streaming:** Kafka Streams (Morgan Stanley calc engines [C S41]), Schema Registry + Avro/Protobuf, exactly-once config, Testcontainers Kafka; Flink optional (Goldman [C S25]) but not required.
- **Trading / low-latency:** Java 21 + LMAX Disruptor + JMH is retained, but no company source confirmed it. Add JFR/async-profiler and HdrHistogram. FIX (QuickFIX/J) is an industry staple per my background knowledge, unverified in these sources.
- **ML/AI (Python):** FastAPI + XGBoost + MLflow (Monzo runs Python prediction microservices on a model/feature pipeline [C S38]); Python tooling uv/ruff/pytest; Parquet + DuckDB for local data (Delta/Databricks at Coinbase [C S7] is paid).
- **LLM apps:** model-agnostic client with a local open-weight model (Ollama) as the free default, mirroring Capital One's open-weight direction [C S51]; add evaluation harness and PII redaction.
- **GraphQL:** Apollo Router as the federation gateway with mixed-language subgraphs (Apollo Federation is what Capital One and Coinbase evidence [C S48, S49]; PayPal runs GraphQL on Node [C S47]).
- **Mobile iOS:** Swift, Clean Architecture + MVVM, modular SPM packages (Revolut [C S50]). SwiftUI is current Apple practice but not evidenced in that source.
- **Data:** Postgres + dbt-style SQL models are optional; BigQuery/dbt/Airflow at Monzo [C S38] and Databricks at Coinbase [C S7] are out of scope for free-tier demos.

## 4. Per-project mapping (14 wiki projects)

Verdict key: KEEP / CHANGE / ADD.

| # | Project | Verdict | Concrete stack change vs current docs | Why / who uses it |
|---|---|---|---|---|
| 1 | Ledger + Payments Core (built: Java 21 Corretto, Spring Boot 4.1, PG 17, Kafka 4.1, Angular 22, GitHub Actions, Docker Compose, k6) | KEEP + ADD | ADD: Flyway; transactional outbox -> Kafka; Testcontainers; OpenTelemetry + Prometheus/Grafana in Compose; `kind` + Helm chart; Terraform module for one AWS free-tier/LocalStack target. CHECK: confirm Spring Boot 4.1 and Angular 22 meet his "~3 months after major" rule (not verified here) | Java/Postgres/Kafka are the broadest confirmed denominators (Kafka 8/18 confirmed). Kubernetes 12/18 incl. J, Terraform 5 [J], Prometheus [C Monzo, Stripe]. Capital One uses CloudFormation/CDK, so frame Terraform as the market-wide skill |
| 2 | Real-Time Fraud Scoring (Kafka Streams) | KEEP + ADD | ADD: Schema Registry (Avro/Protobuf), state stores with changelog topics, EOS, DLQ topic, Testcontainers; consume Project 1 events. Feature serving from Postgres/Redis | Morgan Stanley Kafka Streams calc engine with state stores and Saga [C S41]; fraud analytics on Kafka [C S40]; dead-letter patterns on Kafka at Nubank [C S14] |
| 3 | Budgeting / Spend Aggregator (Plaid) | KEEP | Minimal: Plaid Sandbox (free); emit normalised transactions to Kafka -> ledger; Spring Security OAuth2; webhook signature verification | Aggregation itself has no employer-specific evidence in this research; it is a good Java/Spring/Postgres demo |
| 4 | ISO 20022 / FedNow Gateway | KEEP + ADD | ADD: an IBM MQ-style JMS adapter using free ActiveMQ Artemis (keep Kafka as the internal bus); XSD validation with JAXB; idempotency keys; Kubernetes-ready health probes | IBM MQ appears at Morgan Stanley [J S19, S21 title] and Wells Fargo [J S21]. Evidence is job-signal only; keep it small |
| 5 | Order-Matching Engine + Trading Sim (Disruptor, JMH) | KEEP + ADD | ADD: JFR/async-profiler, HdrHistogram latency reporting, a FIX-style gateway (optional), deterministic replay from an event journal | No company in this research confirms the Disruptor; Goldman Java/C++ [C S26] and Nasdaq/CME cloud moves [C S11, S15] support the domain only. Mark as portfolio-differentiator, not "industry standard" |
| 6 | AI Statement/Receipt Analyzer (Spring AI, pgvector) | KEEP + CHANGE | CHANGE: default to a local open-weight model via Ollama, with a pluggable hosted provider; ADD: evaluation set, PII redaction, audit log of prompts | Capital One builds on open-weight models [C S51]; LSEG uses Bedrock [C S32]. No source confirms Spring AI itself; it fits his Java stack. pgvector stays (reuses Postgres) |
| 7 | Real-Estate / Laundromat Deal Analyzer | KEEP | No change; reuse Core tier (Spring + Postgres + Angular). Do not add platform pieces | Personal-use value; no employer-stack alignment needed. Keep it light |
| 8 | Unified Finance GraphQL API (Spring for GraphQL) | KEEP + ADD | ADD: DataLoader batching, persisted queries, query-depth limits, a small React or Angular client using Apollo Client; consider putting Apollo Router in front | GraphQL confirmed at PayPal [C S47], Coinbase [C S48], Capital One [C S49]. All use Apollo-style tooling, so learn the gateway even though the subgraph is Java |
| 9 | Federated Portfolio Tracker (Netflix DGS + Apollo Federation) | KEEP, MERGE with 8 | Make 8 and 9 one supergraph: Spring for GraphQL subgraph (accounts), DGS subgraph (portfolio), Apollo Router (self-hosted free). Do not build two separate GraphQL stacks | Federation is the confirmed finance pattern (Capital One, Coinbase). Netflix DGS itself is not confirmed at any of the 18; it is a legitimate Java federation option (background knowledge) |
| 10 | Quant Backtesting Lab (Python, pandas, vectorbt) | KEEP + ADD | ADD: uv, ruff, pytest; Parquet + DuckDB for data; reproducible runs | Python for data/ML at Robinhood, Monzo, JPM/Capital One postings. vectorbt is not evidenced at any employer; pandas/NumPy are the portable skill |
| 11 | ML Fraud Model Service (Python, XGBoost, FastAPI, MLflow) | KEEP + ADD | ADD: consume the Project 2 Kafka topic and publish scores; model registry in MLflow; drift check; ONNX export optional for a Java caller | Monzo runs Python real-time prediction microservices and a batch pipeline [C S38]; Robinhood runs Python Kafka services [C S28] |
| 12 | SEC Filings Analyzer (Python, Strawberry GraphQL, LLM) | KEEP + CHANGE | CHANGE: expose Strawberry as a federated subgraph in the Project 8/9 supergraph (Python subgraph, Java subgraphs) | Shows mixed-language federation, which matches Capital One/Coinbase GraphQL evidence. EDGAR data is free; same open-weight LLM approach as 6 |
| 13 | AI Agentic Investment Council | CHANGE | Pick LangGraph (Python) as the orchestrator rather than building it twice; add planner/critic/explainer roles, human approval step, trace logging | Capital One's confirmed multi-agent pattern is planner/evaluator/explainer [C S51]; LangChain is "desired" at BofA [J S22]. No source confirms LangGraph or Spring AI at an employer, so choose by fit: Python agent ecosystem and Projects 10-12 |
| 14 | (proposed) iOS ledger companion (Swift/SwiftUI) | KEEP (proposed) | Swift + MVVM/Clean Architecture, modular Swift packages, generate client from Project 1 OpenAPI; simulator only (no paid developer account) | Revolut confirms Swift with Clean Architecture + MVVM and ~60 modules [C S50]. SwiftUI itself is not in that source; Swift and the architecture are |

### Top 5 changes (highest value per effort)
1. **Platform layer on Project 1:** Flyway + outbox, OpenTelemetry/Prometheus/Grafana, `kind` + Helm, one Terraform target.
2. **One federated GraphQL supergraph** (Projects 8, 9, 12) behind Apollo Router, with Java and Python subgraphs.
3. **Kafka hardening** (Projects 1-2, 11): Schema Registry, DLQ, EOS, Testcontainers.
4. **Open-weight local LLM default** plus eval/PII/audit (Projects 6, 12, 13); use LangGraph for 13.
5. **Project 14 architecture:** Swift, Clean Architecture + MVVM, modular packages (Revolut pattern).

## 5. Gaps and follow-ups

- No primary stack evidence for BofA, Wells Fargo (descriptions are job-only), Nasdaq/CME internals, Goldman Kafka/cloud, Revolut Kafka/Spring, recent Block stack, JPM Athena, Coinbase languages.
- No evidence found for LMAX Disruptor, Spring AI, LangGraph, Netflix DGS, Strawberry or vectorbt at the named employers; these remain portfolio choices.
- A future pass could read SpringOne/QCon/Current 2025 session pages directly (Current sessions index: https://current.confluent.io/archive/2025/london-sessions) and the FINOS Legend repo.

## Sources

Dates are publication or event dates where given.

- S1 Monzo, "Banking on Thousands of Microservices", QCon London (Mar 2023, published Jan 2024): https://www.infoq.com/presentations/banking-thousands-microservices-2023
- S2 Robinhood, "Kafka Journey from EC2 to Kubernetes", Current 2024: https://current.confluent.io/2024-sessions/robinhoods-kafka-journey-from-ec2-to-kubernetes
- S3 Nubank, "Working with Clojure at Nubank" (Nov 22, 2019): https://building.nu.com/working-with-clojure-at-nubank/
- S4 Goldman Sachs, Legend data engineering platforms (Sep 23, 2021): https://developer.gs.com/blog/legend_data_engineering_platforms/
- S5 Stripe, Sorbet (Mar 28, 2022): https://stripe.dev/blog/sorbet-stripes-type-checker-for-ruby
- S6 Capital One, serverless-first strategy (Feb 7, 2023): https://www.capitalone.com/tech/cloud/serverless-first-strategy
- S7 Databricks, Coinbase streaming story (Sep 5, 2024): https://www.databricks.com/customers/coinbase/streaming
- S8 PayPal, "Scaling Kafka to Support PayPal's Data Growth" (Sep 7, 2023): https://developer.paypal.com/community/blog/scaling-kafka-to-support-paypals-data-growth/
- S9 Go.dev, PayPal (Jun 1, 2020): https://go.dev/solutions/paypal
- S10 JPMorgan Chase, "Secure Kafka at Scale in True Multi-tenant Environment", Kafka Summit SF 2019: https://www.slideshare.net/slideshow/secure-kafka-at-scale-in-true-multitenant-environment-vishnu-balusu-ashok-kadambala-jp-morgan-chase-kafka-summit-sf-2019/179645183
- S11 CME Group, cloud migration milestones (Oct 12, 2026): https://www.cmegroup.com/media-room/press-releases/2026/10/12/cme_group_announcescloudmigrationmilestones.html
- S12 CNCF, Square case study (Jun 10, 2019): https://www.cncf.io/case-studies/square/
- S13 Cash App engineering blog (2018-2019 posts): https://code.cash.app/page5
- S14 Nubank, QCon SF 2017 architecture talk: https://www.infoq.com/presentations/nubank-architecture
- S15 Nasdaq, MRX cloud migration lessons (Dec 15, 2022): https://www.nasdaq.com/articles/making-the-move:-key-lessons-from-nasdaq-mrx-cloud-migration
- S16 Linux Foundation/FINOS, Goldman Sachs open-sources Legend (Oct 19, 2020): https://www.linuxfoundation.org/press/press-release/goldman-sachs-open-sources-its-data-modeling-platform-through-finos
- S17 CIO Dive, JPMorgan infrastructure CIO (Jan 30, 2025): https://www.ciodive.com/news/jpmorgan-chase-infrastructure-cio-ai-compute-strategy/738662/
- S18 Capital One job, Full-Stack Engineer 5 (Java, AWS, Kafka) [job-posting signal]: https://www.capitalonecareers.com/job/riverwoods/full-stack-engineer-5-java-aws-kafka/1732/101629590304
- S19 Morgan Stanley job, Java Developer (Backend/Spring Boot/Kafka) [job-posting signal]: https://www.themuse.com/jobs/morganstanley/java-developer-backendspring-bootkafka
- S20 Citi job, Java Fullstack Angular/React [job-posting signal]: https://jobs.citi.com/job/pune/java-fullstack-angular-react-developer/287/93639713312
- S21 Wells Fargo job, Lead IaC Developer - Kafka (removed Mar 31, 2026) [job-posting signal]: https://builtin.com/job/lead-infrastructure-code-iac-developer-kafka/8770556
- S22 Bank of America job, Platform Engineer AI Observability / OpenShift [job-posting signal]: https://careers.bankofamerica.com/en-us/job-detail/26040678/platform-engineer-ai-observability-governance-openshift-multiple-locations
- S23 JPMorgan job, Sr Lead SWE Java/Python/AWS/Spring (removed Dec 24, 2025) [job-posting signal]: https://builtin.com/job/sr-lead-software-engineer-java-python-aws-spring/7569039
- S24 JPMorgan job, Java Backend SWE III Cassandra/Kubernetes (removed Aug 5, 2026) [job-posting signal]: https://www.builtinchicago.org/job/java-backend-software-engineer-iii-cassandra-kubernetes/10468034
- S25 Goldman Sachs engineering blog, overcoming legacy systems (undated): https://www.goldmansachs.com/careers/blog/engineering-at-gs-overcoming-challenge-of-legacy-systems
- S26 eFinancialCareers, Slang/SecDB (Jan 22, 2020): https://www.efinancialcareers.com/news/2020/01/goldman-sachs-slang-secdb
- S27 Quastor, Robinhood tech stack (Sep 29, 2021; relays a Sep 2020 podcast): https://quastor.substack.com/p/robinhoods-tech-stack-eb9
- S28 Robinhood, Python Kafka fleet, Kafka Summit Americas (Sep 15, 2021): https://kafka-summit.org/sessions/taming-a-massive-fleet-of-python-based-kafka-apps-at-robinhood
- S29 AutoMQ on Coinbase Kafka (Nov 3, 2025; secondary, not used for confirmed claims): https://www.automq.com/blog/kafka-use-cases-in-coinbase
- S30 Coinbase, container technologies (updated Jun 2022): https://www.coinbase.com/blog/container-technologies-at-coinbase ; CNCF repost (Jun 24, 2022): https://www.cncf.io/blog/2022/06/24/scaling-container-technologies-at-coinbase-with-kubernetes/
- S31 Revolut, "How to ace your Java interview" (Mar 31, 2025): https://www.revolut.com/blog/post/how-to-ace-your-java-interview-at-revolut/
- S32 LSEG engineering careers page (Feb 2026): https://www.lseg.com/en/careers/engineering/partnerships-and-technology
- S33 LSEG job, Platform Engineer (removed Sep 22, 2026) [job-posting signal]: https://builtinlondon.uk/job/platform-engineer/10053304
- S34 Monzo job, backend (Go, Cassandra, Kafka, Envoy, K8s, AWS) [job-posting signal]: https://job-boards.greenhouse.io/monzo/jobs/6636147
- S35 Stripe, "Modern Java at Stripe" (May 27, 2026): https://stripe.dev/blog/modern-java-at-stripe-language-upgrades-as-a-service
- S36 InfoQ, Stripe observability on AWS (Nov 27, 2024): https://www.infoq.com/news/2024/11/stripe-observability-aws-managed
- S37 Stripe, DocDB (Jun 6, 2024): https://stripe.dev/blog/how-stripes-document-databases-supported-99.999-uptime-with-zero-downtime-data-migrations
- S38 Monzo, machine learning stack (Apr 2022): https://monzo.com/blog/2022/04/26/monzos-machine-learning-stack
- S39 Capital One job, Lead Data Engineer Flink/Java/Snowflake/AWS (removed Apr 22, 2026) [job-posting signal]: https://www.builtinla.com/job/lead-data-engineer-apache-flink-java-snowflake-aws/8753245
- S40 Confluent, Morgan Stanley CTO Innovation Award (Jun 5, 2019): https://www.confluent.io/press-release/confluent-receives-morgan-stanley-cto-innovation-award-at-19th-techweek-and-cto-innovation-summit/
- S41 Morgan Stanley, Kafka Streams calculation engines, Kafka Summit London 2023: https://confluent.io/events/kafka-summit-london-2023/consistent-high-throughput-real-time-calculation-engines-using-kafka-streams
- S42 Nubank engineering lessons (Aug 20, 2025): https://building.nu.com/engineering-lessons-from-scaling-million-customers/
- S43 Nasdaq, Calypso and AWS (Sep 23, 2025): https://www.nasdaq.com/articles/fintech/how-nasdaq-calypso-and-aws-are-charting-future-cloud-computing-capital-markets
- S44 Nasdaq modernization blueprint (undated, 2025/26): https://www.nasdaq.com/nasdaq-modernization-blueprint
- S45 Citi job, Java Platform Developer (Spring Boot/Reactive, Terraform, K8s) [job-posting signal]: https://jobs.citi.com/job/irving/java-platform-developer/287/84415558528
- S46 Citi job, Cloud Engineer GCP (Terraform, GKE/EKS, ArgoCD) [job-posting signal]: https://jobs.citi.com/job/london/cloud-engineer-public-cloud-container-services-gcp-vp/287/85240774320
- S47 PayPal, "Scaling GraphQL at PayPal" (Oct 30, 2019): https://medium.com/paypal-engineering/scaling-graphql-at-paypal-b5b5ac098810
- S48 Coinbase, GraphQL federation talk, GraphQL Summit (Nov 8, 2024): https://www.apollographql.com/events/federating-coinbase-at-scale-safely-decomposing-the-monolith-while-the-bulls-are
- S49 Apollo, Capital One data marketplace on Apollo Federation (Jan 13, 2026): https://www.apollographql.com/blog/transforming-capital-ones-data-marketplace-with-embedded-governance-and-a-product-mindset
- S50 Revolut, "Fundamentals of iOS at Revolut" (undated): https://medium.com/revolut/the-fundamentals-of-ios-at-revolut-57422078c903
- S51 VentureBeat, Capital One multi-agent AI (Jul 7, 2025): https://venturebeat.com/ai/how-capital-one-built-production-multi-agent-ai-workflows-to-power-enterprise-use-cases
