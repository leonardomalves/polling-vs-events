# polling-vs-events

[![CI](https://github.com/leonardomalves/polling-vs-events/actions/workflows/ci.yml/badge.svg)](https://github.com/leonardomalves/polling-vs-events/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/leonardomalves/polling-vs-events?include_prereleases)](https://github.com/leonardomalves/polling-vs-events/releases)

> English | [Português (Brasil)](README.pt-BR.md)

> Status: **documentation-first (pre-code)**. The design is complete and reviewed; the implementation follows the
> delivery plan in [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md). Every number below marked **to be
> measured** will be produced by this repository itself (`make bench`), never typed in by hand.

## The problem

Dashboards that poll the database every N seconds multiply database load by the number of open clients, and take the
system down at peak. This repository implements the **same real-time ticket panel twice** and ships a reproducible
benchmark that shows how much the database stops suffering when polling is replaced by Redis Pub/Sub + Server-Sent Events.

It is a public lab distilled from a real production case (anonymized; the originating system is not named).

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Open clients"]
    A["Browser /polling"]
    B["Browser /events"]
  end
  subgraph API["apps/api - Fastify"]
    R["REST: POST/PATCH/GET /tickets"]
    G["SSE gateway: GET /stream"]
  end
  DB[("PostgreSQL 16")]
  RD[("Redis 7 - channel tickets.changed")]
  W["Writers (k6)"]

  A -- "GET /tickets?since= every 2 s" --> R
  R -- "SELECT on every poll" --> DB
  W -- "POST / PATCH" --> R
  R -- "INSERT / UPDATE" --> DB
  R -- "PUBLISH after commit" --> RD
  RD -- "SUBSCRIBE" --> G
  G -- "SSE push, Last-Event-ID replay" --> B
  B -. "initial load only: GET /tickets" .-> R
```

- **Mode A (`/polling`)**: the front-end calls `GET /tickets?since=<cursor>` every 2 s (configurable); the API queries Postgres on every call.
- **Mode B (`/events`)**: a write goes to Postgres and is published to `tickets.changed`; the SSE gateway subscribes to the
  channel and pushes the event to connected clients. The database is read only on the initial load.
- A load generator simulates N open clients and M writes per second. Grafana shows database queries/s, CPU, P95 and open
  connections; `make bench` writes `results/report.md` with a side-by-side table.

## Quick start

Requirements: Docker with Compose v2 and `make`. Nothing else is needed to run the stack or the benchmark.

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git
cd polling-vs-events
make up                   # creates .env from .env.example (dev-only values, no secrets) and starts the stack
# without make: cp .env.example .env && docker compose --env-file .env -f infra/docker-compose.yml up -d --build --wait
```

| Service | URL |
| --- | --- |
| Comparison: polling and events side by side, with the benchmark reference (start page) | http://localhost:8090/ |
| Telemetry dashboard (KPIs, event flow and charts of the four golden signals, read from `/metrics`) | http://localhost:8090/telemetry |
| Panel, polling mode | http://localhost:8090/polling |
| Panel, events mode | http://localhost:8090/events |
| API | http://localhost:3000 (`/healthz`, `/readyz`, `/metrics`) |
| Grafana (provisioned dashboard, anonymous viewer) | http://localhost:3001 |
| Prometheus | http://localhost:9090 |

Run the benchmark (the full run is estimated at about 10 minutes; the reduced CI profile at about 2 minutes, both to be confirmed):

```bash
make bench                          # defaults: CLIENTS=1000 WRITES_PER_SECOND=20 POLL_INTERVAL_MS=2000
CLIENTS=5000 make bench             # larger run; the report records the parameter used
make bench-ci                       # reduced profile, same as CI
```

If Docker is not running, `make bench` prints the missing prerequisite and exits with a non-zero code.

## Results

Measured with `make bench` (full profile, 3 alternating repetitions per mode, all valid) on a 16-core Intel i7-10700F with Docker Desktop (WSL2, 3.8 GiB RAM). Median values; full report in [`results/example-report.md`](results/example-report.md). They are valid for this hardware only: compare the ratios, not the absolute values.

| Metric (steady state, 1,000 clients, 20 writes/s) | Polling 2 s | Events (SSE) | Source |
| --- | --- | --- | --- |
| Database queries/s | 520.6 | 20.5 | `pg_stat_statements` |
| Database CPU (% of one core) | 17.6 | 2.4 | Docker Engine stats |
| Open database connections (mean) | 7.7 | 3.5 | `pg_stat_activity` |
| Delivery latency P95, write to client | 1,902 ms | 45 ms | harness, `updatedAt` timestamp |
| API CPU (the cost moves here) | 42.4 | 90.5 | Docker Engine stats |

**Verdicts:** database queries/s reduced by **96.1%** (target ≥ 90%, RNF-001: PASS) and events-mode P95 delivery latency of 45 ms (target < 200 ms, RNF-002: PASS). The measured reduction matches the formula below (96.2%).

**What the numbers hide:** the API pays the fan-out cost. In events mode it used 90% of one core to hold 1,000 open streams, against 42% in polling mode. A single Node process is close to its limit at this size, which is why multi-instance and horizontal scaling are on the roadmap.

**Back-of-the-envelope expectation (formula, not a measurement):** polling issues about `CLIENTS / POLL_INTERVAL` reads per
second regardless of activity, so 1,000 clients at 2 s means about 500 reads/s plus the writes. In events mode steady-state
reads are about zero and the database only sees the writes, so the expected reduction is close to `500 / (500 + 20)`, about 96%.
The benchmark exists to check this, including what it hides: the API pays the fan-out cost.

**Production context (anonymized):** in a real production case, replacing database polling with Redis Pub/Sub + SSE was
reported at 99.9%. `[A DEFINIR: Léo]` which metric that figure refers to and its measurement period must be confirmed before this
sentence is published. The laboratory does not promise the same number.

The report always records the hardware and parameters used, and compares ratios between modes rather than absolute values (RISK-01).

## Decisions

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-sse-vs-websocket.md) | SSE instead of WebSocket: one-way flow, plain HTTP, native reconnection |
| [0002](docs/adr/0002-pubsub-vs-streams.md) | Redis Pub/Sub instead of Streams: simplicity; Streams is the path to durable replay |
| [0003](docs/adr/0003-cursor-por-change-seq.md) | Monotonic `change_seq` cursor instead of timestamps |
| [0004](docs/adr/0004-buffer-de-replay-no-gateway.md) | In-memory replay buffer in the gateway with a coverage floor |
| [0005](docs/adr/0005-metodologia-do-benchmark.md) | Benchmark methodology: DB-side counting, same client harness for both modes |
| [0006](docs/adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | Plain `pg` without ORM; pnpm monorepo |

Full documentation (Portuguese): [requirements](docs/01-visao-e-requisitos.md), [architecture](docs/02-arquitetura.md),
[detailed design](docs/03-design-detalhado.md), [test strategy](docs/04-estrategia-de-testes.md),
[security](docs/05-seguranca-e-ameacas.md), [observability](docs/06-observabilidade-e-operacao.md),
[development guide](docs/07-guia-de-desenvolvimento.md), [roadmap and risks](docs/08-roadmap-e-riscos.md),
[decision history](docs/governance/HISTORICO-E-DECISOES.md).

## Known limitations

- **No authentication and a single API instance.** Multi-instance behind a load balancer is on the roadmap; the design
  already uses globally consistent event IDs so a second gateway does not break replay.
- **Redis Pub/Sub is at-most-once.** An event published while a gateway is disconnected from Redis is lost. The gateway
  detects the gap and tells clients to `reset` (reload the snapshot) instead of pretending nothing happened (RISK-02, ADR-0004).
- **The replay window is short and in memory** (`SSE_REPLAY_WINDOW_SECONDS`, default 120). Outside it, clients reload the snapshot.
- **Dual write.** Commit to Postgres and publish to Redis are not atomic; a crash in between loses one event until the next
  resync. The transactional outbox that closes this gap is intentionally out of scope for v0.1.
- **Local benchmarks vary between machines** (RISK-01). Compare ratios and read the hardware section of the report.
- **The load harness shares the host with the system under test**, which adds contention (RISK-03); the report flags runs where the harness saturates.
- WebSocket is discussed only in ADR-0001; there is no WebSocket implementation.

## Roadmap

- **v0.1.0**: both modes, load generator, provisioned Grafana, `make bench` with `results/report.md`, SSE reconnection with `Last-Event-ID`, CI with reduced bench, ADRs 0001 to 0006.
- **v0.2**: two API instances behind a proxy, transactional outbox for publishing, nightly large benchmark in CI.
- **v1.0**: optional Redis Streams replay backend, frozen API contract, report history and trend.

Details and exit criteria: [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md).

## License

MIT. Copyright (c) 2026 Leonardo Lima. See [LICENSE](LICENSE). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).
