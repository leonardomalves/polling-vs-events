# 07. Guia de desenvolvimento

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Descreve o repositório **como será implementado**; os arquivos citados ainda não existem (documentação primeiro).
Os blocos de código são a especificação de cada arquivo e devem ser consistentes com `02` e `03`.

## 1. Pré-requisitos

| Ferramenta | Versão | Para quê | Obrigatória para |
| --- | --- | --- | --- |
| Docker com Compose v2 | Engine e Compose atuais | Stack, benchmark, Testcontainers | Rodar a stack e o `make bench` |
| `make` | GNU Make | Atalhos | Idem (Windows: via WSL ou Git Bash) |
| Node.js | 22 LTS (`.nvmrc` = `22`) | Desenvolvimento e testes | Desenvolver |
| pnpm | fixado em `packageManager` (via Corepack) | Monorepo | Desenvolver |
| Git | recente | Controle de versão | Contribuir |

Para **só rodar** o laboratório e o benchmark, bastam Docker e `make` (RNF-003). Node e pnpm são necessários apenas para desenvolver.

## 2. Estrutura do repositório

Baseada na estrutura do dossiê, com as adições necessárias marcadas.

```
polling-vs-events/
├─ .github/
│  ├─ actions/setup/action.yml        # (adição) Node + pnpm + cache, reutilizado pelos jobs
│  ├─ workflows/
│  │  ├─ ci.yml                       # lint, typecheck, unit, integration, contract, build, e2e, bench-ci, security
│  │  ├─ codeql.yml                   # análise estática semanal e em PR
│  │  ├─ release.yml                  # tag vX.Y.Z -> GitHub Release com relatório e SBOM
│  │  └─ nightly.yml                  # (v0.2) CLIENTS=5000, bench completo, caos
│  ├─ ISSUE_TEMPLATE/
│  │  ├─ bug_report.yml
│  │  ├─ feature_request.yml
│  │  └─ config.yml
│  ├─ pull_request_template.md
│  ├─ dependabot.yml
│  └─ CODEOWNERS
├─ apps/
│  ├─ web/                            # React + Vite: /comparacao, /polling, /events, /telemetry (ADR 0008)
│  │  ├─ Dockerfile                   # build do Vite (com o gate de bundle) e nginx; sem .map na imagem
│  │  ├─ nginx.conf                   # CSP rígida (sem unsafe-inline) e cabeçalhos de segurança
│  │  ├─ scripts/                     # check-bundle-size.mjs, sync-benchmark-reference.mjs
│  │  ├─ vite.config.ts
│  │  └─ src/
│  │     ├─ main.tsx                  # entrada; ordem dos CSS é verificada pelo gate de bundle
│  │     ├─ app/                      # Layout (AppShell), router com React.lazy: / -> /comparacao
│  │     ├─ ui/                       # tokens.css (@layer), primitivas (Button, Tabs, Chip...) e padrões
│  │     │  └─ patterns/              # PageHeader, KpiCard, KpiStrip, ChartCard, DataTable, FoldGrid, AppShell
│  │     ├─ charts/                   # LineChart, BarChart, Sparkline, Gauge (SVG próprio, medem o contêiner)
│  │     ├─ features/compare/         # /comparacao: dois painéis, gráfico acumulado, referência do benchmark
│  │     ├─ features/telemetry/       # /telemetry: telemetryView.ts (puro), KPIs, fluxo, gráficos, abas
│  │     ├─ features/tickets/         # TicketsPage (polling e eventos), useTicketsFeed, tabela, KPIs
│  │     ├─ domain/                   # puro, sem I/O: ticketStore, prometheus, histogram, thresholds, format...
│  │     └─ lib/                      # api.ts, hooks de coleta (useTelemetry, polling, eventos)
│  └─ api/                            # Fastify: REST + gateway SSE
│     ├─ Dockerfile
│     ├─ openapi.yaml                 # contrato (03, seção 2)
│     ├─ migrations/0001_init.sql
│     ├─ src/
│     │  ├─ main.ts                   # entrypoint, sinais, encerramento gracioso
│     │  ├─ app.ts                    # buildApp(deps): fábrica testável
│     │  ├─ config.ts                 # leitura e validação das variáveis (03, seção 8.1)
│     │  ├─ domain/                   # SEM I/O: ticket.ts, cursor.ts, replayBuffer.ts, sseFrame.ts
│     │  ├─ db/                       # pool.ts, migrate.ts, seed.ts, ticketsRepo.ts
│     │  ├─ events/                   # publisher.ts, subscriber.ts, gateway.ts
│     │  ├─ http/                     # routes/tickets.ts, routes/stream.ts, routes/health.ts, errors.ts
│     │  └─ observability/metrics.ts
│     └─ test/                        # unit/, integration/, contract/, fixtures/, helpers/
├─ bench/
│  ├─ Dockerfile                      # Node 22 + binário do k6
│  ├─ k6/
│  │  ├─ writer.js                    # constant-arrival-rate de POST e PATCH
│  │  └─ polling-clients.js           # validação cruzada opcional do harness
│  ├─ src/
│  │  ├─ main.ts                      # orquestrador (03, seção 9; 02, fluxo 6.6)
│  │  ├─ config.ts
│  │  ├─ preflight.ts                 # verificações e mensagens (UT-063)
│  │  ├─ seed.ts
│  │  ├─ clients/pollingClients.ts
│  │  ├─ clients/sseClients.ts        # undici + worker_threads
│  │  ├─ samplers/                    # pgStats.ts, dockerStats.ts, apiMetrics.ts
│  │  ├─ stats/                       # percentile.ts, reduction.ts (domínio, testado)
│  │  └─ report/                      # schema.ts, render.ts (domínio, testado)
│  └─ test/
├─ e2e/                               # (adição) Playwright
│  ├─ playwright.config.ts
│  ├─ support/flakyProxy.ts
│  └─ tests/                          # E2E-001 a E2E-005, OT-001, OT-002
├─ infra/
│  ├─ docker-compose.yml
│  ├─ postgres/init/01-init.sql       # papéis e extensão
│  ├─ prometheus/{prometheus.yml,alerts.yml}
│  └─ grafana/
│     ├─ provisioning/datasources/prometheus.yml
│     ├─ provisioning/dashboards/dashboards.yml
│     └─ dashboards/pve-overview.json
├─ docs/
│  ├─ 01-visao-e-requisitos.md ... 08-roadmap-e-riscos.md
│  ├─ adr/                            # 0001 a 0006 e README.md
│  └─ governance/HISTORICO-E-DECISOES.md
├─ results/
│  ├─ .gitkeep
│  ├─ example-report.md               # relatório de exemplo versionado (regenerado na v0.1.0)
│  └─ (report.md, report.json, raw/)  # gerados; no .gitignore
├─ scripts/
│  ├─ bench.sh                        # (adição) preflight + compose + códigos de saída
│  └─ release-notes.mjs               # (adição) extrai as notas da versão do CHANGELOG
├─ Makefile
├─ .env.example
├─ .editorconfig  .gitignore  .dockerignore  .nvmrc  .prettierrc  .prettierignore
├─ commitlint.config.js  eslint.config.js  tsconfig.base.json
├─ package.json  pnpm-workspace.yaml  pnpm-lock.yaml
├─ CONTRIBUTING.md  CHANGELOG.md  SECURITY.md  LICENSE
└─ README.md  README.pt-BR.md
```

## 3. Setup em um comando

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git && cd polling-vs-events && make setup up
```

`make setup` instala dependências (`pnpm install --frozen-lockfile`) e cria `.env` a partir de `.env.example` se não existir. `make up` constrói e sobe a stack e **espera os
`healthcheck`** (`docker compose up -d --build --wait`). Ao terminar, imprime as URLs. Meta: painel acessível em menos de 5 minutos em máquina limpa (RNF-007; a medir).

Para **só rodar o benchmark**, sem Node: `make bench` (não precisa de `make setup`; ele cria o `.env` se faltar).

## 4. Makefile

```makefile
SHELL := /bin/bash
.DEFAULT_GOAL := help

COMPOSE := docker compose --env-file .env -f infra/docker-compose.yml

.PHONY: help setup env up down logs ps seed dev lint format typecheck test test-unit test-integration \
        contract build test-e2e bench bench-ci bench-crosscheck chaos report clean

help: ## Lista os alvos
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-18s %s\n", $$1, $$2}'

env:
	@[ -f .env ] || cp .env.example .env

setup: env ## Instala dependências e cria .env
	pnpm install --frozen-lockfile

up: env ## Sobe a stack (Postgres, Redis, API, web, Prometheus, Grafana) e espera ficar saudável
	$(COMPOSE) up -d --build --wait
	@echo "Painel:     http://localhost:8090/polling  e  /events"
	@echo "API:        http://localhost:3000"
	@echo "Grafana:    http://localhost:3001  (dashboard 'Polling vs Events')"
	@echo "Prometheus: http://localhost:9090"

down: env ## Para a stack (mantém volumes)
	$(COMPOSE) down

clean: env ## Para a stack e remove volumes e resultados gerados
	$(COMPOSE) --profile bench down -v --remove-orphans
	rm -rf results/report.md results/report.json results/raw

logs: env ## Segue os logs da API
	$(COMPOSE) logs -f api

ps: env ## Estado dos serviços
	$(COMPOSE) ps

seed: ## Semeia 200 tickets sintéticos (determinístico)
	pnpm --filter @pve/api run seed

dev: ## API e web em modo desenvolvimento (precisa de Postgres e Redis no ar)
	$(COMPOSE) up -d --wait postgres redis
	pnpm -r --parallel --filter @pve/api --filter @pve/web run dev

lint: ## ESLint e Prettier (check)
	pnpm run lint

format: ## Formata o código
	pnpm run format

typecheck: ## tsc --noEmit em todos os pacotes
	pnpm -r run typecheck

test-unit: ## Unitários e de propriedade, com cobertura
	pnpm -r run test:unit

test-integration: ## Integração (Testcontainers; precisa de Docker)
	pnpm -r run test:integration

contract: ## Lint do OpenAPI e testes de contrato
	pnpm exec redocly lint apps/api/openapi.yaml
	pnpm --filter @pve/api run test:contract

test: test-unit test-integration contract ## Todos os testes exceto E2E e bench

build: ## Build dos pacotes
	pnpm -r run build

test-e2e: up ## Playwright contra a stack em compose
	pnpm --filter @pve/e2e run test

bench: env ## Benchmark completo; escreve results/report.md
	./scripts/bench.sh

bench-ci: env ## Benchmark reduzido (o mesmo do CI)
	BENCH_PROFILE=ci ./scripts/bench.sh

bench-crosscheck: up ## Valida o harness de polling com k6 (até 1000 VUs)
	$(COMPOSE) --profile bench run --rm --entrypoint k6 bench run /app/bench/k6/polling-clients.js

chaos: env ## Cenários de caos CH-001 a CH-003
	BENCH_SCENARIO=chaos ./scripts/bench.sh

report: ## Mostra o último relatório
	@cat results/report.md
```

Observação: o `make` devolve sempre código 2 quando uma receita falha, qualquer que seja o código do comando. Por isso a lógica de saída fica em `scripts/bench.sh`, que o `make` apenas invoca;
quem precisar distinguir 2, 3 e 4 chama o script direto. O critério de US-001-CA-02 ("código de saída ≠ 0") vale nos dois caminhos.

`scripts/bench.sh`:

```bash
#!/usr/bin/env bash
# Preflight, subida da stack e execução do orquestrador. Códigos: 0 ok, 2 pré-requisito, 3 veredito, 4 falha interna.
set -u

fail() { echo "ERRO: $1" >&2; exit 2; }

command -v docker >/dev/null 2>&1 || fail "docker não encontrado no PATH. Instale o Docker e tente de novo."
docker info >/dev/null 2>&1       || fail "o Docker não está em execução. Inicie o Docker e rode o comando de novo."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 não encontrado ('docker compose version')."
[ -f .env ] || cp .env.example .env

COMPOSE="docker compose --env-file .env -f infra/docker-compose.yml"

for port in 3000 8090 3001 9090; do
  if (command -v lsof >/dev/null 2>&1 && lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1) && ! $COMPOSE ps --status running | grep -q pve; then
    fail "a porta $port está ocupada por outro processo. Libere-a ou ajuste o mapeamento em infra/docker-compose.yml."
  fi
done

$COMPOSE up -d --build --wait || { echo "ERRO: a stack não subiu saudável. Veja: $COMPOSE logs" >&2; exit 4; }
$COMPOSE --profile bench run --rm --build bench
code=$?
case "$code" in
  0|3) exit "$code" ;;
  *)   echo "ERRO: falha interna do orquestrador (código $code)." >&2; exit 4 ;;
esac
```

## 5. Docker Compose

`infra/docker-compose.yml` (caminhos relativos ao próprio arquivo). Versões de imagem são fixas; as marcadas com `[a confirmar]` entram em AD-03.

```yaml
name: pve

x-restart: &restart
  restart: unless-stopped

services:
  postgres:
    <<: *restart
    image: postgres:16-alpine
    container_name: pve-postgres
    environment:
      POSTGRES_DB: pve
      POSTGRES_USER: pve_admin
      POSTGRES_PASSWORD: ${POSTGRES_ADMIN_PASSWORD:-pve_admin_dev}
    command:
      - postgres
      - -c
      - shared_preload_libraries=pg_stat_statements
      - -c
      - pg_stat_statements.track=top
      - -c
      - pg_stat_statements.max=5000
      - -c
      - max_connections=200
    volumes:
      - pve_pgdata:/var/lib/postgresql/data
      - ./postgres/init:/docker-entrypoint-initdb.d:ro
    ports:
      - "127.0.0.1:5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U pve_admin -d pve"]
      interval: 5s
      timeout: 3s
      retries: 20

  redis:
    <<: *restart
    image: redis:7-alpine
    container_name: pve-redis
    command: ["redis-server", "--save", "", "--appendonly", "no"]
    ports:
      - "127.0.0.1:6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 20

  api:
    <<: *restart
    build:
      context: ..
      dockerfile: apps/api/Dockerfile
    container_name: pve-api
    depends_on:
      postgres: { condition: service_healthy }
      redis: { condition: service_healthy }
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://pve_app:${POSTGRES_APP_PASSWORD:-pve_app_dev}@postgres:5432/pve
      MIGRATE_DATABASE_URL: postgres://pve_admin:${POSTGRES_ADMIN_PASSWORD:-pve_admin_dev}@postgres:5432/pve
      REDIS_URL: redis://redis:6379
      CORS_ORIGINS: http://localhost:8090,http://localhost:5173
      LOG_LEVEL: ${LOG_LEVEL:-info}
      SSE_MAX_CONNECTIONS: ${SSE_MAX_CONNECTIONS:-10000}
      SSE_REPLAY_WINDOW_SECONDS: ${SSE_REPLAY_WINDOW_SECONDS:-120}
      SSE_REPLAY_MAX_EVENTS: ${SSE_REPLAY_MAX_EVENTS:-10000}
      DB_POOL_MAX: ${DB_POOL_MAX:-20}
    ulimits:
      nofile: { soft: 65536, hard: 65536 }
    ports:
      - "127.0.0.1:3000:3000"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 20

  web:
    <<: *restart
    build:
      context: ..
      dockerfile: apps/web/Dockerfile
      args:
        VITE_API_BASE_URL: http://localhost:3000
        VITE_POLLING_INTERVAL_MS: ${VITE_POLLING_INTERVAL_MS:-2000}
        VITE_EVENTS_RESYNC_SECONDS: ${VITE_EVENTS_RESYNC_SECONDS:-0}
        VITE_RESET_JITTER_MS: ${VITE_RESET_JITTER_MS:-2000}
    container_name: pve-web
    ports:
      - "127.0.0.1:8090:80"

  prometheus:
    <<: *restart
    image: prom/prometheus:v2.54.1   # [a confirmar]
    container_name: pve-prometheus
    command: ["--config.file=/etc/prometheus/prometheus.yml", "--storage.tsdb.retention.time=2d"]
    volumes:
      - ./prometheus/prometheus.yml:/etc/prometheus/prometheus.yml:ro
      - ./prometheus/alerts.yml:/etc/prometheus/alerts.yml:ro
      - pve_promdata:/prometheus
    ports:
      - "127.0.0.1:9090:9090"

  grafana:
    <<: *restart
    image: grafana/grafana:11.2.0   # [a confirmar]
    container_name: pve-grafana
    environment:
      GF_SECURITY_ADMIN_PASSWORD: ${GRAFANA_ADMIN_PASSWORD:-admin}
      GF_AUTH_ANONYMOUS_ENABLED: "true"
      GF_AUTH_ANONYMOUS_ORG_ROLE: Viewer
      GF_USERS_DEFAULT_THEME: dark
    volumes:
      - ./grafana/provisioning:/etc/grafana/provisioning:ro
      - ./grafana/dashboards:/var/lib/grafana/dashboards:ro
    depends_on: [prometheus]
    ports:
      - "127.0.0.1:3001:3000"

  postgres-exporter:
    <<: *restart
    image: prometheuscommunity/postgres-exporter:v0.15.0   # [a confirmar]
    container_name: pve-postgres-exporter
    environment:
      DATA_SOURCE_NAME: postgresql://pve_monitor:${POSTGRES_MONITOR_PASSWORD:-pve_monitor_dev}@postgres:5432/pve?sslmode=disable
    depends_on:
      postgres: { condition: service_healthy }

  redis-exporter:
    <<: *restart
    image: oliver006/redis_exporter:v1.62.0   # [a confirmar]
    container_name: pve-redis-exporter
    environment:
      REDIS_ADDR: redis://redis:6379
    depends_on:
      redis: { condition: service_healthy }

  cadvisor:
    <<: *restart
    image: gcr.io/cadvisor/cadvisor:v0.49.1   # [a confirmar]; montagens podem variar no Docker Desktop
    container_name: pve-cadvisor
    privileged: true
    volumes:
      - /:/rootfs:ro
      - /var/run:/var/run:ro
      - /sys:/sys:ro
      - /var/lib/docker/:/var/lib/docker:ro

  bench:
    profiles: ["bench"]
    build:
      context: ..
      dockerfile: bench/Dockerfile
      args:
        K6_VERSION: "0.54.0"   # [a confirmar]
    container_name: pve-bench
    depends_on:
      api: { condition: service_healthy }
    environment:
      BENCH_PROFILE: ${BENCH_PROFILE:-full}
      BENCH_SCENARIO: ${BENCH_SCENARIO:-bench}
      CLIENTS: ${CLIENTS:-}
      WRITES_PER_SECOND: ${WRITES_PER_SECOND:-}
      POLL_INTERVAL_MS: ${POLL_INTERVAL_MS:-}
      DURATION_SECONDS: ${DURATION_SECONDS:-}
      WARMUP_SECONDS: ${WARMUP_SECONDS:-}
      BENCH_REPEATS: ${BENCH_REPEATS:-}
      BENCH_ENFORCE: ${BENCH_ENFORCE:-}
      BENCH_API_URL: http://api:3000
      BENCH_DATABASE_URL: postgres://pve_admin:${POSTGRES_ADMIN_PASSWORD:-pve_admin_dev}@postgres:5432/pve
    volumes:
      - ../results:/results
      - /var/run/docker.sock:/var/run/docker.sock
    ulimits:
      nofile: { soft: 65536, hard: 65536 }

volumes:
  pve_pgdata:
  pve_promdata:
```

Convenções: variáveis vazias (`${CLIENTS:-}`) são tratadas pelo orquestrador como "não definida" (usa o padrão da tabela 8.3 de `03` ou o do perfil `ci`).
Nota de implementação: a API usa `MIGRATE_DATABASE_URL` (papel `pve_admin`) **apenas** durante a migração na partida e depois a descarta; o pool de execução usa só `DATABASE_URL`
(`pve_app`), conforme T-14. A variável está na tabela 8.1 de `03` e só é lida quando `MIGRATE_ON_START=true`.

`infra/postgres/init/01-init.sql` (executa como `pve_admin` no banco `pve`; as senhas são valores de desenvolvimento públicos):

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE ROLE pve_app     LOGIN PASSWORD 'pve_app_dev';
CREATE ROLE pve_monitor LOGIN PASSWORD 'pve_monitor_dev';
GRANT pg_monitor TO pve_monitor;

GRANT CONNECT ON DATABASE pve TO pve_app, pve_monitor;
GRANT USAGE ON SCHEMA public TO pve_app;
```

## 6. `.env.example`

```dotenv
# Valores de DESENVOLVIMENTO. Não são segredos. Troque antes de expor qualquer porta fora da máquina local.
POSTGRES_ADMIN_PASSWORD=pve_admin_dev
POSTGRES_APP_PASSWORD=pve_app_dev
POSTGRES_MONITOR_PASSWORD=pve_monitor_dev
GRAFANA_ADMIN_PASSWORD=admin
LOG_LEVEL=info

# Front (variáveis de build)
VITE_POLLING_INTERVAL_MS=2000
VITE_EVENTS_RESYNC_SECONDS=0
VITE_RESET_JITTER_MS=2000

# Benchmark (vazio = padrão da tabela 8.3 de docs/03; sobrescreva na linha de comando: CLIENTS=5000 make bench)
CLIENTS=
WRITES_PER_SECOND=
POLL_INTERVAL_MS=
DURATION_SECONDS=
WARMUP_SECONDS=
BENCH_REPEATS=
```

Observação: as senhas do `.env` só mudam as variáveis de interpolação do compose; o `01-init.sql` fixa as senhas dos papéis na criação do banco. Para trocá-las de fato,
rode `make clean` e recrie os papéis ajustando o script. `[A DEFINIR: Léo]` se vale transformar o init em script shell que leia as variáveis (v0.2).

## 7. Convenções

### 7.1 Conventional Commits

Formato `tipo(escopo): descrição no imperativo`, corpo explicando o **porquê**, rodapé `BREAKING CHANGE:` quando houver.

| Tipo | Uso |
| --- | --- |
| `feat` | Funcionalidade nova (sobe MINOR) |
| `fix` | Correção (sobe PATCH) |
| `perf` | Melhoria de desempenho |
| `docs` | Só documentação |
| `test` | Só testes |
| `refactor` | Sem mudança de comportamento |
| `build`, `ci`, `chore` | Build, pipeline, manutenção |

Escopos: `api`, `web`, `bench`, `infra`, `docs`, `ci`, `deps`, `e2e`. Commit que muda decisão registra o ADR e a linha do histórico no mesmo commit.

`commitlint.config.js`:

```js
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [2, 'always', ['api', 'web', 'bench', 'infra', 'docs', 'ci', 'deps', 'e2e']],
    'subject-case': [2, 'never', ['upper-case', 'pascal-case', 'start-case']],
    'body-max-line-length': [1, 'always', 120],
  },
};
```

### 7.2 Branches, PRs e versionamento

- Desenvolvimento *trunk-based*: `main` sempre verde e protegida (PR, CI obrigatório, histórico linear); branches curtas `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- Merge por *squash* com o título do PR em Conventional Commits.
- SemVer: antes da `1.0.0` mudanças incompatíveis sobem MINOR e correções PATCH; a `1.0.0` congela o contrato de API (`openapi.yaml`) e as métricas documentadas. A versão de `openapi.yaml` (`info.version`) acompanha a do pacote `@pve/api`.
- Tags anotadas `vX.Y.Z`; `CHANGELOG.md` no formato Keep a Changelog.

### 7.3 Lint, formatação e TypeScript

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "exactOptionalPropertyTypes": true,
    "forceConsistentCasingInFileNames": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "sourceMap": true
  }
}
```

`apps/web/tsconfig.json` estende o base e sobrescreve `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"lib": ["ES2023", "DOM", "DOM.Iterable"]`, `"jsx": "react-jsx"`, `"noEmit": true`.

`eslint.config.js` (flat config):

```js
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', 'results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-floating-promises': 'off', // ligar com type-aware lint quando o projeto existir
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // o domínio não pode depender de I/O (02, seção 4)
    files: ['apps/api/src/domain/**', 'apps/web/src/domain/**', 'bench/src/stats/**', 'bench/src/report/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['pg', 'ioredis', 'fastify', 'fastify/*', 'undici', 'node:fs', 'node:net', 'react'] }],
    },
  },
  {
    files: ['apps/web/src/**/*.tsx'],
    plugins: { react },
    rules: { 'react/no-danger': 'error' }, // T-08: sem dangerouslySetInnerHTML
  },
);
```

`.prettierrc`: `{ "printWidth": 100, "singleQuote": true, "trailingComma": "all" }`. `.editorconfig`: UTF-8, LF, 2 espaços, newline final.

### 7.4 Scripts do `package.json` raiz

```json
{
  "name": "polling-vs-events",
  "private": true,
  "packageManager": "pnpm@<versão fixada>",
  "engines": { "node": ">=22" },
  "scripts": {
    "lint": "eslint . && prettier --check .",
    "format": "prettier --write .",
    "prepare": "husky"
  },
  "devDependencies": {
    "@commitlint/cli": "*",
    "@commitlint/config-conventional": "*",
    "@eslint/js": "*",
    "@redocly/cli": "*",
    "eslint": "*",
    "eslint-plugin-react": "*",
    "husky": "*",
    "prettier": "*",
    "typescript": "*",
    "typescript-eslint": "*"
  }
}
```

As versões exatas ficam no `pnpm-lock.yaml` e `packageManager` recebe a versão do pnpm no dia da implementação (`[A DEFINIR: Léo]`, junto de AD-03). `pnpm-workspace.yaml`:

```yaml
packages:
  - "apps/*"
  - "bench"
  - "e2e"
```

Pacotes: `@pve/api`, `@pve/web`, `@pve/bench`, `@pve/e2e`; cada um com os scripts `dev`, `build`, `typecheck`, `test:unit`, `test:integration`, `test:contract` conforme aplicável (usados pelo Makefile).

### 7.5 Dockerfiles (especificação)

`apps/api/Dockerfile`:

```dockerfile
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @pve/api run build \
 && pnpm --filter @pve/api deploy --prod /out   # [a confirmar] flags do deploy na versão do pnpm fixada

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/ ./
COPY apps/api/migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

`bench/Dockerfile`:

```dockerfile
ARG K6_VERSION
FROM grafana/k6:${K6_VERSION} AS k6

FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @pve/bench run build && pnpm --filter @pve/bench deploy --prod /out

FROM node:22-slim
WORKDIR /app/bench
COPY --from=k6 /usr/bin/k6 /usr/bin/k6      # [a confirmar] caminho do binário na imagem
COPY --from=build /out/ ./
COPY bench/k6 ./k6
ENTRYPOINT ["node", "dist/main.js"]
```

`apps/web/Dockerfile`: estágio Node que roda `pnpm --filter @pve/web build` com `ARG VITE_*` repassados ao ambiente, e estágio `nginx:stable-alpine` que copia `dist/` e `nginx.conf`.

## 8. Workflows de GitHub Actions

Ação local `.github/actions/setup/action.yml`:

```yaml
name: setup
description: Node 22, pnpm e cache
runs:
  using: composite
  steps:
    - uses: pnpm/action-setup@v4
    - uses: actions/setup-node@v4
      with:
        node-version-file: .nvmrc
        cache: pnpm
    - run: pnpm install --frozen-lockfile
      shell: bash
```

`.github/workflows/ci.yml`:

```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: ./.github/actions/setup
      - run: pnpm run lint
      - name: commitlint (PR)
        if: github.event_name == 'pull_request'
        run: pnpm exec commitlint --from "${{ github.event.pull_request.base.sha }}" --to "${{ github.event.pull_request.head.sha }}"

  typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm -r run typecheck

  unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm -r run test:unit            # falha se a cobertura do domínio ficar abaixo de 70%
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: coverage
          path: "**/coverage/lcov.info"

  integration:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm -r run test:integration     # Testcontainers usa o Docker do runner

  contract:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm exec redocly lint apps/api/openapi.yaml
      - run: pnpm --filter @pve/api run test:contract

  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: pnpm -r run build
      - run: cp -n .env.example .env && docker compose --env-file .env -f infra/docker-compose.yml build

  e2e:
    needs: [build]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - uses: ./.github/actions/setup
      - run: make up
      - run: pnpm --filter @pve/e2e exec playwright install --with-deps chromium
      - run: pnpm --filter @pve/e2e run test
      - name: Verifica provisionamento do Grafana e alvos do Prometheus (OT-001, OT-002)
        run: pnpm --filter @pve/e2e run test:ops
      - name: promtool (OT-003)
        run: docker run --rm --entrypoint promtool -v "$PWD/infra/prometheus:/rules:ro" prom/prometheus:v2.54.1 check rules /rules/alerts.yml
      - name: Logs em caso de falha
        if: failure()
        run: docker compose --env-file .env -f infra/docker-compose.yml logs --no-color --tail 300
      - if: always()
        run: make down

  bench-ci:
    needs: [build]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }
      - run: make bench-ci
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: bench-report
          path: results/

  security:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: ./.github/actions/setup
      - run: pnpm audit --prod --audit-level=high
      - uses: gitleaks/gitleaks-action@v2
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - run: cp -n .env.example .env && docker compose --env-file .env -f infra/docker-compose.yml build api web
      - uses: aquasecurity/trivy-action@0.28.0       # [a confirmar] versão
        with:
          image-ref: pve-api
          severity: CRITICAL
          ignore-unfixed: true
          exit-code: "1"
      - uses: anchore/sbom-action@v0
        with:
          format: spdx-json
          artifact-name: sbom.spdx.json
```

Notas:

- `bench-ci` roda o benchmark reduzido (`BENCH_PROFILE=ci`, `BENCH_ENFORCE=true`): o job falha se a redução ficar abaixo de `BENCH_MIN_REDUCTION_PCT` ou o P95 acima de `BENCH_MAX_P95_MS` (8.4 de `03`), ou se o relatório não for gerado (RNF-003).
- O nome da imagem usada no Trivy (`pve-api`) depende do nome que o Compose dá à imagem construída (`<projeto>-<serviço>`, aqui `pve-api`); `[a confirmar]` na implementação.
- Os jobs `e2e` e `bench-ci` rodam depois do `build` para falhar cedo.

`.github/workflows/codeql.yml` (resumo): `on: [pull_request, push (main), schedule semanal]`, `permissions: security-events: write`, ações `github/codeql-action/init@v3`, `autobuild` não necessário para JS/TS, `analyze@v3`, linguagem `javascript-typescript`.

`.github/workflows/release.yml`:

```yaml
name: release

on:
  push:
    tags: ["v*.*.*"]

permissions:
  contents: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./.github/actions/setup
      - run: pnpm run lint && pnpm -r run typecheck && pnpm -r run test:unit && pnpm -r run build
      - name: Extrai as notas da versão do CHANGELOG
        run: node scripts/release-notes.mjs "${GITHUB_REF_NAME#v}" > RELEASE_NOTES.md
      - uses: anchore/sbom-action@v0
        with:
          format: spdx-json
          artifact-name: sbom.spdx.json
      - uses: softprops/action-gh-release@v2
        with:
          body_path: RELEASE_NOTES.md
          files: |
            results/example-report.md
            sbom.spdx.json
```

`scripts/release-notes.mjs` (extrai do `CHANGELOG.md` a seção da versão) é uma adição prevista na estrutura (`scripts/`).

`.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: "/"
    schedule: { interval: weekly }
    groups:
      npm-minor-patch:
        update-types: [minor, patch]
    commit-message: { prefix: "chore(deps)" }
  - package-ecosystem: docker
    directories: ["/apps/api", "/apps/web", "/bench"]
    schedule: { interval: weekly }
    commit-message: { prefix: "chore(deps)" }
  - package-ecosystem: docker-compose
    directory: "/infra"
    schedule: { interval: weekly }
    commit-message: { prefix: "chore(deps)" }
  - package-ecosystem: github-actions
    directory: "/"
    schedule: { interval: weekly }
    commit-message: { prefix: "ci(deps)" }
```

## 9. Templates

`.github/pull_request_template.md`:

```markdown
## O que muda e por quê
<!-- O porquê importa mais que o quê. Link para a issue. -->

## Critérios de aceite atendidos
<!-- Liste cada critério (ex.: US-002-CA-03) e o teste que o prova (ex.: UT-050, E2E-003). -->

## Checklist
- [ ] `make lint typecheck test` passam; cobertura do domínio ≥ 70%
- [ ] Documentação e `CHANGELOG.md` (Unreleased) atualizados
- [ ] Decisão de arquitetura? ADR e `docs/governance/HISTORICO-E-DECISOES.md` atualizados
- [ ] Sem segredo, dado pessoal ou número de benchmark escrito à mão
- [ ] Resultado novo de benchmark anexa o `results/report.md` gerado pelo repositório
```

`.github/ISSUE_TEMPLATE/feature_request.yml`:

```yaml
name: Funcionalidade ou melhoria
description: Proponha algo com critérios de aceite verificáveis
labels: [enhancement]
body:
  - type: textarea
    id: story
    attributes:
      label: História
      description: "Como <persona>, quero <ação>, para <benefício>."
    validations: { required: true }
  - type: textarea
    id: acceptance
    attributes:
      label: Critérios de aceite (Dado/Quando/Então)
      description: Cubra o caminho feliz, o erro e o limite.
    validations: { required: true }
  - type: textarea
    id: risk
    attributes:
      label: Risco e impacto em requisitos existentes (RF/RNF/ADR)
```

`.github/ISSUE_TEMPLATE/bug_report.yml`:

```yaml
name: Bug
description: Relate um comportamento incorreto
labels: [bug]
body:
  - type: textarea
    id: steps
    attributes: { label: Passos para reproduzir }
    validations: { required: true }
  - type: textarea
    id: expected
    attributes: { label: Esperado }
    validations: { required: true }
  - type: textarea
    id: actual
    attributes: { label: Obtido }
    validations: { required: true }
  - type: dropdown
    id: severity
    attributes:
      label: Severidade
      options: [Crítica, Alta, Média, Baixa]
    validations: { required: true }
  - type: textarea
    id: env
    attributes:
      label: Ambiente
      description: SO, versão do Docker, parâmetros do bench e trecho do results/report.md (seção de hardware).
```

`.github/ISSUE_TEMPLATE/config.yml`: `blank_issues_enabled: false` e `contact_links` apontando para o aviso de segurança (`SECURITY.md`).

## 10. Guia de contribuição

O resumo está no [`CONTRIBUTING.md`](../CONTRIBUTING.md). Pontos de engenharia:

1. **Domínio sem I/O**: lógica nova de replay, validação ou cálculo entra em `domain/` (ou `stats/`, `report/`) com testes unitários; o ESLint barra imports de I/O ali.
2. **SQL só em `ticketsRepo.ts`**, uma instrução por consulta, nomeada e contada em `db_queries_total` (03, seção 7.1). Query nova exige atualizar a tabela de consultas.
3. **Métrica nova**: nome e rótulos em `06`, seção 3, e teste IT-011 atualizado.
4. **Variável de ambiente nova**: tabela de `03`, seção 8, `.env.example` e validação em `config.ts` (UT-020).
5. **Resultado de benchmark** só vem de `make bench`; nunca à mão.
6. **Decisão que contradiz um ADR vigente** exige novo ADR que o substitua e atualização de `docs/adr/README.md` e de `docs/governance/HISTORICO-E-DECISOES.md`.

## 11. Definição de pronto (PR e entrega)

PR: critérios de aceite atendidos com teste; CI verde (nove jobs); cobertura do domínio ≥ 70%; documentação, `CHANGELOG.md` e histórico atualizados; sem segredo ou dado pessoal; revisão aprovada.

Entrega da `v0.1.0` (DoD transversal e de `01`): sobe com um comando em máquina limpa em < 5 min; CI verde na `main`; README com diagrama e GIF ou print; ≥ 2 ADRs (são 6); cada critério de aceite com evidência; tag publicada; repositório fixado no perfil.

## 12. Processo de release

1. Confirmar a `main` verde e sem PRs de segurança pendentes.
2. Rodar `make bench` completo em máquina de referência; copiar `results/report.md` para `results/example-report.md` (com hardware declarado) e commitar com `docs(bench): relatório de referência da vX.Y.Z`.
3. Atualizar `CHANGELOG.md`: mover `Unreleased` para `[X.Y.Z] - AAAA-MM-DD` e atualizar os links de comparação.
4. Atualizar `info.version` do `openapi.yaml` e as versões dos pacotes (`pnpm -r exec npm version X.Y.Z --no-git-tag-version`).
5. Commit `chore(release): X.Y.Z`; criar a tag anotada `vX.Y.Z` e publicar (`git push --follow-tags`).
6. O workflow `release.yml` valida, gera o SBOM e publica a *GitHub Release* com notas, relatório e SBOM.
7. Verificar a release: baixar o *source*, executar o "Como rodar" do README em ambiente limpo; fixar o repositório no perfil (somente `v0.1.0`).
8. Atualizar `docs/governance/HISTORICO-E-DECISOES.md` com a linha do tempo da versão.
