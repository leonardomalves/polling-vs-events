# 06. Observabilidade e operação

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Os SLOs abaixo são **alvos**; a coluna "Medido" só traz valores que saíram de uma execução (o relatório de referência `results/example-report.*`, de 30/11/2026). Onde não há medição, a tabela diz "não medido".

Os comandos usam o `docker compose` da raiz do repositório (ADR 0010); quem tem `make` também dispõe de atalhos (`make ps`, `make logs`).

## 1. Objetivos de observabilidade

1. Mostrar **ao vivo** o efeito da troca de modo: queries/s, CPU, latência e conexões (RF-007, US-003).
2. Dar a quem opera o gateway sinais para diagnosticar capacidade, cliente lento, lacuna de assinatura e tempestade de `reset`.
3. Sustentar o relatório do benchmark com uma segunda fonte (a métrica da API) que valida a primeira (`pg_stat_statements`), conforme o ADR 0005.
4. Permitir julgar a saúde do sistema **sem** Prometheus nem Grafana, na própria tela `/telemetry` (ADR 0007).

## 2. SLIs e SLOs (alvos)

Contexto: laboratório local. Os SLOs não têm orçamento de erro contratual; servem para definir "saudável" nos painéis, nos alertas e no veredito do benchmark.

| ID | SLI (como se mede) | Alvo | Janela | Fonte | Medido |
| --- | --- | --- | --- | --- | --- |
| SLO-01 | Latência de entrega P95, da escrita ao cliente, modo eventos (RNF-002) | < 200 ms | Janela de medição do bench | Harness (`updatedAt` até o recebimento) | 45 ms (referência, 1.000 clientes, 20 escritas/s) |
| SLO-01b | Lag no servidor P95: da emissão até o `write` no socket | < 50 ms (alvo auxiliar) | 1 min | `sse_event_lag_seconds` | não medido na referência |
| SLO-02 | `/readyz` respondendo 200 | disponível enquanto a stack roda | Durante uma execução | Healthcheck do contêiner `api` e `GET /readyz` | não medido como série |
| SLO-03 | Latência de `POST /tickets` P95 | < 50 ms | 5 min | `http_request_duration_seconds{route="/tickets",method="POST"}` | 40,6 ms no k6 com 1.000 streams abertos (4,0 ms em polling) |
| SLO-04 | Taxa de resposta 5xx | < 0,1% | 1 min | `http_requests_total{status=~"5.."}` | não medido na referência |
| SLO-05 | Reconexões dentro da janela que terminam em replay (e não em `reset`) | ≥ 99% | 1 h, sem falha de Redis | `sse_replay_requests_total{result}` | não medido |
| SLO-06 | Redução de queries/s no banco, eventos contra polling (RNF-001) | ≥ 90% | Janela de medição do bench | Relatório do bench | 96,1% |

O SLO-01b é mais severo que o SLO-01 de propósito: o lag medido no servidor não inclui a escrita nos sockets dos clientes nem a leitura no cliente, e precisa deixar folga para eles.

## 3. Métricas

Todas expostas em `GET /metrics` da API (`prom-client`, `METRICS_ENABLED=true` por padrão). Rótulos de baixa cardinalidade e listas fechadas.

| Métrica | Tipo | Rótulos | Descrição |
| --- | --- | --- | --- |
| `http_requests_total` | counter | `method`, `route`, `status`, `kind` | Requisições HTTP. `route` é o padrão da rota, não o caminho real. `kind` (ADR 0012, lista fechada): `snapshot` (`GET /tickets` sem `since`), `poll` (com `since`), `resync` (com `since` e cabeçalho `x-pve-kind: resync`; outros valores do cabeçalho são ignorados), `write` (`POST` e `PATCH` em `/tickets` e `/tickets/:id`), `other` (o resto, inclusive `/stream`, `/metrics`, `/healthz`) |
| `http_request_duration_seconds` | histogram | `method`, `route`, `status`, `kind` | Duração; buckets de 5 ms a 5 s. `/stream` registra a duração da conexão inteira, por isso o Grafana a exclui do P95 |
| `db_queries_total` | counter | `op` (`read`, `write`), `kind` | Consultas enviadas ao Postgres pelo repositório. `kind` vem da consulta nomeada: `snapshot` (`tickets.snapshot`), `poll` (`tickets.list_since`), `write` (`tickets.insert`, `tickets.update`, `tickets.update_probe`), `other` (as demais). `resync` não aparece aqui (indistinguível no banco); só em `http_requests_total`. `sum by (op)` continua válido |
| `db_query_duration_seconds` | histogram | `op` | Duração da consulta vista pela API |
| `db_pool_connections` | gauge | `state` (`total`, `idle`, `waiting`) | Estado do pool do `pg` |
| `sse_clients_connected` | gauge | nenhum | Conexões SSE abertas |
| `sse_max_connections` | gauge | nenhum | Valor de `SSE_MAX_CONNECTIONS` |
| `sse_connections_rejected_total` | counter | nenhum | Conexões recusadas por capacidade (503 `sse_capacity_exceeded`, com `Retry-After`) |
| `sse_events_sent_total` | counter | nenhum | Frames `ticket` escritos (soma sobre conexões, inclusive replay) |
| `sse_clients_dropped_total` | counter | `reason` (`slow`, `error`, `shutdown`) | Conexões encerradas pelo servidor |
| `sse_replay_requests_total` | counter | `result` (`none`, `replayed`, `reset`) | Conexões por resultado do replay |
| `sse_replay_buffer_size` | gauge | nenhum | Eventos no buffer |
| `sse_replay_max_events` | gauge | nenhum | Valor de `SSE_REPLAY_MAX_EVENTS` |
| `sse_replay_coverage_floor_id` | gauge | nenhum | `coverageFloorId` atual |
| `sse_event_lag_seconds` | histogram | nenhum | De `emittedAt` até o `write` no socket; buckets de 1 ms a 1 s |
| `events_published_total` | counter | `result` (`ok`, `error`) | Resultado do `PUBLISH` |
| `events_received_total` | counter | `result` (`ok`, `invalid`) | Mensagens recebidas do canal |
| `redis_subscriber_connected` | gauge | nenhum | 1 se a assinatura está ativa |
| `process_*`, `nodejs_*` | vários | | Métricas padrão do `prom-client` (`process_cpu_seconds_total` sustenta o KPI "CPU da API") |

As séries do catálogo são pré-inicializadas em zero (por exemplo `db_queries_total{op="read",kind="poll"}`), então um gráfico nunca confunde "ainda não aconteceu" com "série inexistente".

Métricas de exporters usadas nos painéis do Grafana, confirmadas no Prometheus em execução: `pg_stat_database_xact_commit`, `pg_stat_database_numbackends` (postgres-exporter), `redis_connected_clients`, `redis_commands_processed_total` (redis-exporter) e `container_cpu_usage_seconds_total` (cAdvisor). **Limitação medida:** no Docker Desktop com WSL2 o cAdvisor expõe só os cgroups raiz (`id="/"`, `/docker`, ...) e **nenhuma série com o rótulo `name`**, então o painel "Container CPU (cores)" do Grafana fica vazio nessa plataforma. A CPU usada no relatório vem do `docker stats` (API do Docker Engine) e a CPU da API na tela vem de `process_cpu_seconds_total`; as duas independem do cAdvisor.

Diferença deliberada entre fontes: o painel "DB queries/s (API view)" usa `db_queries_total` (instrumentação da aplicação); o relatório do bench usa `pg_stat_statements` (lado do banco). Elas devem concordar em até 5% (LT-006); se não, há consulta fora do repositório ou instrumentação incompleta. Na referência, as duas mediram 520,5 queries/s em polling.

## 4. Logs

- JSON, uma linha por evento (`pino`). Sem `pid` nem `hostname`; cabeçalhos, `databaseUrl`, `redisUrl` e `migrateDatabaseUrl` são redigidos (`[redacted]`). Campos de requisição: `requestId`, `method`, `route`, `status`, `durationMs`.
- Sem IP, sem corpo de requisição, sem credenciais (`05`, seção 4.5).
- Mensagens nomeadas em `msg` (estáveis, usadas nos runbooks):

| `msg` | Nível | Quando |
| --- | --- | --- |
| `server_started` | info | Escuta iniciada, com a porta e a configuração não sensível |
| `migration_applied` | info | Migração aplicada na partida |
| `request_completed` | info | Uma linha por requisição, no `onResponse` |
| `publish_failed` | error | `PUBLISH` falhou ou excedeu `PUBLISH_TIMEOUT_MS` (o commit permanece) |
| `subscriber_ready` | info | Assinatura estabelecida, com o piso |
| `subscriber_gap` / `subscriber_gap_retry` | warn / error | Lacuna detectada com o novo piso; nova tentativa de assinar |
| `redis_publisher_error`, `redis_subscriber_error` | warn | Erro do cliente Redis (a conexão tenta de novo sozinha) |
| `pg_pool_error` | error | Erro em conexão ociosa do pool |
| `dependency_error` | error | Requisição falhou por dependência (Postgres ou Redis), respondida com 503 |
| `internal_error` | error | Erro inesperado, respondido com 500 |
| `sse_rejected` | warn | Conexão SSE recusada por capacidade |
| `sse_dropped` | warn | Cliente derrubado, com `reason` |
| `event_invalid` | warn | Mensagem do canal descartada |
| `sse_replay` | debug | Cada replay (cursor e tamanho); não usar em benchmark |
| `signal_received`, `shutdown_begin`, `shutdown_done` | info | Encerramento gracioso |

- Nível padrão `info` (`LOG_LEVEL`).

## 5. Traces

**Fora da v0.1, por decisão.** Há um único serviço de aplicação e a correlação necessária cabe no `x-request-id`, presente na resposta e nos logs (aceito do cliente se casar com `[A-Za-z0-9._-]{1,64}`, senão gerado). OpenTelemetry (spans de `POST /tickets`, `PUBLISH` e difusão) entra no roadmap junto com a multi-instância, quando o caminho passar a cruzar processos. Até lá, o lag da difusão é medido por histograma (`sse_event_lag_seconds`), que responde à pergunta que um trace responderia.

## 6. Dashboards

### 6.1 Grafana

Provisionado em `infra/grafana/provisioning/` (datasource `Prometheus`, `uid: prometheus`, e *provider* de arquivos) e `infra/grafana/dashboards/pve-overview.json`: dashboard `uid: pve-overview`, título **Polling vs Events**, atualização de 5 s, janela de 15 min. Acesso anônimo como `Viewer` (`GF_AUTH_ANONYMOUS_ENABLED`). O JSON versionado é a fonte; o *provider* tem `disableDeletion: true`.

| Painel | Consulta (PromQL) | Responde a |
| --- | --- | --- |
| DB queries/s (API view) | `sum by (op) (rate(db_queries_total[30s]))` | Quanto o banco é lido e escrito, por tipo |
| Postgres transactions/s (exporter) | `rate(pg_stat_database_xact_commit{datname="pve"}[30s])` | A visão do próprio banco, independente da API |
| API HTTP p95 (s) | `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{route!="/stream"}[1m])))` | Latência de polling e de escrita |
| SSE clients connected | `sse_clients_connected` e `sse_max_connections` | Capacidade |
| Postgres connections (pve_app) | `db_pool_connections` e `pg_stat_database_numbackends{datname="pve"}` | Pressão no pool |
| Container CPU (cores) | `sum by (name) (rate(container_cpu_usage_seconds_total{name=~"pve-(postgres\|api\|redis)"}[30s]))` | O custo que se desloca (vazio no Docker Desktop, ver seção 3) |
| SSE event lag p95 (s) | `histogram_quantile(0.95, sum by (le) (rate(sse_event_lag_seconds_bucket[1m])))` | SLO-01b |
| Events published / received per second | `sum by (result) (rate(events_published_total[30s]))` e `events_received_total` | Saúde do `PUBLISH` e perda entre publicar e receber |

Sem dados (Prometheus recém-iniciado), os painéis mostram "No data" sem erro (US-003-CA-03). O teste `OT-001` confere o datasource e o dashboard; o `OT-002` confere os alvos do Prometheus e que as consultas do dashboard retornam dados (`pnpm --filter @pve/e2e run test:ops`).

### 6.2 Painel web: `/telemetry` (ADR 0007)

Responde "o sistema está saudável e para onde vai o custo, banco ou API?", em ordem de leitura:

1. **Veredito:** pílula de saúde (Operacional, Atenção, Crítico, Sem dados) e faixa de atenção com espaço reservado (a página não pula).
2. **Sete KPIs:** leituras no banco, requisições na API, lag no servidor p95, erros 5xx, conexões SSE, fan-out (frames por evento) e CPU da API.
3. **Fluxo do evento:** POST até Postgres, Redis PUBLISH, Gateway e SSE enviados, com a taxa de cada etapa.
4. **Quatro gráficos:** carga no banco por `kind`, requisições por `kind`, latência p95 contra os SLOs (linhas de 50 ms e 200 ms) e custo na API.
5. **Detalhes em abas:** latência (distribuição por faixa), erros, saturação e eventos.
6. **Controles:** janela de 1, 5 ou 15 min, eixo relativo ou horário, pausar e retomar a coleta, e o controle "Gerar carga" (ADR 0011). A carga em andamento aparece em todas as rotas no indicador do cabeçalho, com o Parar.

Regras de leitura:

- **Coleta:** `GET /metrics` a cada `VITE_TELEMETRY_INTERVAL_MS` (2000 ms), **contínua em todas as rotas** (uma só, no `SessionProvider`; ADR 0013): trocar de rota não zera o histórico e a aba oculta não pausa a coleta (o navegador pode estrangular o temporizador; as taxas vêm de diferenças de contadores) e há coleta imediata ao voltar. O histórico é só memória: F5 o limpa. Falha: nova tentativa com espera de 2 vezes o intervalo por falha seguida, até 30 s.
- **Taxas e quantis:** taxas vêm da diferença entre duas coletas de contadores (reinício do contador não gera taxa negativa e aparece como "API reiniciada"); quantis usam a diferença de histogramas com interpolação linear em janela de 60 s, e abaixo de 20 amostras o painel mostra "amostra insuficiente".
- **Estados por janela (RN-012):** contador acumulado vira estado pelo **aumento nos últimos 60 s**, nunca pelo total desde o início da API, e gauge pelo valor instantâneo. Por isso uma conexão derrubada ou recusada (503) deixa o painel em "Atenção" por no máximo um minuto e **"Degradado" não gruda** (limiares `sseDroppedLastMinute` e `sseRejectedLastMinute`, escolha de apresentação, sem regra em `alerts.yml`); derrubadas lentas e por erro entram, `shutdown` não. Na aba "Erros", as linhas "desde o início da API" são só informativas. Reinício de contador vira "sem dado".
- **Estados:** normal não mostra chip; atenção e crítico mostram ícone e texto; "sem dados" não é zero. Acima de 3 intervalos sem coleta, os KPIs esmaecem como "desatualizado" e o último valor não aparece como atual.
- **Limiares:** ficam em `apps/web/src/domain/thresholds.ts`, cada um com a origem (`alerts.yml`, SLO ou escolha de apresentação), e um teste (`alerts.test.ts`) os confere contra `infra/prometheus/alerts.yml`. São escolha de apresentação, a calibrar com dados reais: 5xx acima de 0,1% (atenção) e 1% (crítico), lag acima de 50 ms e 200 ms, tolerância de 1 evento entre publicados e recebidos.
- **Nomes:** "entrega" é a medida no cliente (`Date.now()` no recebimento menos `updatedAt`, com relógio único, PRE-02); "lag no servidor" é o histograma `sse_event_lag_seconds`; "requisições" é HTTP; "queries" é o banco.
- **Fora do experimento:** as coletas de `/metrics` não entram no contador de requisições do painel, não consultam o banco e o tráfego mostrado exclui `/metrics`, `/healthz`, `/readyz` e `/stream`.
- **Acessibilidade e segurança:** axe sem violação séria ou crítica em todas as rotas e abas, nos dois temas; navegação por teclado; tabela alternativa por gráfico; `prefers-reduced-motion`; CSP sem `unsafe-inline`, fontes e scripts só da própria origem.

### 6.3 Painel web: `/comparacao`, `/polling` e `/events`

`/comparacao` responde "quanto o banco economiza com eventos e quanto isso custa?". Mostra os dois modos lado a lado, cada um com KPIs (requisições HTTP **deste painel** em req/min, entrega p50 e p95, recebidos por segundo) e uma tabela compacta, um gráfico de requisições acumuladas e o cartão "Referência do benchmark". Esse cartão lê `features/compare/benchmark-reference.json`, produzido pelo script `sync-benchmark-reference.mjs` a partir de `results/example-report.json` e conferido por teste; é rotulado como referência e nunca se mistura com os valores ao vivo. A página roda os dois feeds ao mesmo tempo, o que **dobra a carga**; a medição oficial é o `make bench`, com a aba fechada.

`/polling` e `/events` mostram um modo cada, com os mesmos KPIs, a tabela de tickets, "Requisições por tipo" (`snapshot`, `polling (since)`, `resync`, `stream (SSE)`, `escritas (POST)`) e um texto "Como funciona". O contador de requisições é do navegador (por painel); as escritas da carga de demonstração e as coletas de `/metrics` não entram nele.

## 7. Prometheus

`infra/prometheus/prometheus.yml` (resumido):

```yaml
global:
  scrape_interval: 5s
  evaluation_interval: 5s

rule_files:
  - /etc/prometheus/alerts.yml

scrape_configs:
  - job_name: api
    metrics_path: /metrics
    static_configs: [{ targets: ['api:3000'] }]
  - job_name: postgres
    static_configs: [{ targets: ['postgres-exporter:9187'] }]
  - job_name: redis
    static_configs: [{ targets: ['redis-exporter:9121'] }]
  - job_name: cadvisor
    static_configs: [{ targets: ['cadvisor:8080'] }]
```

O intervalo de 5 s é escolha de laboratório (resolução fina para benchmarks curtos) e custa mais armazenamento que o usual de 15 s; os dados vivem no volume `pve_promdata`, com retenção de 2 dias (`--storage.tsdb.retention.time=2d`).

## 8. Alertas

Regras em `infra/prometheus/alerts.yml`, validadas por `promtool check rules` no CI e visíveis na aba *Alerts* do Prometheus (todas `inactive` com a stack saudável). **Não há Alertmanager**: os alertas demonstram qual condição merece notificação em produção.

| Alerta | Expressão | `for` | Severidade | Runbook |
| --- | --- | --- | --- | --- |
| `ApiDown` | `up{job="api"} == 0` | 30 s | critical | RB-01, RB-10 |
| `PublishErrors` | `increase(events_published_total{result="error"}[1m]) > 0` | nenhum | warning | RB-02 |
| `SseCapacityNearLimit` | `sse_clients_connected / sse_max_connections > 0.9` | 1 min | warning | RB-04 |
| `ReplayBufferNearCapacity` | `sse_replay_buffer_size / sse_replay_max_events > 0.9` | 1 min | warning | RB-05 |
| `DbPoolWaiting` | `db_pool_connections{state="waiting"} > 0` | 30 s | warning | RB-03 |

Alertas **candidatos, ainda não implementados** (as métricas já existem): `redis_subscriber_connected == 0`, taxa de `sse_replay_requests_total{result="reset"}` alta, 5xx acima de 1%, lag de entrega P95 acima de 200 ms, `sse_clients_dropped_total{reason="slow"}` em alta. Enquanto não existem, o painel `/telemetry` já os avalia na tela (seção 6.2). Os limiares de qualquer alerta futuro são pontos de partida `[A DEFINIR: Leonardo Lima]`, a calibrar com medições.

## 9. Runbooks

Formato: sintoma, diagnóstico, ação, verificação.

### RB-01 API fora do ar

- **Sintoma:** alerta `ApiDown`; o indicador do topo do painel mostra a API indisponível; `curl http://localhost:3000/healthz` falha.
- **Diagnóstico:** `docker compose ps` e `docker compose logs api --tail 200`. Procure `server_started` ausente, erro de migração, `ECONNREFUSED` para Postgres ou Redis, ou `EMFILE`.
- **Ação:** corrija a causa (variável inválida falha na partida com mensagem objetiva e sem ecoar o valor; Postgres ou Redis ainda subindo se resolve esperando o healthcheck); `docker compose up -d api`.
- **Verificação:** `/readyz` responde 200; os clientes SSE reconectam e recebem `ready`.

### RB-02 Redis fora ou assinatura perdida

- **Sintoma:** `PublishErrors` e, no modo eventos, tickets novos que não aparecem; `POST /tickets` continua 201; `/readyz` 503 com `redisSubscriber: down`.
- **Diagnóstico:** `redis_subscriber_connected` em `/metrics`; `docker compose logs redis api`; `docker compose exec redis redis-cli ping`. Na tela `/telemetry`, o KPI de fan-out e o fluxo do evento mostram a quebra entre "Redis PUBLISH" e "Gateway".
- **Ação:** restaure o Redis (`docker compose up -d redis`). Ao voltar, o subscriber refaz a assinatura, sobe o piso e envia `reset` (log `subscriber_gap`); os clientes recarregam o snapshot com jitter.
- **Verificação:** `redis_subscriber_connected = 1`; `rate(sse_replay_requests_total{result="reset"}[1m])` sobe e volta a zero; o estado dos clientes converge com `GET /tickets` (invariante do CH-001).
- **Nota:** eventos publicados durante a queda não são recuperáveis por replay; o `reset` cobre. Perda só do `PUBLISH` com o Redis saudável só é coberta por `VITE_EVENTS_RESYNC_SECONDS` maior que 0.

### RB-03 Postgres fora ou pool saturado

- **Sintoma:** `DbPoolWaiting`; `/readyz` 503 com `postgres: down`; respostas 503 `dependency_unavailable`.
- **Diagnóstico:** `db_pool_connections{state="waiting"}`; `docker compose logs postgres`; em polling com muitos clientes, calcule a pressão esperada `CLIENTES / INTERVALO` e compare com `db_queries_total`.
- **Ação:** Postgres caído: restaure o contêiner (o volume preserva os dados). Pool saturado em polling **é o fenômeno que o projeto demonstra**: reduza `CLIENTS`, aumente `POLL_INTERVAL_MS` ou, só para investigar, `DB_POOL_MAX`.
- **Verificação:** `waiting` volta a 0; 5xx zerado; os streams seguiram abertos durante a queda (CH-003).

### RB-04 Gateway saturado ou cliente lento

- **Sintoma:** `SseCapacityNearLimit`; `sse_connections_rejected_total` subindo; lag do servidor alto; CPU da API alta.
- **Diagnóstico:** `sse_clients_connected` contra `sse_max_connections`; `rate(sse_events_sent_total)` próximo de `escritas/s x clientes`; `nodejs_eventloop_lag_seconds`; descritores (`process_open_fds` contra o `ulimit`).
- **Ação:** reduza clientes ou escritas; aumente `SSE_MAX_CONNECTIONS` só se `process_open_fds` tiver folga e o `ulimits.nofile` do compose permitir. Para cliente lento, a desconexão é o comportamento projetado.
- **Verificação:** lag P95 abaixo de 200 ms; `sse_clients_dropped_total{reason="slow"}` estabilizado.

### RB-05 Tempestade de `reset`

- **Sintoma:** `ReplayBufferNearCapacity` ou pico de `GET /tickets` sem `since` logo após uma falha.
- **Diagnóstico:** causa provável é lacuna de assinatura (RB-02), reinício da API ou janela curta demais para a taxa de escrita (`sse_replay_buffer_size` perto de `sse_replay_max_events` com o piso subindo por tamanho).
- **Ação:** confirme o jitter (`VITE_RESET_JITTER_MS`) nos clientes; aumente `SSE_REPLAY_MAX_EVENTS` se a causa for tamanho (memória ≈ eventos x tamanho do frame, a medir); evite reiniciar API e Redis ao mesmo tempo.
- **Verificação:** a taxa de `reset` volta a zero em poucos segundos; sem pico sustentado de leituras no banco.

### RB-06 Benchmark inconsistente ou inválido

- **Sintoma:** relatório com execução INVÁLIDA, variação grande entre repetições ou discrepância entre as contagens de queries (LT-006).
- **Diagnóstico:** leia "Execuções inválidas" no `results/report.md`; confira a CPU do contêiner `bench` (RISK-03), clientes conectados, `dropped_iterations` do k6, outros processos pesados e o modo de energia do notebook.
- **Ação:** feche aplicações (e as abas do painel); reduza `CLIENTS` até a execução ficar válida; aumente `BENCH_REPEATS`; no Docker Desktop, confira CPU e memória da VM; repita. Nunca edite o relatório à mão.
- **Verificação:** execuções válidas e intervalo mínimo a máximo estreito.

### RB-07 Portas ou descritores esgotados

- **Sintoma:** `EADDRNOTAVAIL`, `EMFILE`, `ECONNRESET` em massa no harness com `CLIENTS` alto (RISK-04); ou o `up` falha com "port is already allocated".
- **Ação:** para porta ocupada, veja o guia de desenvolvimento (seção 12). Para descritores, confira `ulimits.nofile` no compose e, em Linux, `net.ipv4.ip_local_port_range` e `somaxconn`; reduza `CLIENTS`.

### RB-08 Grafana sem dados

- **Sintoma:** painéis em "No data".
- **Diagnóstico:** em `http://localhost:9090/targets` veja se algum alvo está `down`; o painel "Container CPU (cores)" vazio no Docker Desktop é esperado (cAdvisor sem rótulo `name`, seção 3); o datasource deve apontar para `http://prometheus:9090`.
- **Ação:** corrija o alvo ou a consulta no JSON do dashboard (e versione); `docker compose restart grafana`.

### RB-09 Falha do `k6-compare`

- **Sintoma:** o comando termina com `a rodada polling falhou (código N); nenhuma comparação foi gerada`, com `a rodada events não gravou ...`, com `esperado ...` (parâmetro fora da faixa), ou a tabela traz `Rodada válida: não` com o motivo.
- **Diagnóstico:**
  - Parâmetro fora da faixa: o k6 aborta antes de qualquer requisição (`CLIENTS` 1 a 2000, `WRITES_PER_SECOND` 1 a 2500, `DURATION_SECONDS` 10 a 300, `POLL_INTERVAL_MS` 500 a 10000); também aborta, informando quantos clientes cabem, quando a estimativa de memória passa de `K6_MEM_BUDGET_MB`. Código de saída 137 é falta de memória do contêiner (`mem_limit` 1536m).
  - O código 99 não é falha: indica limiar do k6 ultrapassado, e o registro da rodada existe e declara a própria validade.
  - Rodada inválida: menos de 99% dos clientes conectados, menos de 99% das escritas emitidas, mais de 0,5% de 5xx ou falhas, ou contador da API reiniciado na janela. Costuma ser a máquina saturada (muitos `CLIENTS` ou abas do painel abertas).
  - Sem permissão para gravar em `results/k6` (Linux): o contêiner roda como `K6_UID:K6_GID` (padrão 1000:1000); passe o dono de `./results` pelo ambiente do shell, por exemplo `K6_UID=$(id -u) K6_GID=$(id -g) docker compose run --rm k6-compare`.
  - API fora: o `k6-compare` espera o `api` ficar saudável (`depends_on`); confirme com `docker compose ps`.
  - No Git Bash do Windows, ao chamar o `k6` direto com caminho (`/scripts/...`), prefixe `MSYS_NO_PATHCONV=1`; o `k6-compare` não precisa.
- **Ação:** reduza `CLIENTS`, feche as abas do painel e repita; `docker compose logs api --tail 100` se houver 5xx.
- **Verificação:** `Rodada válida: sim` nos dois modos e `results/k6/compare-<carimbo>.json` gravado.
- **Nota:** o resultado é de uma repetição e indicativo; o veredito de referência é do `make bench`. A entrega no modo eventos é `n/d` no k6 por desenho.

### RB-10 API sem coleta na telemetria

- **Sintoma:** em `/telemetry`, a pílula de saúde mostra "Sem dados" ou os KPIs esmaecem como "desatualizado"; "Última coleta há N s" cresce; ou o indicador do topo mostra a API indisponível.
- **Diagnóstico:**
  - `curl -i http://localhost:3000/metrics`: 404 indica `METRICS_ENABLED=false`; sem resposta indica API fora (RB-01).
  - Aba oculta: a coleta e a carga de demonstração continuam (ADR 0013); o navegador pode estrangular o temporizador, e ao voltar há coleta imediata. Se o histórico zerou, a página foi recarregada (F5): o histórico existe só em memória.
  - Painel "Degradado" sem causa aparente: confira as linhas "Conexões derrubadas · 1 min" e "Conexões recusadas (503) · 1 min" da aba Erros; o estado volta a "Operacional" um minuto depois do último aumento.
  - Botão "Pausar" ativo: a coleta fica parada até "Retomar".
  - CORS ou CSP: o navegador só lê `/metrics` se a origem do painel estiver em `CORS_ORIGINS` e se o `connect-src` do `apps/web/nginx.conf` incluir a URL da API. Se mudou a porta da API, mude `VITE_API_BASE_URL` (arg de build do `web`), o `connect-src` e `CORS_ORIGINS`.
  - Console do navegador: violação de CSP aparece como erro.
- **Ação:** corrija a causa e recarregue; as taxas reaparecem a partir da segunda coleta boa.
- **Verificação:** "Última coleta há" volta a 0 a 2 s e a pílula mostra Operacional.

## 10. Capacidade

Nenhum número abaixo é medição; são fórmulas para dimensionar e conferir.

| Recurso | Fórmula | Exemplo (parâmetros padrão, aritmética) |
| --- | --- | --- |
| Leituras/s no polling | `CLIENTS / (POLL_INTERVAL_MS / 1000)` | 1000 / 2 = 500 |
| Escritas/s no banco (eventos) | `WRITES_PER_SECOND` | 20 |
| Redução esperada | `L / (L + W)`, com `L` do polling | 500 / 520 = 96,2% |
| Escritas em socket por segundo (fan-out) | `WRITES_PER_SECOND x clientes SSE` | 20 x 1000 = 20.000 |
| Concorrência média no pool (Lei de Little) | `taxa de queries x latência média da query` | `500 x latência`; a latência é a medir |
| Descritores necessários na API | `SSE_MAX_CONNECTIONS + DB_POOL_MAX + margem (~50)` | 10.000 + 20 + 50 menor que `nofile` 65.536 |
| Eventos no buffer | `WRITES_PER_SECOND x SSE_REPLAY_WINDOW_SECONDS`, limitado por `SSE_REPLAY_MAX_EVENTS` | 20 x 120 = 2.400 (teto 10.000) |
| Escrita máxima sem encurtar a janela | `SSE_REPLAY_MAX_EVENTS / SSE_REPLAY_WINDOW_SECONDS` | 10.000 / 120, cerca de 83 escritas/s |

O gargalo do modo eventos não é o banco, é o **laço de eventos do Node** fazendo `escritas/s x clientes` escritas em socket: na referência a API usou 90,5% de um núcleo para 1.000 streams, contra 42,4% em polling. Por isso o relatório e a tela publicam a CPU da API ao lado da do banco. Se `nodejs_eventloop_lag_seconds` subir antes de o P95 de entrega chegar a 200 ms, o passo seguinte é dividir o fan-out (segundo processo ou gateway separado, `02`, seção 13).

## 11. Backup e restauração

O único estado é o volume `pve_pgdata` (Postgres). Ele é **descartável por design**: `make seed` o repovoa e `docker compose down -v` o remove. Não há backup agendado. Para guardar um estado de demonstração:

```bash
docker compose exec -T postgres pg_dump -U pve_admin -d pve --format=custom > results/pve-demo.dump
docker compose exec -T postgres pg_restore -U pve_admin -d pve --clean --if-exists < results/pve-demo.dump
```

Após restaurar, os clientes abertos devem ser recarregados: o cursor (`change_seq`) pode estar à frente ou atrás do banco restaurado, e o replay em memória não conhece o novo estado. Prometheus e Grafana são reconstruíveis por configuração; seus volumes não entram em backup. O Redis não guarda nada que precise ser restaurado.
