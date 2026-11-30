# polling-vs-events

[![CI](https://github.com/leonardomalves/polling-vs-events/actions/workflows/ci.yml/badge.svg)](https://github.com/leonardomalves/polling-vs-events/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/leonardomalves/polling-vs-events?include_prereleases)](https://github.com/leonardomalves/polling-vs-events/releases)

> [English](README.md) | Português (Brasil)

> Estado: **documentação primeiro (pré-código)**. O desenho está completo; a implementação segue o plano de entrega de
> [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md). Todo número marcado como **a medir** será gerado pelo
> próprio repositório (`make bench`), nunca digitado à mão.

## O problema

Dashboards que fazem polling no banco a cada N segundos multiplicam a carga pelo número de clientes abertos e derrubam o
sistema em pico. Este repositório implementa o **mesmo painel de tickets em tempo real duas vezes** e entrega um
benchmark reproduzível que mostra quanto o banco deixa de sofrer ao trocar polling por Redis Pub/Sub + Server-Sent Events.

É um laboratório público destilado de um caso real de produção (anonimizado; o sistema de origem não é citado).

## Arquitetura

```mermaid
flowchart LR
  subgraph Clientes["Clientes abertos"]
    A["Navegador /polling"]
    B["Navegador /events"]
  end
  subgraph API["apps/api - Fastify"]
    R["REST: POST/PATCH/GET /tickets"]
    G["Gateway SSE: GET /stream"]
  end
  DB[("PostgreSQL 16")]
  RD[("Redis 7 - canal tickets.changed")]
  W["Escritores (k6)"]

  A -- "GET /tickets?since= a cada 2 s" --> R
  R -- "SELECT a cada poll" --> DB
  W -- "POST / PATCH" --> R
  R -- "INSERT / UPDATE" --> DB
  R -- "PUBLISH após o commit" --> RD
  RD -- "SUBSCRIBE" --> G
  G -- "push SSE, replay por Last-Event-ID" --> B
  B -. "só no carregamento inicial: GET /tickets" .-> R
```

- **Modo A (`/polling`)**: o front chama `GET /tickets?since=<cursor>` a cada 2 s (configurável); a API consulta o Postgres a cada chamada.
- **Modo B (`/events`)**: a escrita grava no Postgres e publica em `tickets.changed`; o gateway SSE assina o canal e empurra o
  evento para os clientes conectados. O banco só é lido no carregamento inicial.
- Um gerador de carga simula N clientes abertos e M escritas por segundo; o Grafana mostra queries/s no banco, CPU, P95 e
  conexões abertas; `make bench` grava `results/report.md` com a tabela comparativa.

## Como rodar

Pré-requisitos: Docker com Compose v2 e `make`. Nada além disso é necessário para subir a stack ou rodar o benchmark.

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git
cd polling-vs-events
make up                   # cria o .env a partir de .env.example (valores só de desenvolvimento, sem segredos) e sobe a stack
# sem make: cp .env.example .env && docker compose --env-file .env -f infra/docker-compose.yml up -d --build --wait
```

| Serviço | URL |
| --- | --- |
| Comparação: polling e eventos lado a lado, com a referência do benchmark (página inicial) | http://localhost:8090/ |
| Dashboard de telemetria (KPIs, fluxo do evento e gráficos dos quatro sinais de ouro, lidos de `/metrics`) | http://localhost:8090/telemetry |
| Painel, modo polling | http://localhost:8090/polling |
| Painel, modo eventos | http://localhost:8090/events |
| API | http://localhost:3000 (`/healthz`, `/readyz`, `/metrics`) |
| Grafana (dashboard provisionado, visualizador anônimo) | http://localhost:3001 |
| Prometheus | http://localhost:9090 |

Rodar o benchmark (execução completa estimada em cerca de 10 minutos; perfil reduzido do CI em cerca de 2 minutos; ambos a confirmar):

```bash
make bench                          # padrões: CLIENTS=1000 WRITES_PER_SECOND=20 POLL_INTERVAL_MS=2000
CLIENTS=5000 make bench             # execução maior; o relatório registra o parâmetro usado
make bench-ci                       # perfil reduzido, o mesmo do CI
```

Se o Docker estiver parado, `make bench` informa o pré-requisito que falta e termina com código de saída diferente de zero.

## Resultados

Medido com `make bench` (perfil completo, 3 repetições alternadas por modo, todas válidas) em um Intel i7-10700F de 16 núcleos com Docker Desktop (WSL2, 3,8 GiB de RAM). Valores são medianas; relatório completo em [`results/example-report.md`](results/example-report.md). Valem só para este hardware: compare as razões, não os valores absolutos.

| Métrica (regime estável, 1.000 clientes, 20 escritas/s) | Polling 2 s | Eventos (SSE) | Fonte |
| --- | --- | --- | --- |
| Queries/s no banco | 520,6 | 20,5 | `pg_stat_statements` |
| CPU do banco (% de um núcleo) | 17,6 | 2,4 | estatísticas do Docker Engine |
| Conexões abertas no banco (média) | 7,7 | 3,5 | `pg_stat_activity` |
| Latência de entrega P95, escrita até o cliente | 1.902 ms | 45 ms | harness, timestamp `updatedAt` |
| CPU da API (o custo se desloca para cá) | 42,4 | 90,5 | estatísticas do Docker Engine |

**Vereditos:** queries/s no banco reduzidas em **96,1%** (alvo ≥ 90%, RNF-001: PASS) e P95 de entrega no modo eventos de 45 ms (alvo < 200 ms, RNF-002: PASS). A redução medida bate com a fórmula abaixo (96,2%).

**O que os números escondem:** a API paga o custo do fan-out. No modo eventos ela usou 90% de um núcleo para manter 1.000 streams abertos, contra 42% no polling. Um único processo Node está perto do limite nesse tamanho, e por isso multi-instância e escala horizontal estão no roadmap.

**Expectativa de ordem de grandeza (fórmula, não medição):** o polling emite cerca de `CLIENTS / POLL_INTERVAL` leituras por
segundo independentemente da atividade; com 1.000 clientes a 2 s são cerca de 500 leituras/s mais as escritas. No modo eventos
as leituras em regime estável são praticamente zero e o banco só vê as escritas, então a redução esperada fica perto de
`500 / (500 + 20)`, cerca de 96%. O benchmark existe para verificar isso, inclusive o que ele esconde: a API paga o custo do fan-out.

**Contexto de produção (anonimizado):** em um caso real de produção, a troca de polling no banco por Redis Pub/Sub + SSE foi
relatada em 99,9%. `[A DEFINIR: Léo]` a qual métrica esse número se refere e o período de medição, antes de publicar esta frase.
O laboratório não promete o mesmo número.

O relatório sempre registra o hardware e os parâmetros usados e compara razões entre os modos, não valores absolutos (RISK-01).

## Decisões

| ADR | Decisão |
| --- | --- |
| [0001](docs/adr/0001-sse-vs-websocket.md) | SSE em vez de WebSocket: fluxo unidirecional, HTTP puro, reconexão nativa |
| [0002](docs/adr/0002-pubsub-vs-streams.md) | Redis Pub/Sub em vez de Streams: simplicidade; Streams é o caminho para replay durável |
| [0003](docs/adr/0003-cursor-por-change-seq.md) | Cursor monotônico `change_seq` em vez de timestamps |
| [0004](docs/adr/0004-buffer-de-replay-no-gateway.md) | Buffer de replay em memória no gateway com piso de cobertura |
| [0005](docs/adr/0005-metodologia-do-benchmark.md) | Metodologia do benchmark: contagem no lado do banco, mesmo harness de clientes nos dois modos |
| [0006](docs/adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | `pg` direto sem ORM; monorepo pnpm |

Documentação completa: [requisitos](docs/01-visao-e-requisitos.md), [arquitetura](docs/02-arquitetura.md),
[design detalhado](docs/03-design-detalhado.md), [estratégia de testes](docs/04-estrategia-de-testes.md),
[segurança](docs/05-seguranca-e-ameacas.md), [observabilidade](docs/06-observabilidade-e-operacao.md),
[guia de desenvolvimento](docs/07-guia-de-desenvolvimento.md), [roadmap e riscos](docs/08-roadmap-e-riscos.md),
[histórico de decisões](docs/governance/HISTORICO-E-DECISOES.md).

## Limitações conhecidas

- **Sem autenticação e com uma única instância da API.** Multi-instância atrás de balanceador está no roadmap; o desenho
  já usa IDs de evento globalmente consistentes para que um segundo gateway não quebre o replay.
- **O Redis Pub/Sub entrega no máximo uma vez.** Um evento publicado enquanto um gateway está desconectado do Redis se perde.
  O gateway detecta a lacuna e manda os clientes fazerem `reset` (recarregar o snapshot) em vez de fingir que nada aconteceu (RISK-02, ADR-0004).
- **A janela de replay é curta e fica em memória** (`SSE_REPLAY_WINDOW_SECONDS`, padrão 120). Fora dela, o cliente recarrega o snapshot.
- **Escrita dupla.** Commit no Postgres e publicação no Redis não são atômicos; uma queda entre os dois perde um evento até a
  próxima ressincronização. O outbox transacional que fecha essa lacuna está fora do escopo da v0.1.
- **Benchmarks locais variam entre máquinas** (RISK-01). Compare razões e leia a seção de hardware do relatório.
- **O harness de carga divide o host com o sistema medido**, o que adiciona contenção (RISK-03); o relatório sinaliza execuções em que o harness satura.
- WebSocket é discutido só no ADR-0001; não há implementação com WebSocket.

## Roadmap

- **v0.1.0**: os dois modos, gerador de carga, Grafana provisionado, `make bench` com `results/report.md`, reconexão SSE com `Last-Event-ID`, CI com bench reduzido, ADRs 0001 a 0006.
- **v0.2**: duas instâncias da API atrás de um proxy, outbox transacional para a publicação, bench grande noturno no CI.
- **v1.0**: backend de replay opcional com Redis Streams, contrato de API congelado, histórico e tendência dos relatórios.

Detalhes e critérios de saída: [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md).

## Licença

MIT. Copyright (c) 2026 Leonardo Lima. Veja [LICENSE](LICENSE). Contribuições: [CONTRIBUTING.md](CONTRIBUTING.md).
