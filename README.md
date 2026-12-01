# polling-vs-events

**The same real-time ticket panel built twice, once polling the database and once pushing events (Redis Pub/Sub + Server-Sent Events), with a reproducible benchmark that shows what the database stops paying and where the cost moves.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/node-22-339933.svg)
![TypeScript](https://img.shields.io/badge/typescript-strict-3178c6.svg)
![Docker Compose](https://img.shields.io/badge/docker-compose%20v2-2496ed.svg)

> English | [Português (Brasil)](README.pt-BR.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/comparacao-dark.png">
    <img src="docs/img/comparacao-light.png" alt="The /comparacao screen: polling and events side by side, both fed by the same writes, with the benchmark reference card" width="920">
  </picture>
  <br>
  <sub><code>/comparacao</code> with the built-in load running (5 writes/s). Left: polling every 2 s. Right: events over SSE. The interface is in Portuguese (pt-BR).</sub>
</p>

It is a public laboratory distilled from a real production case (anonymized; the originating system is not named). Everything runs from one `docker compose` command, and every number on this page comes from a run you can repeat.

## What this proves

Reference run of `make bench` on 30/11/2026: **1,000 open clients, 20 writes/s, 60 s measurement window after a 15 s warm-up, 3 alternating repetitions per mode, 6 of 6 runs valid.** Machine: Intel Core i7-10700F (16 logical cores), Docker Desktop on WSL2 (Docker 29.9.2). Median values; full report in [`results/example-report.md`](results/example-report.md), raw data in [`results/example-report.json`](results/example-report.json).

| Metric (steady state) | Polling, 2 s | Events (SSE) | Source of the number |
| --- | --- | --- | --- |
| Database queries/s | 520.6 | 20.5 | `pg_stat_statements`, counted inside Postgres |
| Database CPU (% of one core) | 17.6 | 2.4 | Docker Engine stats |
| Open database connections (mean) | 7.7 | 3.5 | `pg_stat_activity` |
| Delivery latency P95, write to client | 1,902 ms | 45 ms | harness, `updatedAt` to receipt |
| **API CPU (% of one core): where the cost moves** | 42.4 | **90.5** | Docker Engine stats |
| Write latency P95 seen by the writer | 4.0 ms | 40.6 ms | k6 |

- **Database queries/s dropped by 96.1%** (target at least 90%: PASS) and events-mode delivery P95 was 45 ms (target below 200 ms: PASS). The measured reduction matches the closed formula `L / (L + W)` = 500 / 520 = 96.2%.
- **The API pays the bill.** To hold 1,000 open streams it used about 90% of one core, against 42% in polling mode, and writes became slower for the writer. One Node process is close to its limit at this size, which is why multi-instance is on the roadmap rather than hidden.
- These values are valid for that machine and those parameters. Compare the ratios, not the absolute values; the report always prints the hardware and the parameters (ADR 0005).

The `/comparacao` screen shows the same numbers as a fixed "reference" card, clearly separated from the live values.

## Quick start (3 steps)

Requirement: **Docker with Docker Compose v2** (2.20 or newer, because the root `compose.yaml` uses `include`). No `make`, Node, pnpm or `.env` file is needed. Works the same on Linux, macOS and Windows (PowerShell, CMD or Git Bash).

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git   # 1. get the code
cd polling-vs-events
docker compose up -d --build --wait                                  # 2. build and start the stack, wait until healthy
# 3. open http://localhost:8090
```

The first run builds the API and web images locally and pulls the base images, so it is slower than the next runs, which reuse the Docker cache. The time depends on your machine and connection; it was not measured for this page.

| What | URL (bound to `127.0.0.1` only) |
| --- | --- |
| Dashboard, start page redirects to `/comparacao` | http://localhost:8090 |
| API (`/healthz`, `/readyz`, `/metrics`, `/tickets`, `/stream`) | http://localhost:3000 |
| Grafana, provisioned dashboard "Polling vs Events", anonymous viewer | http://localhost:3001 |
| Prometheus | http://localhost:9090 |
| PostgreSQL / Redis (for debugging) | `localhost:5432` / `localhost:6379` |

Stop and clean:

```bash
docker compose down                                                # stop, keep the database volume
docker compose --profile bench --profile tools down -v --remove-orphans   # stop and remove volumes
```

If port 8090, 3000, 3001 or 9090 is taken, change the left side of the mapping in [`infra/docker-compose.yml`](infra/docker-compose.yml). More cases: [troubleshooting](docs/07-guia-de-desenvolvimento.md#12-solução-de-problemas).

## Tour of the dashboard

| Route | Question it answers | Screenshot |
| --- | --- | --- |
| `/comparacao` (start page) | How much does the database save with events, and what does it cost? Both transports side by side, with the benchmark reference card. | [dark](docs/img/comparacao-dark.png), [light](docs/img/comparacao-light.png) |
| `/polling` | What does the polling mode do? One request per interval, even with nothing new. | [dark](docs/img/polling-dark.png) |
| `/events` | What does the events mode do? One stream, the server pushes each change. | [dark](docs/img/eventos-dark.png) |
| `/telemetry` | Is the system healthy and where does the cost go, database or API? KPIs, event flow, golden-signal charts, read from `GET /metrics` in the browser. | [dark](docs/img/telemetria-dark.png), [light](docs/img/telemetria-light.png) |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/telemetria-dark.png">
    <img src="docs/img/telemetria-light.png" alt="The /telemetry screen: seven KPIs, the event flow, four charts and the details tabs, with the load running" width="920">
  </picture>
  <br>
  <sub><code>/telemetry</code> while the load runs: the same page the evaluator uses to see where the cost goes.</sub>
</p>

Every screen fits in 1440x900 and 1920x1080 without scrolling (checked by an automated test), has a light and a dark theme, and works by keyboard. The screenshots in `docs/img/` are generated from the running stack by [`e2e/tests/screenshots.spec.ts`](e2e/tests/screenshots.spec.ts).

## Load testing: three paths

The three paths differ in rigor. Pick by what you want to know.

| Path | Command | Rigor | Use it for |
| --- | --- | --- | --- |
| 1. **Button** | "Gerar carga" on `/comparacao` or `/telemetry` | Demonstration | Watching the effect live. Rate 2/s, 5/s, 15/s or a custom request from 1 to 2,500 writes/s (a request ceiling, not a promise: the browser measured about 1,050 to 1,100/s), up to 60 s and 100,000 writes, starts only when you ask. The screen shows "requested X/s, effective Y/s". The telemetry history and the run survive a change of screen and a hidden tab (a header indicator with a Stop button shows the run on every route); reloading the page (F5) clears the history. |
| 2. **k6 by command line** | `docker compose run --rm k6-compare` | Indicative, 1 repetition | The same test in both modes and a side-by-side table in about 1.5 minutes. |
| 3. **`make bench`** | `make bench` | Reference | Alternating repetitions, validity rules, verdict, hardware in the report. |

<p align="center">
  <img src="docs/img/carga-personalizada.png" alt="The load control with the Personalizado field open at 20 writes per second and its help tooltip" width="920">
  <br>
  <sub>Path 1: the load control with the custom field open. The cap lives in the client, because the API has no rate limit; the screen shows the requested and the effective rate.</sub>
</p>

**Path 2** needs only Docker. Parameters are environment variables with safe ranges (clients 1 to 2,000, writes 1 to 2,500/s, window 10 to 300 s); out-of-range values, or a test whose estimated memory passes the budget, abort before any request. Measured on the author's machine, 2,500/s is not reached validly: the practical ceiling was about 2,450 writes/s, saturated by the API CPU (see Known limitations).

```bash
docker compose run --rm -e CLIENTS=100 -e WRITES_PER_SECOND=10 -e DURATION_SECONDS=30 k6-compare
```

Real output of that command (30/11/2026, same machine as above; it took 1 min 37 s end to end):

```text
Comparação polling x eventos (1 repetição; indicativo; a medição de referência é o make bench)
Parâmetros: 100 clientes, 10 escritas/s, janela de 30s, polling a cada 2000 ms

Métrica                                                    polling    eventos
-----------------------------------------------------------------------------
Queries/s no banco (total)                                    60.7       10.7
  leitura                                                     50.7        0.7
  escrita                                                     10.0       10.0
Requisições HTTP/s (total)                                    61.9       11.9
CPU da API (% de 1 núcleo)                                     5.9        4.2
Conexões SSE (mín / pico)                                    0 / 0  100 / 100
Entrega p50 / p95 / p99 (ms) (amostras)  996 / 1901 / 1986 (29821)      n/d *
Escritas planejadas x emitidas                           451 x 451  451 x 451
Rodada válida                                                  sim        sim

* Entrega no modo eventos: n/d no k6; use a tela /events ou make bench.

Redução de queries/s no banco (eventos vs polling): 82.4%  (expectativa teórica C/T ÷ (C/T + W): 83.3%)
```

(The table was shortened here; the command also prints the per-`kind` rows.) At 100 clients the reduction is smaller than at 1,000 because the formula depends on the number of clients: fewer readers, less to save.

**Delivery in events mode is `n/d` in k6 on purpose.** Plain k6 does not read an SSE stream event by event, and a third-party extension (xk6) is deliberately not used. Event delivery comes from the `/events` screen and from `make bench`, whose Node harness parses each frame. Details in [`k6/README.md`](k6/README.md).

**Path 3** is the reference measurement. With `make`:

```bash
make bench                      # defaults: CLIENTS=1000 WRITES_PER_SECOND=20 POLL_INTERVAL_MS=2000, several minutes
CLIENTS=5000 make bench         # larger run; the report records the parameters
make bench-ci                   # reduced profile
```

Without `make` (for example on Windows): `docker compose up -d --build --wait`, then `docker compose --profile bench run --rm --build bench`. Close the browser tabs first, because `/comparacao` runs both transports at once and doubles the load. The run takes several minutes: 3 repetitions of each mode, each with a ramp, a 15 s warm-up and a 60 s window.

## Architecture

**Figure 1. Overview.** The browser talks to the API directly (REST and one SSE stream); the web container only serves static files. Polling hits Postgres on every request; events hit Postgres only for the first snapshot and for writes.

```mermaid
flowchart LR
  classDef app fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef store fill:#e8f0fe,stroke:#3b6fd4,color:#15171a
  classDef obs fill:#f4f4f5,stroke:#8a8f98,color:#15171a

  browser["Browser<br/>React SPA"]:::app
  web["web<br/>nginx, static files, CSP"]:::app
  api["api<br/>Fastify: REST, SSE gateway, /metrics"]:::app
  postgres[("postgres 16<br/>tickets, change_seq")]:::store
  redis[("redis 7<br/>channel tickets.changed")]:::store
  prom["prometheus + exporters + cadvisor"]:::obs
  graf["grafana"]:::obs

  web -- "serves the bundle" --> browser
  browser -- "polling mode: GET /tickets?since= every 2 s" --> api
  browser -- "events mode: GET /stream (SSE), one connection" --> api
  api -- "SELECT on every poll; INSERT, UPDATE on writes" --> postgres
  api -- "PUBLISH after commit" --> redis
  redis -- "SUBSCRIBE" --> api
  prom -- "scrape /metrics" --> api
  graf -- "PromQL" --> prom
```

**Figure 2. Life of one write in events mode.** The response to the writer does not wait for the publication; a failed publication becomes a metric, never a lost commit.

```mermaid
sequenceDiagram
  autonumber
  participant W as Writer (UI or k6)
  participant A as api (REST)
  participant P as postgres
  participant R as redis
  participant S as api (subscriber, replay buffer)
  participant G as api (SSE gateway)
  participant C as Browser /events

  W->>A: POST /tickets
  A->>P: INSERT ... RETURNING * (one statement)
  P-->>A: ticket with change_seq = 901, version = 1
  A-->>W: 201 Created
  A->>R: PUBLISH tickets.changed (event id = 901)
  R-->>S: message
  S->>S: buffer.push(event)
  S->>G: broadcast(event)
  G-->>C: id: 901, event: ticket
  Note over C: applies the ticket only if its version is newer
```

Full set of diagrams (C4 context, containers, components, deployment, reconnection, telemetry, k6): [`docs/02-arquitetura.md`](docs/02-arquitetura.md).

## Engineering highlights

| Decision | Why a reviewer should care | Where to look |
| --- | --- | --- |
| **Cursor by `change_seq`**, a database sequence renewed by a trigger on every update | Monotonic and comparable, no clock skew; it is the polling cursor and the SSE `id:` at once | [ADR 0003](docs/adr/0003-cursor-por-change-seq.md), [`0001_init.sql`](apps/api/migrations/0001_init.sql) |
| **Replay with a coverage floor** | A reconnecting client gets the missed events from memory, or an explicit `reset`; the system never pretends nothing was lost | [ADR 0004](docs/adr/0004-buffer-de-replay-no-gateway.md), [`replayBuffer.ts`](apps/api/src/domain/replayBuffer.ts) |
| **Idempotent apply by `version`** on the client | Duplicates, overlap on replay and reordering are harmless by construction | [`ticketStore.ts`](apps/web/src/domain/ticketStore.ts) |
| **One SQL statement per counted operation** | The application counter and `pg_stat_statements` can be compared one to one; the SQL catalog is a single object | [`ticketsRepo.ts`](apps/api/src/db/ticketsRepo.ts), [ADR 0005](docs/adr/0005-metodologia-do-benchmark.md) |
| **`kind` label** on `db_queries_total` and `http_requests_total` (`snapshot`, `poll`, `resync`, `write`, `other`) | Cost per request type is measured on the server, not inferred (ADR 0012) | [`kind.ts`](apps/api/src/observability/kind.ts) |
| **Publish after commit, with a timeout, never throwing** | The dual-write gap is declared and observable (`events_published_total{result="error"}`), not hidden | [`publisher.ts`](apps/api/src/events/publisher.ts) |
| **Least-privilege database roles** | The runtime pool uses `pve_app` (SELECT, INSERT, UPDATE on `tickets`); the admin URL is used once for migrations and dropped | [`01-init.sql`](infra/postgres/init/01-init.sql), [`runtime.ts`](apps/api/src/runtime.ts) |
| **CSP without `unsafe-inline`**, design tokens, self-hosted fonts (Inter, IBM Plex Mono) | Scripts, styles and fonts only from the same origin; the build gate fails on an inline script or a style attribute in the HTML | [`nginx.conf`](apps/web/nginx.conf), [ADR 0008](docs/adr/0008-redesign-do-painel-tokens-e-css-modules.md) |
| **Pure domain, I/O barred by ESLint** | `domain/` cannot import `pg`, `ioredis`, `fastify` or `react`; the UI layer cannot import data layers | [`eslint.config.js`](eslint.config.js) |
| **Accessibility checked, not claimed** | axe with no serious or critical violation on every route and tab in both themes, keyboard operation, a table alternative per chart | [`a11y.spec.ts`](e2e/tests/a11y.spec.ts) |
| **Bundle budget** | Initial JS up to 130 kB gzip and CSS up to 8 kB gzip, enforced by the build (now 114.7 kB and 5.6 kB) | [`check-bundle-size.mjs`](apps/web/scripts/check-bundle-size.mjs) |
| **E2E layout test: no scrolling** | Every screen fits 1440x900 and 1920x1080 in light and dark | [`layout.spec.ts`](e2e/tests/layout.spec.ts) |
| **Honest benchmark** | Alternating repetitions, validity rules, verdict `INCONCLUSIVE` is never `PASS`, API CPU printed next to database CPU | [ADR 0005](docs/adr/0005-metodologia-do-benchmark.md), [`bench/`](bench) |

## Quality evidence

Counts from a local run on 30/11/2026 (the GitHub Actions workflows are written but have not been run on GitHub yet, see [Known limitations](#known-limitations)). Reproduce with the commands in the last column after `pnpm install --frozen-lockfile` (Node 22 and pnpm needed to develop; Docker needed for the integration and E2E layers).

| Layer | Result | Command |
| --- | --- | --- |
| API unit | 111 tests, 8 files; domain coverage 93.7% statements, 95.3% lines | `pnpm --filter @pve/api run test:unit` |
| Web unit | 482 tests, 39 files; domain and view models 99.7% of lines | `pnpm --filter @pve/web run test:unit` |
| Bench unit | 97 tests, 7 files; statistics and report 100% of lines | `pnpm --filter @pve/bench run test:unit` |
| API integration (real Postgres and Redis through Testcontainers) | 76 tests, 6 files | `pnpm --filter @pve/api run test:integration` |
| Bench integration (harness, chaos scenarios against a simulated API) | 27 passed, 1 skipped, 4 files | `pnpm --filter @pve/bench run test:integration` |
| API contract (OpenAPI) | 10 tests; Redocly lint valid | `pnpm exec redocly lint apps/api/openapi.yaml` and `pnpm --filter @pve/api run test:contract` |
| k6 comparison logic | 14 tests | `node --test k6/test` |
| End to end (Playwright, real stack) | 130 tests in 10 files, all passed in two consecutive runs; 2 more in `test:ops` (Grafana provisioning, Prometheus targets) | `pnpm --filter @pve/e2e run test` (stack running; `E2E_CHANNEL=chrome` to use an installed Chrome) |
| Web bundle | initial JS 114.7 kB, CSS 5.6 kB gzip (budget 130 kB and 8 kB) | `pnpm --filter @pve/web build` |
| Types and lint | `tsc --noEmit` in 4 packages; ESLint and Prettier | `pnpm -r run typecheck` and `pnpm run lint` |

## Repository map

```text
apps/api/        Fastify API: REST, SSE gateway, Redis publisher and subscriber, metrics, migrations, OpenAPI
apps/web/        React + Vite dashboard (app, features, ui, charts, domain, lib), nginx image
bench/           Benchmark orchestrator and client harness (Node), report generator
k6/              k6 scripts and the comparison table (run by command line in Docker)
e2e/             Playwright specs, support code and the screenshot generator
infra/           Compose stack, Prometheus rules, Grafana provisioning, Postgres init
results/         Reference report (example-report.*); generated runs are not versioned
scripts/         bench.sh (preflight and run), release notes
docs/            Architecture, design, tests, security, operations, ADRs, evaluator guide
compose.yaml     Root entry point: includes infra/docker-compose.yml
```

## Decisions (ADRs)

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-sse-vs-websocket.md) | SSE instead of WebSocket: one-way flow, plain HTTP, native reconnection |
| [0002](docs/adr/0002-pubsub-vs-streams.md) | Redis Pub/Sub instead of Streams: simplicity; Streams is the path to durable replay |
| [0003](docs/adr/0003-cursor-por-change-seq.md) | Monotonic `change_seq` cursor instead of timestamps |
| [0004](docs/adr/0004-buffer-de-replay-no-gateway.md) | In-memory replay buffer in the gateway, with a coverage floor |
| [0005](docs/adr/0005-metodologia-do-benchmark.md) | Benchmark methodology: counting inside the database, same client harness for both modes |
| [0006](docs/adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | Plain `pg` without an ORM; pnpm monorepo |
| [0007](docs/adr/0007-dashboard-de-telemetria-no-cliente.md) | Telemetry dashboard reads `/metrics` in the browser, with hand-written SVG charts |
| [0008](docs/adr/0008-redesign-do-painel-tokens-e-css-modules.md) | Design tokens with CSS Modules; no Tailwind, no Radix |
| [0009](docs/adr/0009-k6-como-servico-de-linha-de-comando.md) | k6 as a command-line service with a fixed script (a separate load-lab service was dropped) |
| [0010](docs/adr/0010-execucao-por-qualquer-pessoa-compose-na-raiz.md) | Anyone can run it: root `compose.yaml`, no `make`, no `.env` |
| [0011](docs/adr/0011-carga-de-demonstracao-no-navegador.md) | Demo load generated in the browser, with a client-side cap |
| [0012](docs/adr/0012-rotulo-kind-nas-metricas.md) | `kind` label on database and HTTP metrics |

Index with status and relations: [`docs/adr/README.md`](docs/adr/README.md).

## Known limitations

- **No authentication and a single API instance.** Multi-instance behind a load balancer is on the roadmap; event ids are global (`change_seq`), so a second gateway does not break replay.
- **Redis Pub/Sub is at-most-once.** An event published while a gateway is disconnected from Redis is lost. The gateway detects the gap and sends `reset`, so clients reload the snapshot (ADR 0004).
- **The replay window is short and in memory** (`SSE_REPLAY_WINDOW_SECONDS`, default 120 s, at most `SSE_REPLAY_MAX_EVENTS` = 10,000). Outside it, clients reload the snapshot.
- **Dual write.** The commit to Postgres and the publish to Redis are not atomic; a crash in between loses one event until the next resync. The transactional outbox that closes this gap is out of scope for v0.1.
- **The API is the bottleneck of events mode** at 1,000 streams (about 90% of a core in the reference run).
- **The benchmark shares a host with the system under test**, and numbers vary between machines. The report flags runs where the harness saturates; compare ratios.
- **Event delivery is not measured by k6** (`n/d`); it comes from the screens and `make bench`.
- **The built-in load has no server-side limit.** The cap (a request of up to 2,500 writes/s, 100,000 writes and 60 s per run, one run at a time, 64 requests in flight) is enforced by the browser, because the API has no rate limit. It is a request ceiling: measured on 30/11/2026, the browser sends at most about 1,050 to 1,100 writes/s (a request of 2,500/s gave 1,073/s effective and 5,728 dropped writes in 4 s) and the API CPU reaches about one core; what the browser cannot send is dropped and counted, never queued. For higher rates use `k6-compare`, whose practical ceiling on this machine was about 2,450 writes/s (a request of 2,500/s was an invalid run). `/comparacao` runs both transports at once, so it doubles the load.
- **On Docker Desktop (WSL2) cAdvisor does not expose container names**, so the Grafana "Container CPU" panel is empty on that platform; the CPU in the report comes from `docker stats` and the CPU on screen comes from `/metrics`.
- **CI has not run on GitHub.** The workflows in `.github/workflows` (lint, typecheck, unit, integration, contract, build, E2E, bench-ci, security, CodeQL, release) are written and validated locally, but the hosting account has billing blocked, so they have never been executed there. There is no CI badge on purpose.
- **The interface and the documentation beyond this README are in Portuguese.** WebSocket is discussed in ADR 0001 only; there is no WebSocket implementation.

## Roadmap

- **Next:** run the workflows on GitHub and keep the results public.
- **v0.2:** two API instances behind a proxy, transactional outbox for publishing, nightly large benchmark.
- **v1.0:** optional Redis Streams replay backend, frozen API contract, report history and trend.

Details and exit criteria: [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md).

## Documentation

Start with the [documentation map](docs/README.md). If you are evaluating the work, read the [evaluator's guide](docs/09-guia-do-avaliador.md) (10 minutes). The rest, in Portuguese: [requirements](docs/01-visao-e-requisitos.md), [architecture](docs/02-arquitetura.md), [detailed design](docs/03-design-detalhado.md), [test strategy](docs/04-estrategia-de-testes.md), [security and threats](docs/05-seguranca-e-ameacas.md), [observability and operations](docs/06-observabilidade-e-operacao.md), [development guide](docs/07-guia-de-desenvolvimento.md), [roadmap and risks](docs/08-roadmap-e-riscos.md), [decision history](docs/governance/HISTORICO-E-DECISOES.md), [changelog](CHANGELOG.md).

## Security

This is a **local laboratory**: ports are bound to `127.0.0.1`, there is no authentication, and the development passwords in `compose.yaml` and `.env.example` are public on purpose (they protect nothing). Do not expose it to a network. Reporting a vulnerability: [`SECURITY.md`](SECURITY.md).

## License and authorship

MIT. Copyright (c) 2026 Leonardo Lima. See [LICENSE](LICENSE). Contributions: [CONTRIBUTING.md](.github/CONTRIBUTING.md).

Built by Leonardo Lima.

<sub>um sistema KREV</sub>
