# 06. Observabilidade e operação

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Todos os valores de SLO abaixo são **alvos**, não medições; nenhuma medição existe até o primeiro `make bench`.

## 1. Objetivos de observabilidade

1. Mostrar **ao vivo** o efeito da troca de modo: queries/s, transações no banco, CPU, P95 e conexões (RF-007, US-003).
2. Dar ao operador do gateway sinais para diagnosticar capacidade, cliente lento, lacuna de assinatura e tempestade de `reset`.
3. Sustentar o relatório do benchmark com uma segunda fonte (a métrica da API) que valida a primeira (`pg_stat_statements`), conforme ADR 0005.

## 2. SLIs e SLOs (alvos)

Contexto: laboratório local. Os SLOs não têm orçamento de erro contratual; servem para definir "saudável" nos painéis, nos alertas e no veredito do benchmark.

| ID | SLI (como se mede) | Alvo | Janela | Fonte |
| --- | --- | --- | --- | --- |
| SLO-01 | Latência de entrega P95, da escrita ao cliente, modo eventos (RNF-002) | < 200 ms | Janela de medição do bench | Harness (`updatedAt` → recebimento) |
| SLO-01b | Lag no servidor P95: da emissão ao `write` no socket | < 50 ms (alvo auxiliar) | 5 min | `sse_event_lag_seconds` |
| SLO-02 | Disponibilidade de `/readyz` | ≥ 99% | Durante uma execução | Prometheus (`up` e `probe` do alvo `api`) |
| SLO-03 | Latência de `POST /tickets` P95 | < 50 ms | 5 min | `http_request_duration_seconds{route="/tickets",method="POST"}` |
| SLO-04 | Taxa de resposta 5xx | < 0,1% | 5 min | `http_requests_total{status=~"5.."}` |
| SLO-05 | Reconexões dentro da janela que terminam em replay (e não em `reset`) | ≥ 99% | 1 h, sem falha de Redis | `sse_replay_requests_total{result}` |
| SLO-06 | Redução de queries/s no banco, eventos contra polling (RNF-001) | ≥ 90% | Janela de medição do bench | Relatório do bench |

O alvo SLO-01b é mais severo que o SLO-01 de propósito: o lag medido no servidor não inclui a escrita nos sockets dos clientes nem o tempo de leitura no cliente, e precisa deixar folga para eles.

## 3. Métricas

Todas expostas em `GET /metrics` da API (prom-client). Nomes idênticos aos dos demais documentos. Rótulos de baixa cardinalidade.

| Métrica | Tipo | Rótulos | Descrição |
| --- | --- | --- | --- |
| `http_requests_total` | counter | `method`, `route`, `status`, `kind` | Requisições HTTP (`route` é o padrão da rota, não o caminho real). `kind` (RF-014, lista fechada): `snapshot` (GET /tickets sem `since`), `poll` (com `since`), `resync` (com `since` e cabeçalho `x-pve-kind: resync`; outros valores do cabeçalho são ignorados), `write` (POST/PATCH em /tickets e /tickets/{id}), `other` (o resto) |
| `http_request_duration_seconds` | histogram | `method`, `route`, `status`, `kind` | Duração; buckets 0,005 a 5 s; `kind` como em `http_requests_total` |
| `db_queries_total` | counter | `op` (`read`, `write`), `kind` | Queries enviadas ao Postgres pelo repositório. `kind` vem da consulta nomeada: `snapshot` (`tickets.snapshot`), `poll` (`tickets.list_since`), `write` (`tickets.insert`, `tickets.update`, `tickets.update_probe`), `other` (as demais). `resync` não aparece aqui (indistinguível no banco); só em `http_requests_total`. `sum by (op)` segue válido |
| `db_query_duration_seconds` | histogram | `op` | Duração da query vista pela API |
| `db_pool_connections` | gauge | `state` (`total`, `idle`, `waiting`) | Estado do pool do `pg` |
| `sse_clients_connected` | gauge | nenhum | Conexões SSE abertas |
| `sse_max_connections` | gauge | nenhum | Valor configurado de `SSE_MAX_CONNECTIONS` |
| `sse_connections_rejected_total` | counter | nenhum | Conexões recusadas por capacidade (503) |
| `sse_events_sent_total` | counter | nenhum | Frames `ticket` escritos (soma sobre conexões) |
| `sse_clients_dropped_total` | counter | `reason` (`slow`, `error`, `shutdown`) | Conexões encerradas pelo servidor |
| `sse_replay_requests_total` | counter | `result` (`none`, `replayed`, `reset`) | Conexões por resultado do replay |
| `sse_replay_buffer_size` | gauge | nenhum | Eventos no buffer |
| `sse_replay_max_events` | gauge | nenhum | Valor configurado de `SSE_REPLAY_MAX_EVENTS` |
| `sse_replay_coverage_floor_id` | gauge | nenhum | `coverageFloorId` atual |
| `sse_event_lag_seconds` | histogram | nenhum | `emittedAt` até o `write` no socket; buckets 0,001 a 1 s |
| `events_published_total` | counter | `result` (`ok`, `error`) | Resultado do `PUBLISH` |
| `events_received_total` | counter | `result` (`ok`, `invalid`) | Mensagens recebidas do canal |
| `redis_subscriber_connected` | gauge | nenhum | 1 se a assinatura está ativa |
| `process_*`, `nodejs_*` | vários | | Métricas padrão do `prom-client` (`collectDefaultMetrics`) |

Métricas de exporters usadas nos painéis: `pg_stat_database_xact_commit`, `pg_stat_database_numbackends` (postgres-exporter); `redis_connected_clients`,
`redis_commands_processed_total` (redis-exporter); `container_cpu_usage_seconds_total`, `container_memory_working_set_bytes` (cAdvisor, rótulo `name`).
`[A DEFINIR: Léo]` confirmar nomes e rótulos nas versões fixadas (AD-03).

Diferença deliberada entre fontes: o painel "Queries/s da API" usa `db_queries_total` (instrumentação da aplicação); o relatório do bench usa
`pg_stat_statements` (lado do banco). Elas devem concordar em até 5% (LT-006); se não concordarem, há query fora do repositório ou instrumentação incompleta.

## 4. Logs

- Formato JSON, uma linha por evento (`pino`). Campos fixos: `time`, `level`, `msg`, `requestId`. Em requisições: `method`, `route`, `status`, `durationMs`.
- Sem IP, sem corpo, sem credenciais (`05`, seção 4.5).
- Eventos de log nomeados em `msg` (estáveis, usados nos runbooks):

| `msg` | Nível | Quando |
| --- | --- | --- |
| `server_started` | info | Escuta iniciada, com `port` e configuração não sensível |
| `migration_applied` | info | Migração aplicada na partida |
| `publish_failed` | error | `PUBLISH` falhou ou excedeu `PUBLISH_TIMEOUT_MS` |
| `subscriber_ready` / `subscriber_gap` | info / warn | Assinatura (re)estabelecida; lacuna detectada com o novo piso |
| `sse_rejected` | warn | Conexão recusada por capacidade |
| `sse_dropped` | warn | Cliente derrubado, com `reason` |
| `event_invalid` | warn | Mensagem do canal descartada |
| `shutdown_begin` / `shutdown_done` | info | Encerramento gracioso |

- Nível padrão `info`; `debug` registra cada replay (cursor, tamanho) e não deve ser usado em benchmark.

## 5. Traces

**Fora da v0.1, por decisão.** Há um único serviço de aplicação e a correlação necessária cabe no `x-request-id` presente em resposta e logs.
Instrumentação OpenTelemetry (spans de `POST /tickets`, `PUBLISH`, difusão) entra no roadmap junto com a multi-instância (v0.2), quando o caminho passa a
cruzar processos. Até lá, o lag da difusão é medido por histograma (`sse_event_lag_seconds`), que responde à pergunta que um trace responderia.

## 6. Dashboards

Provisionados em `infra/grafana/provisioning/` (datasource e *provider*) e `infra/grafana/dashboards/pve-overview.json`. Dashboard `uid: pve-overview`, título **Polling vs Events**.
O JSON é versionado; edições manuais no Grafana não persistem (o *provider* tem `allowUiUpdates: false`).

| Linha | Painel | Consulta (PromQL) | Responde a |
| --- | --- | --- | --- |
| Banco | Queries/s da API por tipo | `sum by (op) (rate(db_queries_total[30s]))` | Quanto o banco é lido e escrito, por modo |
| Banco | Transações/s no banco | `rate(pg_stat_database_xact_commit{datname="pve"}[30s])` | Visão do próprio banco, independente da API |
| Banco | CPU do Postgres (% de um núcleo) | `rate(container_cpu_usage_seconds_total{name="pve-postgres"}[30s]) * 100` | O ganho em CPU |
| Banco | Conexões abertas | `pg_stat_database_numbackends{datname="pve"}` e `db_pool_connections{state=~"total\|idle\|waiting"}` | Pressão no pool |
| API | CPU da API (% de um núcleo) | `rate(container_cpu_usage_seconds_total{name="pve-api"}[30s]) * 100` | O custo que se desloca para o gateway |
| API | P95 HTTP por rota | `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket[1m])))` | Latência de polling e de escrita |
| API | Taxa de erro 5xx | `sum(rate(http_requests_total{status=~"5.."}[1m])) / sum(rate(http_requests_total[1m]))` | SLO-04 |
| Eventos | Clientes SSE conectados | `sse_clients_connected` e `sse_max_connections` | Capacidade |
| Eventos | Lag do evento P95 e P99 | `histogram_quantile(0.95, sum by (le) (rate(sse_event_lag_seconds_bucket[1m])))` | SLO-01b |
| Eventos | Publicados por segundo e erros | `rate(events_published_total[1m])` por `result` | Saúde do `PUBLISH` |
| Eventos | Replay: resultado por segundo | `sum by (result) (rate(sse_replay_requests_total[1m]))` | Reconexões, `reset` |
| Eventos | Buffer de replay e piso | `sse_replay_buffer_size`, `sse_replay_coverage_floor_id` | Janela efetiva |
| Redis | Clientes e comandos/s | `redis_connected_clients`, `rate(redis_commands_processed_total[30s])` | Custo no barramento |
| Assinatura | Estado da assinatura | `redis_subscriber_connected` | Lacunas |

Sem dados (Prometheus recém-iniciado) os painéis exibem "No data" sem erro (US-003-CA-03).

### 6.x Painel web: comparação e telemetria (US-006, US-007)

O painel web tem quatro rotas, todas na largura total e dentro da primeira dobra em 1440x900 e 1920x1080 (ADR 0008): `/comparacao` (inicial), `/polling`, `/events` e `/telemetry`. A coleta de `/metrics` (ADR 0007) alimenta só a telemetria; a comparação e as telas de tickets medem no navegador.

**`/comparacao`** responde "quanto o banco economiza com eventos e quanto isso custa?". Mostra polling e eventos lado a lado, cada um com KPIs (requisições HTTP deste painel em req/min, entrega p50 e p95, recebidos/s) e uma tabela compacta, um gráfico de requisições acumuladas e o cartão "Referência do benchmark". Esse cartão lê `features/compare/benchmark-reference.json`, gerado por `sync-benchmark-reference.mjs` a partir de `results/example-report.json` e conferido por teste; é rotulado como referência e nunca se mistura com os valores ao vivo. A página dobra a carga (dois feeds ao mesmo tempo); a medição oficial é o `make bench`, com a aba fechada.

**`/telemetry`** responde "o sistema está saudável e para onde vai o custo, banco ou API?", em ordem de leitura: veredito (pílula de saúde e faixa de atenção com espaço reservado), sete KPIs (leituras no banco, requisições na API, lag no servidor p95, erros 5xx, conexões SSE, fan-out e CPU da API), o fluxo do evento (POST, Postgres, Redis PUBLISH, gateway, SSE) com a taxa em cada etapa, quatro gráficos (carga no banco por `kind`, requisições por `kind`, latência p95 contra os SLOs, custo na API) e detalhes em abas (latência, erros, saturação, eventos).

- **Taxas e quantis:** taxas vêm da diferença entre duas coletas de contadores (reinício não gera taxa negativa e aparece como "API reiniciada"); quantis de histograma usam interpolação linear em janela móvel, e abaixo de 20 amostras o painel mostra "amostra insuficiente".
- **`kind`:** `db_queries_total` e `http_requests_total` são rotulados com `snapshot`, `poll`, `resync`, `write` e `other` (RF-014), de modo que o custo por tipo de requisição é medido no servidor, não inferido. `resync` só existe nas métricas HTTP.
- **Estados:** ok não mostra chip; atenção e crítico mostram ícone e texto; "sem dados" não é zero. Acima de 3 intervalos sem coleta, os KPIs esmaecem como "desatualizado" e o último valor não aparece como atual.
- **Limiares:** ficam em um único módulo (`apps/web/src/domain/thresholds.ts`), cada um com a origem (`alerts.yml`, SLO ou escolha de apresentação), e um teste os confere contra `infra/prometheus/alerts.yml`. Os de escolha de apresentação (5xx acima de 0,1% e 1%, lag do servidor acima de 50 ms e 200 ms, tolerância de 1 na integridade publicados e recebidos) são a calibrar com dados reais.
- **Nomes:** "entrega" é a medida no cliente (`Date.now()` no recebimento menos `updatedAt`, com a premissa de relógio único, PRE-02); "lag no servidor" é o histograma `sse_event_lag_seconds`; "requisições" é HTTP; "queries" é o banco.
- **O que saiu e por quê:** o placar de atraso do event loop (a resolução de 10 ms do `monitorEventLoopDelay` é um artefato, não um atraso real) e o placar do piso de cobertura (um id interno; virou tooltip do buffer de replay).
- **Fora do experimento:** as coletas de `/metrics` não entram no contador de requisições do painel nem consultam o banco, e o tráfego mostrado exclui `/metrics`, `/healthz`, `/readyz` e `/stream`.
- **Acessibilidade e segurança:** axe sem violações sérias ou críticas em todas as rotas e abas, nos dois temas; navegação por teclado; tabela alternativa por gráfico; `prefers-reduced-motion`; CSP sem `unsafe-inline`, fontes e scripts só da própria origem.

## 7. Prometheus

`infra/prometheus/prometheus.yml`:

```yaml
global:
  scrape_interval: 5s
  evaluation_interval: 5s

rule_files:
  - /etc/prometheus/alerts.yml

scrape_configs:
  - job_name: api
    metrics_path: /metrics
    static_configs:
      - targets: ["api:3000"]
  - job_name: postgres-exporter
    static_configs:
      - targets: ["postgres-exporter:9187"]
  - job_name: redis-exporter
    static_configs:
      - targets: ["redis-exporter:9121"]
  - job_name: cadvisor
    static_configs:
      - targets: ["cadvisor:8080"]
```

O intervalo de 5 s é escolha de laboratório (resolução fina para benchmarks curtos) e custa mais armazenamento que o usual de 15 s; os dados vivem no volume do Prometheus, descartável.

## 8. Alertas

Regras em `infra/prometheus/alerts.yml`, validadas por `promtool check rules` (OT-003). A v0.1 **não inclui Alertmanager**: os alertas aparecem na aba *Alerts* do Prometheus e servem de
demonstração de qual condição merece notificação em produção.

```yaml
groups:
  - name: pve
    rules:
      - alert: PveApiDown
        expr: up{job="api"} == 0
        for: 30s
        labels: { severity: critical }
        annotations:
          summary: "API fora do ar"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-01-api-fora-do-ar"

      - alert: PveSubscriberDisconnected
        expr: redis_subscriber_connected == 0
        for: 15s
        labels: { severity: critical }
        annotations:
          summary: "Gateway sem assinatura do Redis"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-02-redis-fora-ou-assinatura-perdida"

      - alert: PvePublishErrors
        expr: sum(rate(events_published_total{result="error"}[1m])) > 0
        for: 1m
        labels: { severity: warning }
        annotations:
          summary: "Falhas ao publicar eventos"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-02-redis-fora-ou-assinatura-perdida"

      - alert: PvePostgresUnavailable
        expr: sum(rate(http_requests_total{status="503"}[1m])) > 0 and sum(rate(http_requests_total{route="/tickets",status="200"}[1m])) == 0
        for: 30s
        labels: { severity: critical }
        annotations:
          summary: "Postgres indisponível para a API"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-03-postgres-fora-ou-pool-saturado"

      - alert: PveDbPoolSaturated
        expr: db_pool_connections{state="waiting"} > 0
        for: 30s
        labels: { severity: warning }
        annotations:
          summary: "Requisições esperando conexão do pool"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-03-postgres-fora-ou-pool-saturado"

      - alert: PveSseNearCapacity
        expr: sse_clients_connected > 0.9 * sse_max_connections
        for: 1m
        labels: { severity: warning }
        annotations:
          summary: "Gateway acima de 90% da capacidade de conexões"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-04-gateway-saturado-ou-cliente-lento"

      - alert: PveSseSlowClientDrops
        expr: sum(rate(sse_clients_dropped_total{reason="slow"}[5m])) > 0.1
        for: 2m
        labels: { severity: warning }
        annotations:
          summary: "Muitos clientes lentos derrubados"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-04-gateway-saturado-ou-cliente-lento"

      - alert: PveReplayBufferNearCap
        expr: sse_replay_buffer_size > 0.9 * sse_replay_max_events
        for: 2m
        labels: { severity: warning }
        annotations:
          summary: "Buffer de replay perto do teto; a janela efetiva está encurtando"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-05-tempestade-de-reset"

      - alert: PveResetStorm
        expr: sum(rate(sse_replay_requests_total{result="reset"}[1m])) > 5
        for: 1m
        labels: { severity: warning }
        annotations:
          summary: "Muitos clientes recebendo reset"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-05-tempestade-de-reset"

      - alert: PveHighErrorRate
        expr: sum(rate(http_requests_total{status=~"5.."}[2m])) / sum(rate(http_requests_total[2m])) > 0.01
        for: 2m
        labels: { severity: warning }
        annotations:
          summary: "Taxa de 5xx acima de 1%"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-03-postgres-fora-ou-pool-saturado"

      - alert: PveDeliveryLagHigh
        expr: histogram_quantile(0.95, sum by (le) (rate(sse_event_lag_seconds_bucket[2m]))) > 0.2
        for: 2m
        labels: { severity: warning }
        annotations:
          summary: "P95 do lag de entrega acima de 200 ms"
          runbook: "docs/06-observabilidade-e-operacao.md#rb-04-gateway-saturado-ou-cliente-lento"
```

Os limiares dos alertas (1%, 0,1 req/s, 5 resets/s) são pontos de partida e `[A DEFINIR: Léo]` calibrar com as primeiras medições.

## 9. Runbooks

Formato: sintoma, diagnóstico, ação, verificação.

### RB-01 API fora do ar

- **Sintoma**: alerta `PveApiDown`; painel sem dados da API; `curl localhost:3000/healthz` falha.
- **Diagnóstico**: `docker compose -f infra/docker-compose.yml ps` e `logs api --tail 200`. Procurar `server_started` ausente, erro de migração, `ECONNREFUSED` para Postgres ou Redis, ou `EMFILE` (descritores).
- **Ação**: corrigir a causa (variável inválida falha na partida com mensagem objetiva; Postgres ou Redis ainda subindo resolve-se esperando o `healthcheck`); `docker compose up -d api`.
- **Verificação**: `/readyz` 200; clientes SSE reconectam e recebem `ready`.

### RB-02 Redis fora ou assinatura perdida

- **Sintoma**: `PveSubscriberDisconnected` e `PvePublishErrors`; no modo eventos, tickets novos não aparecem; `POST /tickets` continua 201.
- **Diagnóstico**: `redis_subscriber_connected`, `docker compose logs redis api`, `docker compose exec redis redis-cli ping`.
- **Ação**: restaurar o Redis. Ao voltar, o subscriber sobe o piso e envia `reset` (log `subscriber_gap`); os clientes recarregam o snapshot com jitter.
- **Verificação**: `redis_subscriber_connected = 1`; `rate(sse_replay_requests_total{result="reset"})` sobe e volta a zero; o estado dos clientes converge com `GET /tickets` (invariante do CH-001).
- **Nota**: eventos publicados durante a queda não são recuperáveis por replay; são cobertos pelo `reset`. Perda por falha só do `PUBLISH` com o Redis saudável só é coberta por `VITE_EVENTS_RESYNC_SECONDS` > 0.

### RB-03 Postgres fora ou pool saturado

- **Sintoma**: `PvePostgresUnavailable`, `PveDbPoolSaturated` ou `PveHighErrorRate`; `/readyz` 503 com `postgres: down`; respostas 503 `dependency_unavailable`.
- **Diagnóstico**: `db_pool_connections{state="waiting"}`; `docker compose logs postgres`; em modo polling com muitos clientes, calcular a pressão esperada `CLIENTS / POLL_INTERVAL_MS` e conferir `db_queries_total`.
- **Ação**: Postgres caído: restaurar o contêiner (o volume preserva os dados). Pool saturado em polling: **é o fenômeno que o projeto demonstra**; reduzir `CLIENTS`, aumentar `POLL_INTERVAL_MS` ou, só para investigação, `DB_POOL_MAX`.
- **Verificação**: `waiting` volta a 0; 5xx zerado; o stream seguiu aberto durante a queda (CH-003).

### RB-04 Gateway saturado ou cliente lento

- **Sintoma**: `PveSseNearCapacity`, `PveSseSlowClientDrops` ou `PveDeliveryLagHigh`; `sse_connections_rejected_total` subindo; CPU da API alta.
- **Diagnóstico**: `sse_clients_connected` contra `sse_max_connections`; `rate(sse_events_sent_total)` ≈ `escritas/s × clientes`; `nodejs_eventloop_lag_seconds` (métrica padrão); descritores (`process_open_fds` contra `ulimit`).
- **Ação**: reduzir clientes ou escritas; aumentar `SSE_MAX_CONNECTIONS` só se `process_open_fds` tiver folga e o `ulimits.nofile` do compose permitir; para cliente lento, nada a fazer além de aceitar a desconexão (é o comportamento projetado).
- **Verificação**: lag P95 abaixo de 200 ms; `sse_clients_dropped_total{reason="slow"}` estabilizado.

### RB-05 Tempestade de `reset`

- **Sintoma**: `PveResetStorm` ou `PveReplayBufferNearCap`; pico de `GET /tickets` sem `since` logo após uma falha.
- **Diagnóstico**: causa provável é lacuna de assinatura (RB-02), reinício da API ou janela de replay curta demais para a taxa de escrita (`sse_replay_buffer_size` perto de `sse_replay_max_events` com piso subindo por tamanho).
- **Ação**: confirmar o jitter (`VITE_RESET_JITTER_MS`) nos clientes; aumentar `SSE_REPLAY_MAX_EVENTS` se a causa for tamanho (uso de memória ≈ eventos × tamanho médio do frame, a medir); evitar reinícios simultâneos de API e Redis.
- **Verificação**: taxa de `reset` volta a zero em poucos segundos; sem pico sustentado de leituras no banco.

### RB-06 Benchmark inconsistente ou inválido

- **Sintoma**: relatório com execução INVÁLIDA, variação grande entre repetições ou discrepância entre as contagens de queries (LT-006).
- **Diagnóstico**: ler a seção "Execuções inválidas" do `report.md`; conferir CPU do `pve-bench` (RISK-03), clientes conectados, `dropped_iterations` do k6, outros processos pesados na máquina, modo de energia do notebook.
- **Ação**: fechar aplicações; reduzir `CLIENTS` até a execução ficar válida; aumentar `BENCH_REPEATS`; em Docker Desktop, conferir CPU e memória atribuídas à VM; reexecutar. Nunca editar o relatório à mão.
- **Verificação**: execuções válidas e intervalo min-máx estreito.

### RB-07 Portas ou descritores esgotados

- **Sintoma**: `EADDRNOTAVAIL`, `EMFILE`, `ECONNRESET` em massa no harness com `CLIENTS` alto (RISK-04).
- **Ação**: conferir `ulimits.nofile` dos serviços no compose; em Linux, faixa de portas efêmeras (`net.ipv4.ip_local_port_range`) e `somaxconn`; reduzir `CLIENTS`; rodar o harness em mais de um contêiner `[A DEFINIR: Léo]` se `CLIENTS` > 10.000 for desejado.

### RB-08 Grafana sem dados

- **Sintoma**: painéis em "No data".
- **Diagnóstico**: Prometheus em `localhost:9090/targets`: algum alvo `down`; rótulo `name` do cAdvisor diferente de `pve-postgres` (AD-03) nos painéis de CPU; datasource provisionado apontando para `http://prometheus:9090`.
- **Ação**: corrigir o alvo ou o rótulo no JSON do dashboard (e commitar); `docker compose restart grafana`.

## 10. Capacidade

Nenhum número abaixo é medição; são fórmulas para dimensionar e conferir.

| Recurso | Fórmula | Exemplo (parâmetros padrão, aritmética) |
| --- | --- | --- |
| Leituras/s no polling | `CLIENTS / (POLL_INTERVAL_MS / 1000)` | 1000 / 2 = 500 |
| Escritas/s no banco (eventos) | `WRITES_PER_SECOND` | 20 |
| Redução esperada | `L ÷ (L + W)`, com `L` do polling | 500 ÷ 520 ≈ 96,2% |
| Escritas em socket por segundo (fan-out) | `WRITES_PER_SECOND × clientes SSE` | 20 × 1000 = 20.000 |
| Concorrência média no pool (Lei de Little) | `taxa de queries × latência média da query` | `500 × latência`; a medir a latência |
| Descritores necessários na API | `SSE_MAX_CONNECTIONS + DB_POOL_MAX + margem (~50)` | 10.000 + 20 + 50 < `nofile` 65.536 |
| Eventos no buffer | `WRITES_PER_SECOND × SSE_REPLAY_WINDOW_SECONDS` limitado por `SSE_REPLAY_MAX_EVENTS` | 20 × 120 = 2.400 (teto 10.000) |
| Escrita máxima sem encurtar a janela | `SSE_REPLAY_MAX_EVENTS / SSE_REPLAY_WINDOW_SECONDS` | 10.000 / 120 ≈ 83 escritas/s |
| Memória do buffer | `eventos × tamanho médio do frame` | A medir |
| Memória por conexão SSE | Medir com `process_resident_memory_bytes` variando `CLIENTS` | A medir |

O gargalo esperado do modo eventos não é o banco, é o **laço de eventos do Node** fazendo `writes por segundo × clientes` escritas em socket; por isso o relatório publica a CPU da API ao lado da do banco.
Se `nodejs_eventloop_lag_seconds` subir antes de 200 ms de P95, o passo seguinte é dividir o fan-out (segundo processo ou gateway separado, `02`, seção 12).

## 11. Backup e restauração

O único estado é o volume `pve_pgdata` (Postgres). Ele é **descartável por design**: `make seed` o repovoa e `make clean` o remove. Não há backup agendado.
Para guardar um estado de demonstração:

```bash
docker compose -f infra/docker-compose.yml exec -T postgres pg_dump -U pve_admin -d pve --format=custom > results/pve-demo.dump
docker compose -f infra/docker-compose.yml exec -T postgres pg_restore -U pve_admin -d pve --clean --if-exists < results/pve-demo.dump
```

Após restaurar, os clientes abertos devem ser recarregados: o cursor (`change_seq`) pode estar à frente ou atrás do banco restaurado, e o replay em memória não conhece o novo estado.
Prometheus e Grafana são reconstruíveis por configuração; seus volumes não entram em backup. O Redis não guarda nada que precise ser restaurado.
