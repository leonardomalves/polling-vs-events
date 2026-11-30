<!--
@author      Leonardo Lima (KREV)
@email       leonardomalvesg@gmail.com
@github      https://github.com/leonardomalves
@project     polling-vs-events
@file        README.md
@description How to run the fixed k6 test (same script in polling and events modes) and what it measures.
Copyright (c) 2026 Leonardo Lima
-->

# k6: the same test in both modes

Only Docker and Docker Compose v2 are needed (no make, Node or `.env`). From the repository root:

```bash
docker compose up -d --build --wait          # the stack
docker compose run --rm k6-compare           # polling, then events, then the table
docker compose run --rm -e CLIENTS=200 -e WRITES_PER_SECOND=10 -e DURATION_SECONDS=30 k6-compare
```

One mode only, with the plain k6 CLI (on Git Bash for Windows prefix the command with `MSYS_NO_PATHCONV=1`):

```bash
docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=events -e CLIENTS=200
```

`k6-compare` runs polling and then events with the **same parameters**, prints a side-by-side table and writes
`results/k6/<mode>-<timestamp>.json` plus `compare-<timestamp>.json` (the directory is not versioned).
It is one repetition; for alternating repetitions and the reference verdict use `make bench`.
All numbers are labelled **"indicativo; a medição de referência é o make bench"**.

## Parameters (numbers only; the script is fixed)

| Variable               | Default | Range    | Meaning                                                           |
| ---------------------- | ------- | -------- | ----------------------------------------------------------------- |
| `MODE`                 | -       | polling, events | `compare.js` only (set by `k6-compare`)                    |
| `CLIENTS`              | 100     | 1..2000  | polling VUs or SSE connections kept open                          |
| `WRITES_PER_SECOND`    | 10      | 1..2500  | constant arrival rate of POST/PATCH (PATCH only priority/description) |
| `DURATION_SECONDS`     | 30      | 10..300  | measurement window                                                |
| `POLL_INTERVAL_MS`     | 2000    | 500..10000 | polling interval (uniform initial delay per client)             |
| `RAMP_SECONDS`         | 10      | 1..600   | effective ramp = max(RAMP_SECONDS, CLIENTS / 200)                 |
| `WARMUP_SECONDS`       | 15      | 5..600   | effective warmup = max(WARMUP_SECONDS, ramp + 5), discarded       |
| `SEED_TICKETS`         | 50      | 1..500   | tickets guaranteed to exist for the PATCH writers                 |
| `WRITE_MIX_CREATE_PCT` | 70      | 0..100   | percentage of POST among the writes                               |
| `API_URL`              | http://api:3000 | -  | API as seen from the compose network                              |

Out-of-range values abort the test before any request (the ranges are safety limits).

## Scale and memory

- **Writers**: above 200 writes/s each iteration sends a batch of up to 25 concurrent writes (`http.batch`), with `rate`
  iterations per `batch` seconds, so the mean rate is exactly `WRITES_PER_SECOND` (`WRITE_BATCH` overrides, 0 = auto).
  VUs follow Little's law: pre-allocated = iterations/s x 50 ms, max = 10x that (at least 50), capped by `K6_MAX_VUS - CLIENTS`.
  Measured at 1000 writes/s: 71 VUs without batching, 31 with batches of 5.
- **Memory**: measured with `docker stats` (about 1.2 MiB per polling VU, 0.6 per SSE VU, up to 2.5 per writer VU when the
  API is saturated). The estimate is printed on refusal; a test whose estimate passes `K6_MEM_BUDGET_MB` (default 1200) is
  refused before any request, with the number of clients that would fit. The compose services run with `mem_limit`
  (`K6_MEM_LIMIT`, 1536m), `cpus` (`K6_CPUS`, 3) and `GOMEMLIMIT`.
- **Honest validity**: a round whose effective write rate (writes the API received per second in the window) or emitted writes
  fall below 99% of the requested ones is INVALID with the reason; the table and JSON show `writes_requested`,
  `writes_emitted` and `writes_effective_per_s` side by side.

## What is measured

- **Database and HTTP load**: deltas of `GET /metrics` between the start and the end of the window (after ramp and
  warmup): `db_queries_total` by `op` and `kind`, `http_requests_total` by `kind`, `process_cpu_seconds_total` (API CPU
  as % of one core), `sse_clients_connected`, `sse_event_lag_seconds` (p95 by histogram interpolation).
- **k6 summary**: writes planned vs emitted (`dropped_iterations`), p95 of write duration, failed requests.
- **Delivery (polling only)**: `Date.now() - updatedAt` of each new item received in the window (p50/p95/p99).
- **Delivery in events mode is not measurable in plain k6**: it does not read an SSE stream event by event, and a
  third-party extension (xk6) is deliberately not used. The table says so (`n/d`); use the `/events` page or `make bench`.
- **Validity of the round**: clients connected >= 99% of the target, writes emitted >= 99% of the planned, 5xx and failed
  requests <= 0.5%, no API counter reset in the window. An invalid round states the reason.
- **SSE as load**: each events VU keeps `GET /stream` open until the end of the test (`http.get` with `timeout` and
  `responseType: 'none'`; the expected timeout does not count as a failure). `sse_clients_connected` on the API confirms it.

## Layout

`scenarios/compare.js` (test), `scenarios/table.js` (comparison), `lib/` (pure logic, tested with `node --test k6/test`
or `make test-k6`), `compare.sh` (entrypoint of `k6-compare`, POSIX sh).
