# 02. Arquitetura

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Requisitos em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md); contratos, parâmetros e catálogo de consultas em [`03-design-detalhado.md`](03-design-detalhado.md); decisões em [`adr/`](adr/README.md).

Este documento descreve o sistema **como ele é no código**: cada nome de nó dos diagramas é o nome do serviço do Compose, do módulo ou da métrica real. Cada diagrama tem título (em negrito, antes do bloco) e uma frase de leitura. A notação C4 é desenhada com `flowchart` porque o tipo C4 do Mermaid é experimental.

## 1. Princípios de arquitetura

1. **O experimento manda.** Os dois modos compartilham o mesmo modelo de dados, a mesma API de escrita e a mesma interface; só o mecanismo de atualização difere. Toda diferença de custo medida vem dessa troca e de mais nada (RN-003).
2. **Mínimo de peças.** Um processo de API (REST e gateway SSE juntos), um Postgres, um Redis. Sem ORM e sem broker adicional (ADR 0002, ADR 0006).
3. **Falhar de forma declarada.** Onde o Pub/Sub não garante entrega, o sistema detecta a lacuna e manda o cliente recarregar (`reset`), em vez de esconder a perda (ADR 0004).
4. **Medir do lado certo.** A carga no banco é contada **no banco** (`pg_stat_statements`), e a métrica da aplicação serve de segunda fonte (ADR 0005). Cada operação do repositório emite uma instrução SQL, então as duas contagens são comparáveis uma a uma.
5. **Idempotência no consumidor.** O cliente aplica um ticket só se a `version` for maior que a conhecida; duplicata, reordenação leve e replay com sobreposição são inofensivos (RN-002).
6. **Domínio puro, I/O nas bordas.** Em `domain/` não entra `pg`, `ioredis`, `fastify` nem `react`; o ESLint barra a importação (seção 5).
7. **Tudo que pesa é medido e exibido.** O custo que se desloca do banco para a API aparece ao lado da economia (CPU da API no relatório, na comparação e na telemetria).

## 2. C4 nível 1: contexto

**Figura 2.1. Contexto.** Três papéis humanos usam o sistema; o único sistema externo é o Docker Engine, de onde o benchmark lê as estatísticas de CPU dos contêineres.

```mermaid
flowchart TB
  classDef person fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef system fill:#e8f0fe,stroke:#3b6fd4,color:#15171a
  classDef ext fill:#f4f4f5,stroke:#8a8f98,color:#15171a

  avaliador(["Avaliador técnico<br/>abre o painel, roda o k6 e o make bench"]):::person
  operador(["Operador do painel<br/>acompanha tickets e a telemetria"]):::person
  sre(["Engenheiro de plataforma<br/>observa banco e gateway no Grafana"]):::person
  sistema["polling-vs-events<br/>O mesmo painel de tickets em modo polling e em modo eventos, com benchmark reproduzível"]:::system
  docker(["Docker Engine<br/>executa os contêineres e expõe estatísticas de recursos"]):::ext

  avaliador -- "navegador, docker compose run k6-compare, make bench" --> sistema
  operador -- "navegador: /comparacao, /polling, /events, /telemetry" --> sistema
  sre -- "Grafana e Prometheus" --> sistema
  sistema -- "stats de contêiner pelo socket do Docker (só o bench)" --> docker
```

## 3. C4 nível 2: contêineres

**Figura 3.1. Contêineres.** Os nomes são os serviços de `infra/docker-compose.yml`. O navegador fala direto com a `api` (REST e uma conexão SSE); o `web` só serve arquivos estáticos. As ferramentas de carga (`k6`, `k6-compare`, `bench`) ficam em perfis e só existem quando chamadas.

```mermaid
flowchart LR
  classDef app fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef store fill:#e8f0fe,stroke:#3b6fd4,color:#15171a
  classDef obs fill:#f4f4f5,stroke:#8a8f98,color:#15171a
  classDef tool fill:#fff4ec,stroke:#e8590c,color:#15171a

  subgraph Navegador
    spa["SPA React<br/>apps/web"]:::app
  end

  subgraph Aplicacao["Aplicação"]
    web["web<br/>nginx, build estático, CSP"]:::app
    api["api<br/>Node 22 + Fastify<br/>REST, gateway SSE, /metrics"]:::app
  end

  subgraph Dados["Dados"]
    postgres[("postgres<br/>PostgreSQL 16<br/>pg_stat_statements")]:::store
    redis[("redis<br/>Redis 7<br/>canal tickets.changed")]:::store
  end

  subgraph Observabilidade["Observabilidade"]
    prometheus["prometheus"]:::obs
    grafana["grafana<br/>dashboard provisionado"]:::obs
    postgres_exporter["postgres-exporter"]:::obs
    redis_exporter["redis-exporter"]:::obs
    cadvisor["cadvisor"]:::obs
  end

  subgraph Ferramentas["Perfis tools e bench"]
    k6["k6<br/>CLI do k6 (perfil tools)"]:::tool
    k6_compare["k6-compare<br/>mesmo teste nos dois modos + tabela (perfil tools)"]:::tool
    bench["bench<br/>orquestrador Node + harness + k6 (perfil bench)"]:::tool
  end

  web -- "serve o bundle" --> spa
  spa -- "GET /tickets, POST /tickets, GET /stream, GET /metrics" --> api
  api -- "SQL via pg" --> postgres
  api -- "PUBLISH e SUBSCRIBE" --> redis
  postgres_exporter -- "estatísticas" --> postgres
  redis_exporter -- "INFO" --> redis
  prometheus -- "scrape /metrics" --> api
  prometheus --> postgres_exporter
  prometheus --> redis_exporter
  prometheus --> cadvisor
  grafana -- "PromQL" --> prometheus
  k6 -- "HTTP e SSE de carga" --> api
  k6_compare -- "HTTP e SSE de carga; GET /metrics" --> api
  bench -- "HTTP e SSE de carga; GET /metrics" --> api
  bench -- "pg_stat_statements, pg_stat_activity" --> postgres
  bench -- "stats de contêiner" --> docker_sock["docker.sock"]:::obs
```

| Contêiner | Responsabilidade | Tecnologia |
| --- | --- | --- |
| `web` | Entregar o build estático do front, com cabeçalhos de segurança e CSP sem `unsafe-inline`. | nginx (estável, alpine) |
| `api` | REST de tickets, gateway SSE, métricas. Um único processo. | Node 22, Fastify 5, `pg`, `ioredis`, `prom-client`, `pino` |
| `postgres` | Fonte da verdade dos tickets; contagem de queries por `pg_stat_statements`. | PostgreSQL 16 (alpine) |
| `redis` | Barramento de eventos (Pub/Sub). Sem persistência (`--save ''`, `--appendonly no`). | Redis 7 (alpine) |
| `prometheus`, `grafana` | Coleta (retenção de 2 dias) e visualização; datasource e dashboard provisionados. | Prometheus 2.54, Grafana 11.2 |
| `postgres-exporter`, `redis-exporter`, `cadvisor` | Métricas de banco, Redis e contêineres para o Grafana. | exporters de comunidade |
| `k6` (perfil `tools`) | Executa um cenário k6 por linha de comando: `docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=events`. | imagem `grafana/k6` |
| `k6-compare` (perfil `tools`) | Roda `compare.js` em polling e em eventos com os mesmos parâmetros e imprime a tabela lado a lado. | imagem `grafana/k6` + `k6/compare.sh` |
| `bench` (perfil `bench`) | Executa o benchmark de referência, simula clientes, escreve `results/report.*`. Monta o `docker.sock` somente para ler estatísticas. | Node 22, k6, undici |

## 4. C4 nível 3: componentes da API

**Figura 4.1. Componentes da API.** O domínio (caixa do meio) é puro; as rotas e os adaptadores dependem dele, nunca o contrário. O gateway recebe os eventos do subscriber por uma interface (`SubscriberSink`), e o repositório conta cada consulta na métrica com o rótulo `kind`.

```mermaid
flowchart TB
  classDef edge fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef domain fill:#e6f4ea,stroke:#2e7d32,color:#15171a
  classDef adapter fill:#e8f0fe,stroke:#3b6fd4,color:#15171a

  subgraph Borda["Borda HTTP (Fastify)"]
    app["app.ts<br/>CORS, x-request-id, log por requisição,<br/>métricas HTTP com kind"]:::edge
    r_tickets["routes/tickets.ts<br/>GET, POST, PATCH /tickets"]:::edge
    r_stream["routes/stream.ts<br/>GET /stream"]:::edge
    r_health["routes/health.ts<br/>/healthz, /readyz, /metrics"]:::edge
    errors["http/errors.ts<br/>problem+json"]:::edge
  end

  subgraph Dominio["Domínio puro, sem I/O"]
    ticket["domain/ticket.ts<br/>validação, transições, tipos de evento"]:::domain
    cursor["domain/cursor.ts<br/>parse de since e Last-Event-ID"]:::domain
    buffer["domain/replayBuffer.ts<br/>anel com piso de cobertura"]:::domain
    frame["domain/sseFrame.ts<br/>retry, ready, ticket, reset, heartbeat"]:::domain
  end

  subgraph Adaptadores["Adaptadores"]
    repo["db/ticketsRepo.ts<br/>catálogo SQL, uma instrução por operação"]:::adapter
    pool["db/pool.ts"]:::adapter
    publisher["events/publisher.ts<br/>PUBLISH após o commit, com timeout"]:::adapter
    subscriber["events/subscriber.ts<br/>assinatura, piso após lacuna"]:::adapter
    gateway["events/gateway.ts<br/>conexões SSE, replay, difusão, heartbeat"]:::adapter
    kind["observability/kind.ts<br/>kind por rota e por consulta"]:::adapter
    metrics["observability/metrics.ts<br/>registro prom-client"]:::adapter
    config["config.ts<br/>variáveis de ambiente validadas"]:::adapter
  end

  r_tickets --> ticket
  r_tickets --> cursor
  r_tickets --> repo
  r_tickets --> publisher
  r_stream --> cursor
  r_stream --> gateway
  gateway --> buffer
  gateway --> frame
  subscriber --> buffer
  subscriber --> gateway
  repo --> pool
  repo --> kind
  app --> kind
  app --> metrics
  repo -.-> metrics
  gateway -.-> metrics
  r_tickets --> errors
  r_stream --> errors
  r_health --> metrics
  config -.-> app
```

Regra de dependência: o domínio não importa nada de I/O. O ESLint impõe isso em `apps/api/src/domain/**`, `apps/web/src/domain/**`, `bench/src/stats/**` e `bench/src/report/**`, barrando `pg`, `ioredis`, `fastify`, `undici`, `node:fs`, `node:net` e `react`. O domínio é a camada com cobertura medida (meta de 70%, resultado muito acima) e com testes de propriedade; os adaptadores são cobertos por testes de integração com Postgres e Redis reais (Testcontainers).

| Componente | Responsabilidade | Estado |
| --- | --- | --- |
| `routes/tickets.ts` | Validar entrada, aplicar as transições de status, chamar o repositório, publicar o evento **após** o commit, mapear erros em `problem+json`. | Sem estado |
| `db/ticketsRepo.ts` | Catálogo `SQL` com consultas nomeadas (`tickets.insert`, `tickets.update`, `tickets.update_probe`, `tickets.get_by_id`, `tickets.list_since`, `tickets.snapshot`, `cursor.current`, `health.ping`). Cada método chama `pool.query` uma vez e incrementa `db_queries_total{op,kind}` uma vez. | Pool de conexões |
| `events/publisher.ts` | `PUBLISH tickets.changed` com `PUBLISH_TIMEOUT_MS`; falha ou timeout viram `events_published_total{result="error"}` e log, nunca exceção. Cliente Redis sem fila offline: se o Redis cai, falha rápido. | Conexão Redis dedicada |
| `events/subscriber.ts` | Assina `tickets.changed`, alimenta buffer e gateway, e ao reconectar sobe o piso de cobertura e difunde `reset`. Na partida: assina primeiro, lê o cursor depois. | Conexão Redis em modo subscriber |
| `domain/replayBuffer.ts` | Anel dos últimos eventos (janela de `SSE_REPLAY_WINDOW_SECONDS`, teto de `SSE_REPLAY_MAX_EVENTS`) com `coverageFloorId` (ADR 0004). | Em memória, por processo |
| `events/gateway.ts` | Registra conexões, calcula o replay e registra a conexão no mesmo tick (nenhum evento vivo ultrapassa o replay), difunde, envia heartbeat, derruba cliente lento (`SSE_MAX_BUFFERED_BYTES`), recusa acima de `SSE_MAX_CONNECTIONS`, encerra com graça. | Conjunto de conexões |
| `observability/kind.ts` | Deriva o rótulo `kind` (`snapshot`, `poll`, `resync`, `write`, `other`) da rota HTTP e do nome da consulta (ADR 0012). | Sem estado |
| `observability/metrics.ts` | Registro `prom-client` com o catálogo do documento 06. | Em memória |

## 5. C4 nível 3: componentes do front

**Figura 5.1. Camadas do front e regra de dependência.** Uma seta é "pode importar". O que não tem seta é proibido. `ui` e `domain` não importam nenhuma outra camada. O ESLint barra `ui` de importar camadas de dados e `domain` de importar I/O e React; na prática `domain` também não importa nenhuma outra camada.

```mermaid
flowchart TB
  classDef layer fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef pure fill:#e6f4ea,stroke:#2e7d32,color:#15171a

  subgraph app_l["app/ : casca e rotas (carregamento sob demanda)"]
    layout["Layout.tsx, router.tsx<br/>/comparacao, /polling, /events, /telemetry"]:::layer
    session["SessionProvider.tsx, LoadIndicator.tsx<br/>uma coleta de telemetria e uma carga, acima das rotas"]:::layer
  end

  subgraph features_l["features/ : uma pasta por tela ou capacidade"]
    compare["compare<br/>ComparePage, BenchmarkCard"]:::layer
    telemetry["telemetry<br/>TelemetryPage, FlowStrip, DetailsPanel"]:::layer
    tickets["tickets<br/>TicketsPage, TicketTable, ConnectionStatus"]:::layer
    demo_load["demo-load<br/>DemoLoadControl"]:::layer
  end

  subgraph charts_l["charts/ : SVG próprio"]
    charts["LineChart, BarChart, Gauge, Sparkline, TimeSeriesCard"]:::layer
  end

  subgraph lib_l["lib/ : dados e I/O do navegador"]
    hooks["useTicketsPolling, useTicketsEvents, useTelemetry,<br/>useDemoLoad, session (contextos), useDeliveryStats, requestCounter, api"]:::layer
  end

  subgraph ui_l["ui/ : tokens, primitivas, padrões"]
    ui["tokens.css, Button, Badge, Tabs, SegmentedControl,<br/>KpiCard, DataTable, AppShell, ChartCard"]:::pure
  end

  subgraph domain_l["domain/ : regras puras, sem I/O e sem React"]
    domain["ticketStore, resetPolicy, prometheus, histogram,<br/>telemetry, telemetryPrefs, thresholds, delivery, demoLoad, chartMath"]:::pure
  end

  layout --> compare
  layout --> telemetry
  layout --> tickets
  layout --> ui
  layout --> hooks
  layout --> session
  session --> hooks
  session --> domain
  telemetry -. "lê o contexto" .-> session
  demo_load -. "lê o contexto" .-> session
  compare --> tickets
  compare --> demo_load
  telemetry --> demo_load
  features_l --> charts
  features_l --> hooks
  features_l --> ui
  features_l --> domain
  charts --> ui
  charts --> domain
  hooks --> domain
```

| Camada | O que contém | O que o ESLint ou o build impõe |
| --- | --- | --- |
| `app/` | `Layout` (navegação, indicador da API, tema, rodapé "um sistema KREV"), `router` com `React.lazy` por rota (`/` redireciona para `/comparacao`) e `SessionProvider`, montado no `Layout` **acima do `Outlet`**: ele é dono de **uma** coleta de telemetria e de **uma** execução da carga de demonstração, expostas por contextos (`lib/session.ts`); `LoadIndicator` é o indicador global de carga do cabeçalho (ADR 0013). | Rotas carregadas sob demanda; orçamento de bundle no build. |
| `features/` | Cada tela é um hook de dados (`lib/`), um **view-model puro** (`*View.ts`, testado e coberto) e padrões visuais. `compare` reutiliza `tickets` e `demo-load`. | Cobertura medida nos `*View.ts`. |
| `charts/` | Gráficos em SVG próprio (ADR 0007): título, descrição, tabela alternativa, tooltip por teclado, respeito a `prefers-reduced-motion`. | Sem biblioteca de gráficos. |
| `lib/` | Hooks e clientes de I/O: `api.ts` (fetch com `x-pve-kind: resync` só no resync), `useTicketsEvents` (EventSource, `reset` com jitter e limitador de laço), `useTicketsPolling`, `useTelemetry`, `useDemoLoad`, e `session.ts` (os contextos da sessão: telemetria com preferências, carga com escolha do usuário). | Só importa `domain/`. |
| `ui/` | Tokens de design (`@layer reset, tokens, base, primitives, components, charts`), CSS Modules, primitivas e padrões. Não conhece dados. | Regra de ESLint: `ui` não importa `lib`, `features`, `domain`, `charts` nem `app` (ADR 0008). |
| `domain/` | Regras puras: aplicação idempotente por `version`, política de `reset` e de retry, parser do formato Prometheus, histogramas e quantis, derivação de séries, limiares, estatística de entrega, ritmo da carga. | ESLint barra `pg`, `ioredis`, `fastify`, `undici`, `node:fs`, `node:net` e `react`. |

## 6. Implantação

**Figura 6.1. Implantação.** Uma máquina, uma rede do Compose (`pve_default`), seis portas publicadas apenas em `127.0.0.1`. Os serviços tracejados só sobem com o perfil indicado.

```mermaid
flowchart TB
  classDef svc fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef store fill:#e8f0fe,stroke:#3b6fd4,color:#15171a
  classDef prof fill:#fff4ec,stroke:#e8590c,color:#15171a,stroke-dasharray: 4 3

  subgraph Host["Máquina de quem avalia: Linux, macOS ou Windows com Docker"]
    subgraph Net["Rede do Compose: pve_default (projeto pve)"]
      web["web<br/>:80 interno"]:::svc
      api["api<br/>:3000"]:::svc
      postgres[("postgres<br/>:5432<br/>volume pve_pgdata")]:::store
      redis[("redis<br/>:6379")]:::store
      prometheus["prometheus<br/>:9090<br/>volume pve_promdata"]:::svc
      grafana["grafana<br/>:3000 interno"]:::svc
      pgx["postgres-exporter<br/>:9187"]:::svc
      rdx["redis-exporter<br/>:9121"]:::svc
      cadv["cadvisor<br/>:8080, privileged"]:::svc
      k6["k6<br/>perfil tools"]:::prof
      k6c["k6-compare<br/>perfil tools"]:::prof
      bench["bench<br/>perfil bench<br/>monta docker.sock"]:::prof
    end
    ports["Portas publicadas só em 127.0.0.1<br/>8090 web, 3000 api, 3001 grafana,<br/>9090 prometheus, 5432 postgres, 6379 redis"]
  end

  web --- ports
  api --- ports
  grafana --- ports
  prometheus --- ports
  postgres --- ports
  redis --- ports
```

| Aspecto | Como é no `infra/docker-compose.yml` |
| --- | --- |
| Entrada | `compose.yaml` na raiz faz `include` do arquivo de `infra/` e fixa `name: pve` (ADR 0010). `docker compose up -d --build --wait` funciona sem `-f`, sem `make` e sem `.env`: toda variável tem padrão de desenvolvimento. |
| Rede | Rede padrão do projeto (`pve_default`). Os contêineres se falam pelo nome do serviço (`postgres`, `redis`, `api`). |
| Portas | `127.0.0.1:8090->80` (`web`), `3000` (`api`), `3001->3000` (`grafana`), `9090` (`prometheus`), `5432` e `6379` (só depuração). O painel usa 8090 porque a 8080 costuma estar ocupada. Os exporters e o cAdvisor não publicam porta. |
| Volumes | `pve_pgdata` (Postgres) e `pve_promdata` (Prometheus), com o prefixo do projeto no Docker (`pve_pve_pgdata`). Ambos descartáveis: `docker compose down -v`. |
| Perfis | `tools` (`k6`, `k6-compare`) e `bench` (`bench`). Sem perfil, sobem 9 serviços: `postgres`, `redis`, `api`, `web`, `prometheus`, `grafana`, `postgres-exporter`, `redis-exporter`, `cadvisor`. |
| Saúde | `postgres` (`pg_isready`), `redis` (`redis-cli ping`), `api` (`/readyz`) e `web` (`/healthz` no nginx) têm healthcheck; `--wait` espera por eles. |
| Endurecimento do k6 | `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `tmpfs` em `/tmp`, usuário sem privilégio; só `../k6` (somente leitura) e `../results` montados. |
| Limites | `api` e `bench` sobem com `ulimits.nofile = 65536` (necessário para milhares de conexões SSE). |
| Único com privilégio | `cadvisor` (`privileged: true`, para ler cgroups) e `bench` (monta `docker.sock` só para ler `GET /containers/{nome}/stats`, risco T-12 em `05`). |

## 7. Fluxos principais

### 7.1 Modo A: polling

**Figura 7.1. Polling.** Uma consulta ao banco por cliente por intervalo, mesmo sem mudança. É a fórmula `CLIENTES / INTERVALO` do README.

```mermaid
sequenceDiagram
  autonumber
  participant C as Navegador /polling
  participant A as api (routes/tickets.ts)
  participant P as postgres

  C->>A: GET /tickets?limit=100 (snapshot inicial)
  A->>P: SELECT ... ORDER BY change_seq DESC LIMIT 100
  P-->>A: linhas
  A-->>C: 200 items, cursor = 900
  loop a cada VITE_POLLING_INTERVAL_MS (padrão 2000 ms)
    C->>A: GET /tickets?since=900
    A->>P: SELECT ... WHERE change_seq > 900 ORDER BY change_seq LIMIT 101
    P-->>A: 0 a n linhas
    A-->>C: 200 items, cursor, hasMore
    Note over C: aplica cada item só se a version for maior
  end
```

### 7.2 Modo B: escrita, evento e SSE

**Figura 7.2. Escrita até a tela.** A resposta ao escritor não espera a publicação; o resultado do `PUBLISH` só vira métrica. O subscriber grava no buffer **antes** de difundir, para que um cliente que reconecta encontre o evento no replay.

```mermaid
sequenceDiagram
  autonumber
  participant W as Escritor (UI, carga ou k6)
  participant A as api (routes/tickets.ts)
  participant P as postgres
  participant R as redis
  participant S as api (subscriber + replayBuffer)
  participant G as api (gateway SSE)
  participant C as Navegador /events

  W->>A: POST /tickets
  A->>P: INSERT ... RETURNING * (db_queries_total{op=write,kind=write})
  P-->>A: ticket (change_seq 901, version 1)
  A-->>W: 201 Created
  A->>R: PUBLISH tickets.changed evento(id 901)
  Note over A: sucesso ou erro vira events_published_total, o commit permanece
  R-->>S: mensagem (events_received_total{result=ok})
  S->>S: buffer.push(evento)
  S->>G: broadcast(evento)
  G-->>C: id: 901, event: ticket, data: JSON
  Note over G: sse_event_lag_seconds mede de emittedAt até o write no socket
  Note over C: applyTicket ignora se a version não for maior
```

### 7.3 Abertura do cliente de eventos

**Figura 7.3. Snapshot, depois stream.** O cliente carrega o snapshot **antes** de abrir o stream e passa o cursor como `lastEventId`: nenhum evento entre os dois passos se perde e o banco é lido uma única vez.

```mermaid
sequenceDiagram
  autonumber
  participant C as Navegador /events (useTicketsEvents)
  participant A as api
  participant P as postgres
  participant G as gateway
  participant B as replayBuffer

  C->>A: GET /tickets?limit=100
  A->>P: SELECT snapshot
  A-->>C: 200 items, cursor = 900
  C->>G: GET /stream?lastEventId=900 (EventSource)
  G->>B: since(900)
  B-->>G: replay: eventos com id maior que 850 (sobreposição de 50), ou reset
  G-->>C: retry: 2000
  G-->>C: event: ready (replay, replayed, floor)
  G-->>C: eventos do replay, depois eventos ao vivo
```

### 7.4 Reconexão com `Last-Event-ID`: replay e reset

**Figura 7.4. Reconexão.** Dentro da cobertura o cliente recebe só o que perdeu (com sobreposição, descartada pela `version`); abaixo do piso recebe `reset`, recarrega o snapshot depois de um jitter e reabre o stream com o novo cursor.

```mermaid
sequenceDiagram
  autonumber
  participant C as Navegador (EventSource)
  participant G as gateway
  participant B as replayBuffer

  Note over C,G: a conexão cai, a última mensagem recebida tinha id 950
  C->>C: espera o retry do servidor (2000 ms)
  C->>G: GET /stream com Last-Event-ID: 950
  G->>B: since(950)
  alt 950 maior ou igual ao coverageFloorId
    B-->>G: eventos com id maior que 900 (sobreposição de 50)
    G-->>C: ready (replay = replayed)
    G-->>C: eventos 901 a N
    Note over C: duplicatas descartadas pela version
  else 950 menor que coverageFloorId (fora da janela ou depois de uma lacuna)
    B-->>G: reset (below_coverage_floor)
    G-->>C: event: reset, cursor = N (sem id)
    C->>C: espera jitter (VITE_RESET_JITTER_MS), recarrega o snapshot
    C->>G: GET /stream?lastEventId=N
  end
```

O frame `reset` não leva `id:` de propósito: ele não pode avançar o `lastEventId` do navegador. Se três `reset` caem em 10 s, o cliente soma 1 s de espera (limitador de laço em `resetPolicy.ts`).

### 7.5 Perda da assinatura do Redis

**Figura 7.5. Lacuna de assinatura.** Ao reconectar, o subscriber refaz a assinatura, lê o maior `change_seq` do banco, sobe o piso e manda `reset` a todos os clientes abertos.

```mermaid
sequenceDiagram
  autonumber
  participant R as redis
  participant S as subscriber
  participant P as postgres
  participant B as replayBuffer
  participant C as clientes SSE

  R--xS: conexão cai (redis_subscriber_connected = 0)
  Note over S: ioredis reconecta com backoff linear de até 3 s
  R-->>S: pronto de novo
  S->>R: SUBSCRIBE tickets.changed (idempotente)
  S->>P: SELECT cursor.current
  P-->>S: 1250
  S->>B: raiseFloor(1250)
  Note over B: qualquer cursor abaixo de 1250 passa a receber reset
  S->>C: broadcastReset(subscriber_gap, 1250)
  C->>C: recarregam o snapshot com jitter
```

### 7.6 Carga de demonstração

**Figura 7.6. Carga de demonstração ([ADR 0011](adr/0011-carga-de-demonstracao-no-navegador.md)).** O botão "Gerar carga" roda no navegador, escreve na mesma API pública e nunca começa sozinho. A execução pertence à **sessão** (`SessionProvider`, ADR 0013), não à página: ela sobrevive à troca de rota e à aba oculta do navegador, o indicador do cabeçalho mostra o andamento em todas as rotas e o Parar do cabeçalho a encerra de qualquer uma. O teto (de pedido: 2.500 escritas/s, 100.000 escritas e 60 s por execução) é do cliente porque a API não tem limite de taxa; o navegador envia no máximo cerca de 1.050 a 1.100 escritas/s e a tela mostra o pedido e o efetivo. Essas escritas não entram nos contadores dos painéis.

```mermaid
sequenceDiagram
  autonumber
  participant U as Pessoa
  participant D as SessionProvider + useDemoLoad
  participant L as domain/demoLoad
  participant A as api
  participant T as Telas (/comparacao, /telemetry) e indicador do cabeçalho

  U->>D: escolhe Leve 2/s, Normal 5/s, Alta 15/s ou Personalizado (1 a 2.500) e clica em Iniciar
  D->>L: createDemoLoad(taxa)
  loop a cada 25 ms, até 60 s ou 100.000 escritas
    D->>L: next(requisições em voo)
    L-->>D: escritas devidas (70% POST, 30% PATCH), descarta e conta as que passariam de 64 em voo
    D->>A: POST /tickets ou PATCH /tickets/:id
    A-->>D: 201 ou 200
    D->>L: report(resultado, id criado)
  end
  Note over U,T: a pessoa navega para outra rota: a execução continua e o indicador do cabeçalho mostra "pedido X/s · efetivo Y/s · N s restantes"
  Note over D,L: aba do navegador oculta: a carga e a coleta continuam, o temporizador estrangulado é recuperado (até 60 s de atraso, limitado aos slots livres em voo) e a coleta roda ao voltar
  Note over D,L: para por pedido (Parar, em qualquer rota), após 60 s, ao atingir 100.000 escritas ou após 3 erros seguidos (5xx ou rede)
  A-->>T: eventos SSE e /metrics refletem as escritas reais
  D-->>U: resumo: escritas enviadas, com erro e descartadas por lentidão
```

### 7.7 Coleta de telemetria

**Figura 7.7. De `/metrics` às séries no cliente (ADR 0007).** O navegador lê o texto de exposição do Prometheus, deriva taxas da diferença entre duas coletas e quantis da diferença entre histogramas, e guarda 15 minutos em um buffer circular. Nada disso toca o banco. A coleta é **única e contínua**, vive no `SessionProvider` desde a primeira renderização do shell e não reinicia ao trocar de rota (a janela, o eixo, a pausa e a aba de detalhes também vivem na sessão); só um recarregamento da página (F5) limpa o histórico, que existe apenas em memória.

```mermaid
sequenceDiagram
  autonumber
  participant P as TelemetryPage (e o resto do app)
  participant H as SessionProvider + useTelemetry
  participant A as api (GET /metrics)
  participant D as domain (prometheus, telemetry, thresholds)

  loop a cada VITE_TELEMETRY_INTERVAL_MS (padrão 2000 ms), em todas as rotas, com a aba visível ou oculta
    H->>A: GET /metrics (accept text/plain, no-store)
    A-->>H: texto de exposição (prom-client)
    H->>D: parseExposition(texto)
    H->>D: derivePoint(coleta anterior, coleta atual, referência de 60 s)
    D-->>H: ponto: taxas por kind, quantis, CPU, SSE, erros
    H->>H: buffer circular (máx. 15 min)
    H-->>P: pontos, estado ok, stale ou error
  end
  Note over H: falha: backoff de 2 vezes o intervalo por falha, até 30 s, e as taxas recomeçam nas duas próximas coletas boas
  P->>D: summarizeHealth e limiares (espelho de alerts.yml)
  P-->>P: KPIs, fluxo do evento, 4 gráficos, abas de detalhes
```

### 7.8 Teste de carga por linha de comando (`k6-compare`)

**Figura 7.8. Como o `k6-compare` mede.** Cada modo é uma execução do mesmo script (`compare.js`) com os mesmos parâmetros; o que se compara são **deltas** dos contadores de `/metrics` lidos no início e no fim da janela, depois da rampa e do aquecimento. A entrega no modo eventos é `n/d`: o k6 puro não lê um stream SSE evento a evento.

```mermaid
sequenceDiagram
  autonumber
  participant U as docker compose run --rm k6-compare
  participant S as compare.sh
  participant K as k6 compare.js (MODE)
  participant A as api
  participant T as table.js

  U->>S: CLIENTS, WRITES_PER_SECOND, DURATION_SECONDS, ...
  loop MODE em polling, depois events
    S->>K: k6 run compare.js (valida faixas seguras antes de qualquer requisição)
    K->>A: setup: garante SEED_TICKETS tickets
    par escritor
      K->>A: POST e PATCH em taxa constante (constant-arrival-rate)
    and clientes
      K->>A: polling: GET /tickets?since= por VU, ou events: GET /stream mantido aberto
    and observador
      K->>A: GET /metrics no início e no fim da janela
    end
    K-->>S: results/k6/MODE-carimbo.json (com a validade da rodada)
  end
  S->>T: k6 run table.js (lê os dois JSON)
  T-->>U: tabela lado a lado, redução de queries/s, entrega do eventos n/d
```

A rodada é **inválida** (e diz o motivo) se menos de 99% dos clientes conectaram, se menos de 99% das escritas planejadas saíram, se 5xx ou requisições com falha passaram de 0,5% ou se um contador da API reiniciou na janela. É uma repetição indicativa; as repetições alternadas e o veredito de referência são do `make bench`.

### 7.9 Orquestração do benchmark de referência

**Figura 7.9. `make bench`.** Repetições alternadas A, B, A, B, A, B, com preparo do banco, aquecimento descartado e leitura dos dois lados (banco e API).

```mermaid
sequenceDiagram
  autonumber
  participant M as scripts/bench.sh
  participant O as bench (orquestrador)
  participant PG as postgres
  participant API as api
  participant K as k6 (escritor)
  participant H as harness de clientes
  participant D as Docker Engine

  M->>M: preflight (docker, compose v2, portas)
  M->>O: docker compose --profile bench run --rm --build bench
  loop repetições alternadas A, B, A, B, A, B
    O->>PG: TRUNCATE tickets e seed
    O->>H: conectar CLIENTS clientes (rampa)
    O->>K: iniciar escritas a WRITES_PER_SECOND
    Note over O: aquecimento WARMUP_SECONDS (descartado)
    O->>PG: pg_stat_statements_reset e leitura-base
    loop 1 Hz durante DURATION_SECONDS
      O->>D: stats de postgres, api e redis
      O->>PG: pg_stat_activity
    end
    O->>PG: pg_stat_statements (calls do papel pve_app)
    O->>API: GET /metrics (db_queries_total)
    H-->>O: amostras de latência de entrega
    O->>O: validar a execução (RN-008)
  end
  O->>O: medianas, razões, veredito RNF-001 a RNF-003
  O-->>M: results/report.md e results/report.json
```

## 8. Modelo de dados

### 8.1 Diagrama ER (Postgres)

**Figura 8.1. Modelo de dados.** Uma tabela de negócio e uma de controle do migrador. Não há tabela de eventos: o evento é efêmero (Redis) e o estado é o ticket.

```mermaid
erDiagram
  TICKETS {
    uuid id PK
    text title
    text description
    text status
    text priority
    int version
    bigint change_seq UK
    timestamptz created_at
    timestamptz updated_at
  }
  SCHEMA_MIGRATIONS {
    text filename PK
    timestamptz applied_at
  }
  TICKETS_CHANGE_SEQ ||--o{ TICKETS : "nextval a cada insert e update"
  TICKETS_CHANGE_SEQ {
    bigint last_value
  }
```

`TICKETS_CHANGE_SEQ` é uma sequência do Postgres, desenhada como entidade só para documentar a relação.

### 8.2 Estruturas no Redis

| Chave ou canal | Tipo | Conteúdo | Retenção |
| --- | --- | --- | --- |
| `tickets.changed` (`EVENTS_CHANNEL`) | Canal Pub/Sub | JSON do evento: `id` (= `change_seq`), `type` (`ticket.created` ou `ticket.updated`), `ticket` completo, `emittedAt` | Nenhuma: entrega no máximo uma vez |

Nenhuma chave é persistida. O buffer de replay vive na memória do gateway (ADR 0004).

### 8.3 DDL e papéis

Arquivo `apps/api/migrations/0001_init.sql` (aplicado na partida da API por `db/migrate.ts`, que registra o arquivo em `schema_migrations`). Os papéis são criados no init do Postgres (`infra/postgres/init/01-init.sql`): `pve_admin` (superusuário de bootstrap, usado só para migrar), `pve_app` (login da API, `SELECT, INSERT, UPDATE` em `tickets`) e `pve_monitor` (`pg_monitor`, usado pelo exporter).

```sql
-- 0001_init.sql
CREATE SEQUENCE tickets_change_seq AS bigint;

CREATE TABLE tickets (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  status      text        NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  priority    text        NOT NULL DEFAULT 'normal'
                          CHECK (priority IN ('low', 'normal', 'high')),
  version     integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  change_seq  bigint      NOT NULL DEFAULT nextval('tickets_change_seq'),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER SEQUENCE tickets_change_seq OWNED BY tickets.change_seq;
CREATE UNIQUE INDEX tickets_change_seq_key ON tickets (change_seq);

CREATE FUNCTION tickets_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.version    := OLD.version + 1;
  NEW.change_seq := nextval('tickets_change_seq');
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER tickets_touch_bu
  BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION tickets_touch();

GRANT SELECT, INSERT, UPDATE ON tickets TO pve_app;
GRANT USAGE, SELECT ON SEQUENCE tickets_change_seq TO pve_app;
```

O gatilho garante o invariante "toda alteração incrementa `version` e renova `change_seq` e `updated_at`" mesmo que alguém atualize a linha por fora da API. O `change_seq` é, ao mesmo tempo, cursor de polling (ADR 0003) e `id:` do evento SSE. Não há `DELETE`: o papel `pve_app` nem tem a permissão.

### 8.4 Frames SSE

| Frame | Quando | Leva `id:` |
| --- | --- | --- |
| `retry: <ms>` | Na abertura e no encerramento gracioso | Não |
| `event: ready` com `{replay, replayed, floor}` | Na abertura, depois do replay calculado | Não |
| `event: ticket` com o evento completo | Replay e eventos ao vivo | Sim (`change_seq`) |
| `event: reset` com `{reason, cursor}` | Abaixo do piso de cobertura ou lacuna de assinatura | **Não**, para não avançar o `lastEventId` |
| `: hb` (comentário) | A cada `SSE_HEARTBEAT_SECONDS` (15 s) | Não |

## 9. Decisões e ADRs

| Decisão | Motivo resumido | ADR |
| --- | --- | --- |
| SSE em vez de WebSocket | Fluxo unidirecional, HTTP puro, reconexão e `Last-Event-ID` nativos. | [0001](adr/0001-sse-vs-websocket.md) |
| Redis Pub/Sub em vez de Streams | Simplicidade; Streams é a evolução para replay durável. | [0002](adr/0002-pubsub-vs-streams.md) |
| Cursor por `change_seq`, não por timestamp | Monotônico e comparável; sem colisão nem retrocesso de relógio. | [0003](adr/0003-cursor-por-change-seq.md) |
| Buffer de replay no gateway, com piso de cobertura | Replay sem tocar no banco; honestidade sobre a lacuna. | [0004](adr/0004-buffer-de-replay-no-gateway.md) |
| Contagem de queries no banco; mesmo harness nos dois modos | Evidência independente da instrumentação; comparação simétrica. | [0005](adr/0005-metodologia-do-benchmark.md) |
| `pg` direto e monorepo pnpm | Menos abstração entre a consulta e o `pg_stat_statements`. | [0006](adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md) |
| Telemetria lida de `/metrics` no navegador, gráficos SVG próprios | Painel independente do Prometheus; CSP intacta; sem dependência de gráficos. | [0007](adr/0007-dashboard-de-telemetria-no-cliente.md) |
| Tokens e CSS Modules, sem Tailwind nem Radix | Radix injeta `<style>` e obrigaria `unsafe-inline`. | [0008](adr/0008-redesign-do-painel-tokens-e-css-modules.md) |
| k6 como serviço de linha de comando, script fixo, sem serviço `loadlab` | O k6 roda em Docker e a tela usa a carga no navegador; um serviço de carga separado foi descartado. | [0009](adr/0009-k6-como-servico-de-linha-de-comando.md) |
| `compose.yaml` na raiz, sem `make` e sem `.env` | Qualquer pessoa executa com só Docker. | [0010](adr/0010-execucao-por-qualquer-pessoa-compose-na-raiz.md) |
| Carga de demonstração no navegador, com teto no cliente | A API não tem limite de taxa; a carga é pedida e limitada pela interface. | [0011](adr/0011-carga-de-demonstracao-no-navegador.md) |
| Rótulo `kind` nas métricas de banco e HTTP | Custo por tipo de requisição medido no servidor, não inferido. | [0012](adr/0012-rotulo-kind-nas-metricas.md) |
| REST e gateway no mesmo processo | Instância única na v0.1; separar é mudança de implantação. | Seção 12 |
| Publicação logo após o commit, sem outbox | O foco é a leitura; a escrita dupla é limitação declarada. | Seção 10 |
| Evento carrega o ticket completo | O cliente não lê o banco ao receber o evento (RN-006). | `03` |

## 10. Consistência e modos de falha

| Cenário | Efeito | Tratamento |
| --- | --- | --- |
| Commit ok, `PUBLISH` falha ou o processo cai entre os dois | Evento perdido; `/events` não vê a mudança até o próximo `reset` ou ressincronização. | `events_published_total{result="error"}`; ressincronização opcional (`VITE_EVENTS_RESYNC_SECONDS`, 0 = desligada); outbox no roadmap. |
| Redis fora | Escritas continuam, a difusão para, `readyz` fica 503. | Ao voltar, o subscriber sobe o piso e os clientes recebem `reset` (figura 7.5). |
| Postgres fora | Leituras e escritas falham com 503 `dependency_unavailable`; streams abertos continuam com o que já estava em trânsito. | `readyz` 503; runbook RB-03. |
| Reinício da API | Buffer vazio e conexões SSE derrubadas. | Clientes reconectam; o piso começa no cursor atual; cursor antigo recebe `reset`. |
| Cliente lento | O buffer do socket cresce. | Desconexão acima de `SSE_MAX_BUFFERED_BYTES` (`sse_clients_dropped_total{reason="slow"}`); o cliente reconecta e faz replay. |
| Eventos fora de ordem entre escritores concorrentes | O `id` 11 chega antes do 10. | Sobreposição do replay (`SSE_REPLAY_OVERLAP`) e idempotência por `version`. |
| Lacuna de commit no cursor de polling | Uma transação de `change_seq` menor confirma depois da maior e pode ser pulada. | Escritas são instrução única, janela de microssegundos; limitação aceita e documentada (ADR 0003). |
| `k6-compare` interrompido ou rodada inválida | Sem tabela, ou tabela marcando a rodada como inválida com o motivo. | Runbook RB-09 em `06`. |

## 11. Atributos de qualidade e táticas

| Atributo | Meta | Táticas |
| --- | --- | --- |
| Desempenho (banco) | Redução de queries/s de pelo menos 90% (RNF-001); medido: 96,1% | Evento com o ticket completo; leitura só no snapshot; índice único em `change_seq`. |
| Desempenho (latência) | P95 de entrega abaixo de 200 ms (RNF-002); medido: 45 ms | Uma serialização por evento, escrita direta nos sockets, nenhuma leitura ao banco no caminho do evento. |
| Confiabilidade | Replay dentro da janela, `reset` fora dela | Piso de cobertura; subscriber sobe o piso após lacuna; cliente idempotente; encerramento gracioso. |
| Escalabilidade (futura) | Segundo gateway sem quebrar o replay | IDs de evento globais, buffer por instância, nenhuma afinidade de sessão exigida. |
| Observabilidade | Métricas do catálogo, logs JSON, telemetria na tela | `prom-client`, `pino` com `requestId`, Grafana provisionado, `/telemetry`. |
| Testabilidade | Domínio puro e cobertura alta | Sem I/O no domínio, relógio injetável, Testcontainers para adaptadores, E2E contra a stack real. |
| Reprodutibilidade | Só Docker | Compose com versões fixadas, harness e k6 em contêiner, relatório com hardware e parâmetros. |
| Segurança | Superfície mínima | Portas em `127.0.0.1`, papéis de banco separados, validação de entrada, limite de corpo, CORS restrito, CSP sem `unsafe-inline`, k6 sem privilégios. |
| Acessibilidade | Sem violação séria ou crítica no axe | Tema claro e escuro, teclado, tabela alternativa por gráfico, `prefers-reduced-motion`. |
| Desempenho do front | Bundle inicial até 130 kB (JS) e 8 kB (CSS) gzip | Rotas sob demanda; orçamento imposto no build; medido: 114,75 kB e 5,61 kB. |
| Manutenibilidade | Troca de componente isolada | Interfaces `EventPublisher` e `ReplayStore` no domínio; SQL concentrado em `ticketsRepo.ts`. |

## 12. Restrições

- Node.js 22 e TypeScript em todo o código.
- PostgreSQL 16 com `pg_stat_statements` habilitado (a contagem no lado do banco depende dele).
- Redis 7 como barramento, sem persistência de eventos.
- Execução em contêineres; o `bench` exige o socket do Docker montado.
- Docker Compose v2 (2.20 ou mais novo: o `compose.yaml` da raiz usa `include`).
- Sem autenticação, multi-instância ou WebSocket na v0.1.
- Navegadores limitam as conexões HTTP/1.1 por origem (em geral 6): muitas abas na mesma origem enfileiram conexões SSE. Não afeta o harness (não usa navegador). Registrado no ADR 0001.

## 13. Evolução

| Evolução | Gatilho | Impacto na arquitetura |
| --- | --- | --- |
| Duas ou mais instâncias da API atrás de proxy | Escala ou demonstração de fan-out distribuído | Cada instância assina o canal e mantém o seu buffer; reconexão em outra instância cai em replay ou `reset`; proxy sem buffering de resposta. |
| Outbox transacional para a publicação | Perda por escrita dupla se tornar inaceitável | Tabela de outbox na mesma transação e relay para o Redis. |
| Redis Streams como backend de replay | Replay durável além da janela ou do reinício | `ReplayStore` com implementação em Streams (`XADD`, `XRANGE`, `MAXLEN`); substitui parcialmente o ADR 0004 e complementa o 0002. |
| Gateway como serviço próprio | Perfis de escala diferentes para REST e SSE | Mesmo código, outro entrypoint; exige decidir onde publicar. |
| Modo C (long polling) | Pergunta recorrente de avaliadores | Novo modo no harness e no front; não altera o contrato. |
| Autenticação | Uso fora do laboratório | Fora do escopo; exigiria revisar `05` e o ADR 0001 (cookies em SSE). |
