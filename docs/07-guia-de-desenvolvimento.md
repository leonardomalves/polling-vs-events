# 07. Guia de desenvolvimento

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Este guia descreve o repositório **como ele é**. Para rodar o laboratório basta Docker; para desenvolver, Node 22 e pnpm. Estratégia de testes em [`04-estrategia-de-testes.md`](04-estrategia-de-testes.md); arquitetura em [`02-arquitetura.md`](02-arquitetura.md).

## 1. Pré-requisitos

| Para | Precisa de | Observação |
| --- | --- | --- |
| **Rodar** o painel, o k6 e o benchmark | Docker e Docker Compose v2 (2.20 ou mais novo) | O `compose.yaml` da raiz usa `include`. Sem `make`, sem Node, sem `.env`. Testado com Docker 29.9.2 e Compose v5.6.1. |
| **Desenvolver** (testes, lint, build local) | Node 22 (`.nvmrc`) e pnpm 12.23.0 (`packageManager` do `package.json`) | `corepack enable` ou `npm install --global pnpm@12.23.0`. |
| Testes de integração e E2E | Docker em execução | A integração sobe Postgres e Redis por Testcontainers; o E2E usa a stack do Compose. |
| E2E com o Chrome instalado | `E2E_CHANNEL=chrome` | Sem isso, o Playwright usa o Chromium que ele baixa (`playwright install chromium`). |
| Atalhos `make` | GNU make | Opcional. Todo alvo tem um equivalente em `docker compose` ou `pnpm` (seção 5). No Windows, `make` vem com Git Bash, MSYS2 ou Chocolatey; ninguém precisa dele. |

Sistemas: Linux, macOS e Windows (PowerShell, CMD ou Git Bash), todos com Docker. O desenvolvimento no Windows foi feito com Docker Desktop (WSL2).

## 2. Início rápido

Rodar a stack (3 passos):

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git
cd polling-vs-events
docker compose up -d --build --wait      # abre http://localhost:8090 quando terminar
```

Desenvolver:

```bash
pnpm install --frozen-lockfile           # dependências de todos os pacotes
pnpm -r run typecheck                    # tipos
pnpm -r run test:unit                    # testes unitários (sem Docker)
```

Para rodar a API e o front **no seu processo** em vez de nos contêineres (a stack do Compose ocupa as portas 3000 e 8090):

```bash
docker compose up -d --wait postgres redis       # só as dependências
# API no host, em outra porta para não colidir com o contêiner api (se ele estiver de pé)
PORT=3100 \
DATABASE_URL=postgres://pve_app:pve_app_dev@localhost:5432/pve \
MIGRATE_DATABASE_URL=postgres://pve_admin:pve_admin_dev@localhost:5432/pve \
REDIS_URL=redis://localhost:6379 \
pnpm --filter @pve/api run dev
# front em outro terminal, apontando para essa API
VITE_API_BASE_URL=http://localhost:3100 pnpm --filter @pve/web run dev   # http://127.0.0.1:5173
```

Os valores acima são os de desenvolvimento do Compose (públicos, sem segredo). A API padrão usa o host `postgres`, que só existe dentro da rede do Compose; por isso o `DATABASE_URL` do host aponta para `localhost`. O `make dev` sobe as dependências e roda os dois `dev` em paralelo, mas não define essas variáveis.

## 3. Estrutura do repositório

```text
polling-vs-events/
├── compose.yaml                 Entrada: include de infra/docker-compose.yml, name: pve (ADR 0010)
├── Makefile                     Atalhos (seção 5)
├── .env.example                 Valores de desenvolvimento (públicos); o .env é opcional
├── package.json, pnpm-workspace.yaml, pnpm-lock.yaml   Monorepo pnpm: apps/*, bench, e2e
├── tsconfig.base.json, eslint.config.js, .editorconfig, commitlint.config.js
├── apps/
│   ├── api/                     @pve/api: Fastify, REST, gateway SSE, métricas
│   │   ├── src/                 app.ts, config.ts, runtime.ts, main.ts
│   │   │   ├── domain/          ticket, cursor, replayBuffer, sseFrame (puro, sem I/O)
│   │   │   ├── db/              ticketsRepo (catálogo SQL), pool, migrate, seed
│   │   │   ├── events/          publisher, subscriber, gateway
│   │   │   ├── http/            routes/ (tickets, stream, health), errors
│   │   │   └── observability/   metrics (prom-client), kind (rótulo kind)
│   │   ├── migrations/          0001_init.sql
│   │   ├── openapi.yaml         Contrato da API
│   │   └── test/                unit/, integration/, contract/, fixtures/, helpers/
│   └── web/                     @pve/web: React 19 + Vite 8, imagem nginx
│       ├── src/
│       │   ├── app/             Layout, router (rotas sob demanda), SessionProvider (coleta e carga acima das rotas), LoadIndicator
│       │   ├── features/        compare/, telemetry/, tickets/, demo-load/
│       │   ├── ui/              tokens.css, primitivas, padrões (sem dependência de dados)
│       │   ├── charts/          LineChart, BarChart, Gauge, Sparkline (SVG próprio)
│       │   ├── domain/          Regras puras (ticketStore, prometheus, telemetry, thresholds, demoLoad...)
│       │   └── lib/             Hooks e clientes de I/O (api, useTicketsEvents, useTelemetry, session.ts: contextos da sessão...)
│       ├── scripts/             check-bundle-size.mjs, sync-benchmark-reference.mjs
│       ├── public/theme-init.js Tema antes da primeira pintura (script externo, por causa da CSP)
│       └── nginx.conf           CSP sem unsafe-inline e cabeçalhos de segurança
├── bench/                       @pve/bench: orquestrador, harness de clientes, amostradores, relatório
│   ├── src/                     orchestrator, clients/, samplers/, stats/, report/, chaos
│   ├── k6/                      writer.js, polling-clients.js (usados pelo bench)
│   └── test/                    unit/, integration/
├── k6/                          Teste de carga por linha de comando (README.md próprio)
│   ├── scenarios/               compare.js (um modo), table.js (comparação)
│   ├── lib/                     lógica pura (params, prometheus, report, summary)
│   ├── compare.sh               Entrypoint do serviço k6-compare
│   └── test/                    node --test k6/test
├── e2e/                         @pve/e2e: Playwright
│   ├── tests/                   events, reconnect, polling, telemetry, compare, demoLoad, a11y, layout, ops, screenshots
│   └── support/                 api, layout, telemetry, flakyProxy
├── infra/
│   ├── docker-compose.yml       Todos os serviços e perfis
│   ├── postgres/init/           01-init.sql (extensão e papéis)
│   ├── prometheus/              prometheus.yml, alerts.yml
│   └── grafana/                 provisioning/ e dashboards/pve-overview.json
├── results/                     example-report.md e .json (referência, versionados); o resto é gerado e ignorado
├── scripts/                     bench.sh (preflight e execução), release-notes.mjs
├── docs/                        01 a 09, adr/, governance/, img/ (capturas de tela), README.md (mapa)
└── .github/                     workflows/ (ci, codeql, release), actions/setup, dependabot, templates
```

## 4. Compose

`compose.yaml` (raiz) só faz `include` de `infra/docker-compose.yml` e fixa `name: pve`, o mesmo nome do arquivo de `infra/`: os comandos da raiz e os do `make` compartilham contêineres, rede e volumes. Serviços, portas e perfis estão na seção 6 do documento 02. Valores padrão (todos sobrescrevíveis pelo ambiente do shell ou por um `.env` na raiz):

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `POSTGRES_ADMIN_PASSWORD`, `POSTGRES_APP_PASSWORD`, `POSTGRES_MONITOR_PASSWORD` | `pve_admin_dev`, `pve_app_dev`, `pve_monitor_dev` | Senhas de desenvolvimento **públicas**. O `01-init.sql` cria os papéis com essas senhas; trocá-las exige recriar o volume. |
| `GRAFANA_ADMIN_PASSWORD` | `admin` | Login do Grafana (o acesso anônimo de leitura já está ligado). |
| `LOG_LEVEL` | `info` | Nível do `pino` na API. |
| `VITE_POLLING_INTERVAL_MS` | `2000` | Intervalo do polling (250 a 60000). **Variável de build** do `web`. |
| `VITE_TELEMETRY_INTERVAL_MS` | `2000` | Intervalo da coleta de `/metrics` (500 a 60000). Build. |
| `VITE_EVENTS_RESYNC_SECONDS` | `0` | Ressincronização opcional do modo eventos (0 desliga; 5 a 3600). Build. |
| `VITE_RESET_JITTER_MS` | `2000` | Jitter máximo após `reset` (0 a 30000). Build. |
| `CLIENTS`, `WRITES_PER_SECOND`, `POLL_INTERVAL_MS`, `DURATION_SECONDS`, `WARMUP_SECONDS`, `RAMP_SECONDS` | vazio (padrão do bench) ou `100`, `10`, `2000`, `30`, `15`, `10` no `k6-compare` | Parâmetros do benchmark e do `k6-compare`. |
| `K6_VERSION`, `K6_UID`, `K6_GID` | `0.54.0`, `1000`, `1000` | Versão do k6 e dono dos arquivos gravados em `results/k6`. |

Variáveis `VITE_*` são **embutidas no bundle no build**: mudar uma exige `docker compose up -d --build web`. A URL da API (`VITE_API_BASE_URL`, padrão `http://localhost:3000`) também está no `connect-src` do `apps/web/nginx.conf`; mude os dois juntos.

Variáveis da API (`apps/api/src/config.ts`, validadas na partida; valor inválido falha com mensagem objetiva e sem ecoar URLs):

| Variável | Padrão | Faixa |
| --- | --- | --- |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | 1 a 65535 |
| `DATABASE_URL`, `MIGRATE_DATABASE_URL`, `REDIS_URL` | URLs do Compose; a de migração é opcional | `postgres(ql):` e `redis(s):` |
| `DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS` | `20`, `5000` | 1 a 200; 100 a 60000 |
| `MIGRATE_ON_START`, `METRICS_ENABLED` | `true`, `true` | `true` ou `false` |
| `CORS_ORIGINS` | `http://localhost:8090,http://localhost:5173` | origens `http(s)` |
| `EVENTS_CHANNEL`, `PUBLISH_TIMEOUT_MS` | `tickets.changed`, `200` | 10 a 5000 ms |
| `SSE_RETRY_MS`, `SSE_HEARTBEAT_SECONDS` | `2000`, `15` | 250 a 60000; 1 a 120 |
| `SSE_REPLAY_WINDOW_SECONDS`, `SSE_REPLAY_MAX_EVENTS`, `SSE_REPLAY_OVERLAP` | `120`, `10000`, `50` | 10 a 3600; 100 a 1.000.000; 0 a 1000 |
| `SSE_MAX_CONNECTIONS`, `SSE_MAX_BUFFERED_BYTES` | `10000`, `1048576` | 1 a 100000; 16384 a 67108864 |
| `TICKETS_PAGE_DEFAULT`, `TICKETS_PAGE_MAX`, `BODY_LIMIT_BYTES` | `100`, `500`, `16384` | 1 a 1000; 1024 a 1.048.576 |
| `SHUTDOWN_GRACE_SECONDS`, `LOG_LEVEL`, `NODE_ENV` | `10`, `info`, `production` | 0 a 120 |

## 5. Makefile e equivalentes sem `make`

Todo alvo tem um equivalente. `docker compose` abaixo é sempre o da raiz do repositório. No PowerShell, uma variável de ambiente se define antes do comando: `$env:CLIENTS = '500'; docker compose ...`.

| Alvo do `make` | O que faz | Equivalente |
| --- | --- | --- |
| `help` | Lista os alvos | `make help` (ou leia este quadro) |
| `setup` | Cria `.env` e instala dependências | `pnpm install --frozen-lockfile` (o `.env` é opcional) |
| `up` | Sobe a stack e espera ficar saudável | `docker compose up -d --build --wait` |
| `down` | Para a stack, mantém volumes | `docker compose down` |
| `clean` | Para tudo, remove volumes e resultados gerados | `docker compose --profile bench --profile tools down -v --remove-orphans` e apagar `results/report.*` e `results/raw` |
| `logs` | Segue os logs da API | `docker compose logs -f api` |
| `ps` | Estado dos serviços | `docker compose ps` |
| `seed` | Semeia 200 tickets determinísticos | `pnpm --filter @pve/api run seed` (usa `localhost:5432` por padrão) |
| `dev` | Dependências no Compose e `dev` da API e do front | Seção 2 |
| `lint` | ESLint e Prettier (check) | `pnpm run lint` |
| `format` | Formata o código | `pnpm run format` |
| `typecheck` | `tsc --noEmit` em todos os pacotes | `pnpm -r run typecheck` |
| `test-unit` | Unitários e de propriedade, com cobertura | `pnpm -r run test:unit` |
| `test-integration` | Integração (Testcontainers) | `pnpm -r run test:integration` |
| `contract` | Lint do OpenAPI e testes de contrato | `pnpm exec redocly lint apps/api/openapi.yaml` e `pnpm --filter @pve/api run test:contract` |
| `test` | Unitários, integração e contrato | os três acima |
| `build` | Build dos pacotes | `pnpm -r run build` |
| `test-e2e` | Sobe a stack e roda o Playwright | `docker compose up -d --build --wait` e `pnpm --filter @pve/e2e run test` |
| `bench` | Benchmark completo; escreve `results/report.md` | `docker compose up -d --build --wait` e `docker compose --profile bench run --rm --build bench` |
| `bench-ci` | Benchmark reduzido (o do CI) | o mesmo, com `BENCH_PROFILE=ci` no ambiente |
| `bench-crosscheck` | Confere o harness de polling com k6 | `docker compose --profile bench run --rm --entrypoint k6 bench run /app/bench/k6/polling-clients.js` |
| `chaos` | Cenários de caos CH-001 a CH-003 | o `bench`, com `BENCH_SCENARIO=chaos` |
| `load` | k6 em um modo | `docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=polling -e CLIENTS=100` |
| `load-compare` | Mesmo teste nos dois modos e tabela | `docker compose run --rm k6-compare` |
| `test-k6` | Testes da lógica de comparação | `node --test k6/test` |
| `report` | Mostra o último relatório | `cat results/report.md` |

O `make bench` também roda o `scripts/bench.sh`: verifica `docker`, `docker compose` e portas antes de subir e traduz o código de saída (0 ok, 2 pré-requisito, 3 veredito, 4 falha interna). O equivalente acima pula esse preflight.

**Aviso para o Git Bash no Windows (`MSYS_NO_PATHCONV`).** O Git Bash converte argumentos que começam com `/` em caminhos do Windows. Ao passar um caminho **de dentro do contêiner** (`/scripts/...`, `/app/...`), prefixe o comando com `MSYS_NO_PATHCONV=1`. Sem o prefixo, o k6 recebe `C:/Program Files/Git/scripts/scenarios/compare.js` e falha com `couldn't be found on local disk`. Exemplo (com `CLIENTS=0` o script recusa o parâmetro antes de qualquer requisição, o que serve de teste):

```bash
MSYS_NO_PATHCONV=1 docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=events -e CLIENTS=0
# saída: parâmetros inválidos: CLIENTS: 0 fora da faixa permitida 1..2000
```

O `k6-compare`, o `bench` e os demais comandos sem caminho de contêiner não precisam do prefixo. PowerShell e CMD não convertem caminhos.

## 6. Convenções

### 6.1 Commits, branches e versões

Formato Conventional Commits: `tipo(escopo): descrição no imperativo`, com o **porquê** no corpo e `BREAKING CHANGE:` no rodapé quando houver.

| Tipo | Uso |
| --- | --- |
| `feat`, `fix`, `perf` | Funcionalidade, correção, desempenho |
| `docs`, `test`, `refactor` | Só documentação, só testes, sem mudança de comportamento |
| `build`, `ci`, `chore` | Build, pipeline, manutenção |

Escopos válidos (`commitlint.config.js`): `api`, `web`, `bench`, `infra`, `docs`, `ci`, `deps`, `e2e`. O CI valida os commits de cada PR com o commitlint. Commit que muda uma decisão registra o ADR e a linha de `docs/governance/HISTORICO-E-DECISOES.md` **no mesmo commit**.

Desenvolvimento *trunk-based*: `main` sempre verde; branches curtas `feat/...`, `fix/...`, `docs/...`, `chore/...`; PR com título em Conventional Commits. SemVer: antes da `1.0.0`, mudança incompatível sobe MINOR e correção sobe PATCH; a `1.0.0` congela o contrato (`openapi.yaml`) e as métricas documentadas. Tags anotadas `vX.Y.Z`; `CHANGELOG.md` no formato Keep a Changelog.

### 6.2 Código

- **TypeScript estrito** (`tsconfig.base.json`): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, módulos `NodeNext` (o front sobrescreve para `ESNext` e `Bundler`).
- **ESLint** (`eslint.config.js`, flat config): `no-console` (só `warn` e `error`), `react/no-danger`, e as duas regras de arquitetura: o domínio não importa I/O (`pg`, `ioredis`, `fastify`, `undici`, `node:fs`, `node:net`, `react`) e `apps/web/src/ui` não importa `lib`, `features`, `domain`, `charts` nem `app`.
- **Prettier** (chave `prettier` do `package.json`): largura 100, aspas simples, vírgula final em tudo. Os arquivos `*.md` e `docs/` ficam fora do Prettier. **EditorConfig:** UTF-8, LF, 2 espaços, newline final. `.gitattributes` força LF (importante para `scripts/bench.sh` e `k6/compare.sh`, que rodam em contêiner Linux).
- **Cabeçalho de autoria** em todo arquivo-fonte (autor, projeto, arquivo, descrição, copyright).
- **Uma instrução SQL por método do repositório**, sempre nomeada no catálogo `SQL` de `ticketsRepo.ts`. É o que mantém a contagem da aplicação comparável à do `pg_stat_statements`.
- **Sem segredo no repositório.** As senhas de desenvolvimento são públicas e dizem isso (`.env.example`, `SECURITY.md`).
- **Número só com fonte.** Nenhum número de benchmark é escrito à mão: vem do relatório gerado (`results/example-report.*` é a referência versionada).

## 7. Testes

Visão geral (a estratégia completa, com rastreabilidade, está em `04`):

| Camada | Onde | Comando | Precisa de |
| --- | --- | --- | --- |
| Unitário e de propriedade | `apps/api/test/unit`, `apps/web/src/**/*.test.*`, `bench/test/unit` | `pnpm -r run test:unit` | Node |
| Integração | `apps/api/test/integration`, `bench/test/integration` | `pnpm -r run test:integration` | Docker (Testcontainers) |
| Contrato | `apps/api/test/contract` | `pnpm --filter @pve/api run test:contract` | Docker |
| Lógica do k6 | `k6/test` | `node --test k6/test` | Node |
| E2E | `e2e/tests` | `pnpm --filter @pve/e2e run test` | Stack no ar, navegador |
| Operação (Grafana, Prometheus) | `e2e/tests/ops.spec.ts` | `pnpm --filter @pve/e2e run test:ops` | Stack no ar |
| Bundle | `apps/web/scripts/check-bundle-size.mjs` | `pnpm --filter @pve/web build` | Node |

Detalhes úteis:

- A cobertura é medida no **domínio** (API: `src/domain`; front: `src/domain` e os `*View.ts` das features; bench: `src/stats` e `src/report`) com limiar de 70%; o comando `test:unit` falha abaixo disso.
- Os testes de integração da API sobem Postgres e Redis com Testcontainers. Para usar os serviços do Compose em `localhost` no lugar deles, defina `PVE_TEST_SERVICES=compose`.
- O script `test` do `e2e` lista os arquivos explicitamente e **não inclui** `screenshots.spec.ts`: gerar capturas não é teste.
- Os specs E2E cobrem a aplicação inteira: eventos em menos de 1 s, reconexão com replay depois de 10 s de falha de rede (um proxy que falha de propósito), polling no ritmo certo, telemetria, comparação, carga de demonstração, acessibilidade (axe, CSP e origem única nos dois temas), layout sem rolagem em 1440x900 e 1920x1080 nos dois temas.
- Em Windows, rode o E2E com o Chrome instalado: `E2E_CHANNEL=chrome pnpm --filter @pve/e2e run test`.

## 8. Jobs do CI

Arquivos em `.github/workflows/`. **Os workflows estão escritos e foram validados localmente, mas ainda não foram executados no GitHub** (a conta de hospedagem está com a cobrança bloqueada); por isso o README não exibe selo de CI. Cada verificação equivalente foi rodada localmente (ver "Evidências de qualidade" no README).

| Workflow | Job | O que faz |
| --- | --- | --- |
| `ci.yml` (em `push` na `main` e em `pull_request`) | `lint` | ESLint e Prettier; commitlint nos commits do PR |
| | `typecheck` | `pnpm -r run typecheck` |
| | `unit` | `pnpm -r run test:unit` e envia `lcov.info` como artefato |
| | `integration` | `pnpm -r run test:integration` |
| | `contract` | Redocly lint do OpenAPI e testes de contrato |
| | `build` | `pnpm -r run build` (inclui o gate de bundle) e `docker compose build` |
| | `e2e` (depois do `build`) | `make up`, instala o Chromium, roda `e2e run test` e `test:ops`, valida `alerts.yml` com `promtool`, sobe logs e traces se falhar, e derruba a stack |
| | `bench-ci` (depois do `build`) | `make bench-ci` e envia `results/` como artefato |
| | `security` | `pnpm audit --prod --audit-level=high` e gitleaks |
| `codeql.yml` | `analyze` | Análise estática CodeQL em `push` e toda segunda-feira |
| `release.yml` (tag `v*.*.*`) | `release` | Roda lint, typecheck, unitários e build; extrai as notas da versão do `CHANGELOG.md` (`scripts/release-notes.mjs`) e publica a release |

O `dependabot.yml` atualiza npm, Docker, Docker Compose e GitHub Actions toda semana (commits `chore(deps)`), com PRs agrupados por ecossistema. Em npm, Docker e Compose ele propõe só versões menores e de patch: versão maior é migração (por exemplo Node, TypeScript, Vitest, Prometheus, Redis, Grafana), feita à mão, com teste e, quando muda uma decisão, com ADR e linha no histórico. As Actions seguem as tags maiores.

## 9. Como gerar as capturas de tela

As imagens de `docs/img/` (PNG, 1440x900) vêm de uma execução real, não de edição de imagem. O script `e2e/tests/screenshots.spec.ts` gera atividade de verdade antes de capturar: usa o controle "Gerar carga" em Normal (5 escritas/s) por 18 s em `/comparacao` e em `/telemetry`, e cria tickets pela API em `/polling` e `/events`, para os gráficos e indicadores aparecerem vivos.

```bash
docker compose up -d --build --wait                      # a stack precisa estar no ar
pnpm install --frozen-lockfile
E2E_CHANNEL=chrome pnpm --filter @pve/e2e run screenshots
```

| Arquivo | O que mostra |
| --- | --- |
| `comparacao-dark.png`, `comparacao-light.png` | `/comparacao` com a carga rodando, nos dois temas |
| `telemetria-dark.png`, `telemetria-light.png` | `/telemetry` com a carga rodando |
| `polling-dark.png`, `eventos-dark.png` | `/polling` e `/events` com escritas recentes |
| `carga-personalizada.png` | O controle de carga com o campo "Personalizado" aberto e a ajuda |

Notas: o script **escreve tickets reais** no laboratório local (títulos "Carga de demonstração N" e "Chamado de exemplo ..."); `SHOT_LOAD_SECONDS` muda os 18 s; nenhuma captura contém dado sensível (o laboratório só tem dados sintéticos). Confira cada imagem depois de gerar: cada uma deve pesar menos de uns 250 KB. As imagens ficam versionadas.

## 10. Como adicionar...

### 10.1 Uma métrica

1. Em `apps/api/src/observability/metrics.ts`, crie o `Counter`, `Gauge` ou `Histogram` (nome com unidade, rótulos de lista fechada), registre em `registry`, acrescente ao tipo `Metrics` e ao `return`. Pré-inicialize as combinações de rótulo com `inc(..., 0)` para a série existir desde o início.
2. Incremente no ponto certo (repositório, gateway, publisher ou o hook `onResponse` de `app.ts`).
3. Teste: integração com `GET /metrics` (modelo: `apps/api/test/integration/metricsKind.test.ts`).
4. Documente em `06`, seção 3.
5. Se a tela usa a métrica: parser e derivação em `apps/web/src/domain/telemetry.ts`, limiar em `thresholds.ts` (com a origem) e a fixture `apps/web/src/test/fixtures/metrics.txt`. Se for alertar: regra em `infra/prometheus/alerts.yml` (o teste `alerts.test.ts` compara com `thresholds.ts`) e painel em `infra/grafana/dashboards/pve-overview.json`.

### 10.2 Uma rota da API

1. Validação e tipos no domínio (`apps/api/src/domain/ticket.ts`); nada de I/O ali.
2. Consulta nova: entrada no catálogo `SQL` de `db/ticketsRepo.ts` e método que chama `pool.query` **uma vez**; mapeie o nome da consulta em `DB_KIND` (`observability/kind.ts`) se ela tem `kind` próprio.
3. Rota em `http/routes/`, registrada em `app.ts`; se o `kind` HTTP muda, ajuste `deriveHttpKind`.
4. Atualize `apps/api/openapi.yaml`, rode `pnpm exec redocly lint apps/api/openapi.yaml` e acrescente um teste de contrato.
5. Testes unitário (domínio) e de integração (rota com banco real); documente em `03`.

### 10.3 Um ADR

1. Copie a estrutura de um ADR existente (`docs/adr/`), com o próximo número livre do índice, nome `NNNN-assunto-em-minusculas.md`, status, contexto, decisão, **ao menos duas alternativas com o motivo do descarte**, consequências positivas e negativas e referências.
2. Acrescente a linha em `docs/adr/README.md` e na tabela de decisões de `docs/governance/HISTORICO-E-DECISOES.md`, no mesmo commit.
3. Se o ADR substitui outro, marque o antigo como "Substituída por ADR NNNN".

### 10.4 Uma tela ou um gráfico

Crie a pasta em `features/<nome>/` com um hook de dados em `lib/`, um **view-model puro** (`<nome>View.ts`, testado) e componentes que só montam `ui/` e `charts/`. Registre a rota em `app/router.tsx` com `React.lazy`. Acrescente a rota a `e2e/support/layout.ts` (ela entra nos testes de layout e de acessibilidade) e verifique o orçamento de bundle.

**Estado de sessão x estado de página.** O que deve sobreviver à troca de rota (a coleta de telemetria, a execução da carga e as preferências de visualização) vive no `SessionProvider` (`app/SessionProvider.tsx`) e chega às telas pelos contextos de `lib/session.ts`; não crie outra coleta por página. Os feeds de `/polling`, `/events` e `/comparacao` ficam por página, por desenho: medem "enquanto o painel está aberto". Nada é gravado em `localStorage` ou `sessionStorage` (só a preferência de tema); F5 limpa o histórico (ADR 0013).

**Novo indicador de estado.** Contador acumulado vira estado pelo **aumento em janela recente** (`sumRecent`, 60 s); gauge, pelo valor instantâneo; nunca use o total acumulado desde o início da API como estado (RN-012, `domain/telemetry.ts` e `domain/thresholds.ts`).

## 11. Definição de pronto e release

- **Pronto:** lint, typecheck e testes passam; cobertura do domínio acima do limiar; documentação e `CHANGELOG.md` atualizados; ADR e histórico se houve decisão; nenhum segredo nem número escrito à mão; resultado novo de benchmark anexa o relatório gerado.
- **Release:** atualize o `CHANGELOG.md`, crie a tag anotada `vX.Y.Z`; o workflow `release.yml` extrai as notas daquela versão (`scripts/release-notes.mjs`) e publica.

## 12. Solução de problemas

Problemas reais que apareceram durante o desenvolvimento.

| Sintoma | Causa | O que fazer |
| --- | --- | --- |
| `Bind for 127.0.0.1:8080 failed: port is already allocated` ou erro parecido em `3000`, `3001`, `9090`, `5432`, `6379` | Outro programa usa a porta. A `8080` é a mais disputada, por isso o painel usa a **8090**. | Descubra quem usa a porta (`netstat -ano` no Windows, `lsof -iTCP:<porta> -sTCP:LISTEN` no macOS e Linux) e pare o programa, ou mude o lado esquerdo do mapeamento em `infra/docker-compose.yml`. Mudar a porta da API exige mudar também `VITE_API_BASE_URL`, o `connect-src` do `nginx.conf` e `CORS_ORIGINS`. |
| `docker compose up` falha com `include` desconhecido ou `compose.yaml` inválido | Compose antigo (anterior ao 2.20) | Atualize o Docker Desktop ou o plugin do Compose; confira com `docker compose version`. |
| `k6` diz `couldn't be found on local disk` com um caminho `C:/Program Files/Git/...` | O Git Bash converteu `/scripts/...` | Prefixe com `MSYS_NO_PATHCONV=1` (seção 5) ou use PowerShell. |
| Contêiner some ou a API é morta no meio do teste de carga; `bench` com muitas execuções inválidas | Pouca memória na VM do Docker. A referência rodou com 3,8 GiB visíveis; 1.000 streams e o k6 competem com Postgres, Prometheus e Grafana. | No Docker Desktop (WSL2), aumente a memória (Settings > Resources, ou `memory=` em `%UserProfile%\.wslconfig` e `wsl --shutdown`). Reduza `CLIENTS`. Veja também RB-06 em `06`. |
| Painel "Container CPU" do Grafana vazio | No Docker Desktop (WSL2) o cAdvisor não expõe o rótulo `name` dos contêineres | Esperado; a CPU do relatório vem do `docker stats` e a da tela vem de `/metrics` (documento 06, seção 3). |
| `/telemetry` sem dados ou "desatualizado" | API sem `/metrics`, coleta pausada, página recarregada (F5 limpa o histórico), CORS ou CSP | RB-10 em `06`. |
| `k6-compare` sem tabela ou com "Rodada válida: não" | Parâmetro fora da faixa, máquina saturada, permissão em `results/k6` | RB-09 em `06`. |
| `Permission denied` ao gravar `results/k6` (Linux) | O contêiner do k6 roda como `K6_UID:K6_GID` (1000:1000) | `K6_UID=$(id -u) K6_GID=$(id -g) docker compose run --rm k6-compare`. |
| `scripts/bench.sh` ou `k6/compare.sh` falham com `\r` ou `bad interpreter` | Fim de linha CRLF depois de um clone com `autocrlf` | O `.gitattributes` força LF; rode `git config core.autocrlf false` e clone de novo (ou `git add --renormalize .`). |
| `pnpm install` avisa de scripts de build bloqueados | O pnpm 12 bloqueia scripts de instalação; `pnpm-workspace.yaml` (`allowBuilds`) lista o que é negado de propósito | Nada a fazer; o projeto não depende desses scripts. O Dockerfile do `web` nega o `core-js` explicitamente. |
| Testes de integração demoram ou falham ao baixar imagens | Testcontainers precisa baixar `postgres` e `redis` na primeira vez | Deixe terminar uma vez com rede; depois ficam em cache. Ou use `PVE_TEST_SERVICES=compose` com a stack no ar. |
| E2E falha com "Executable doesn't exist" | O Playwright não baixou o navegador | `pnpm --filter @pve/e2e exec playwright install chromium`, ou use `E2E_CHANNEL=chrome`. |
| O primeiro `docker compose up` é lento | Compila as imagens `api` e `web` e baixa as bases | Normal; os próximos usam o cache. |
| Mudei `VITE_*` e nada mudou | As variáveis são embutidas no build | `docker compose up -d --build web`. |
| Depois de restaurar um dump, o painel mostra dados estranhos | O cursor `change_seq` do cliente não casa com o banco restaurado | Recarregue a página (documento 06, seção 11). |
