# polling-vs-events

**O mesmo painel de tickets em tempo real construído duas vezes, uma consultando o banco (polling) e outra empurrando eventos (Redis Pub/Sub + Server-Sent Events), com um benchmark reproduzível que mostra o que o banco deixa de pagar e para onde o custo vai.**

[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/node-22-339933.svg)
![TypeScript](https://img.shields.io/badge/typescript-strict-3178c6.svg)
![Docker Compose](https://img.shields.io/badge/docker-compose%20v2-2496ed.svg)

> [English](README.md) | Português (Brasil)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/comparacao-dark.png">
    <img src="docs/img/comparacao-light.png" alt="A tela /comparacao: polling e eventos lado a lado, alimentados pelas mesmas escritas, com o cartão de referência do benchmark" width="920">
  </picture>
  <br>
  <sub><code>/comparacao</code> com a carga embutida rodando (5 escritas/s). À esquerda, polling a cada 2 s. À direita, eventos por SSE.</sub>
</p>

É um laboratório público destilado de um caso real de produção (anonimizado; o sistema de origem não é citado). Tudo sobe com um comando `docker compose`, e cada número desta página vem de uma execução que você pode repetir.

## O que isto prova

Execução de referência do `make bench` em 30/11/2026: **1.000 clientes abertos, 20 escritas/s, janela de medição de 60 s depois de 15 s de aquecimento, 3 repetições alternadas por modo, 6 de 6 execuções válidas.** Máquina: Intel Core i7-10700F (16 núcleos lógicos), Docker Desktop com WSL2 (Docker 29.9.2). Valores são medianas; relatório completo em [`results/example-report.md`](results/example-report.md), dados brutos em [`results/example-report.json`](results/example-report.json).

| Métrica (regime estável) | Polling, 2 s | Eventos (SSE) | Fonte do número |
| --- | --- | --- | --- |
| Queries/s no banco | 520,6 | 20,5 | `pg_stat_statements`, contado dentro do Postgres |
| CPU do banco (% de um núcleo) | 17,6 | 2,4 | Estatísticas do Docker Engine |
| Conexões abertas no banco (média) | 7,7 | 3,5 | `pg_stat_activity` |
| Latência de entrega P95, da escrita ao cliente | 1.902 ms | 45 ms | harness, de `updatedAt` ao recebimento |
| **CPU da API (% de um núcleo): para onde o custo vai** | 42,4 | **90,5** | Estatísticas do Docker Engine |
| Latência de escrita P95 vista por quem escreve | 4,0 ms | 40,6 ms | k6 |

- **As queries/s no banco caíram 96,1%** (meta de pelo menos 90%: PASS) e o P95 de entrega no modo eventos foi de 45 ms (meta abaixo de 200 ms: PASS). A redução medida bate com a fórmula fechada `L / (L + W)` = 500 / 520 = 96,2%.
- **A API paga a conta.** Para manter 1.000 streams abertos ela usou cerca de 90% de um núcleo, contra 42% em polling, e a escrita ficou mais lenta para quem escreve. Um processo Node está perto do limite nesse tamanho, e é por isso que a multi-instância está no roadmap e não escondida.
- Os valores valem para essa máquina e esses parâmetros. Compare as razões, não os absolutos; o relatório sempre imprime o hardware e os parâmetros (ADR 0005).

A tela `/comparacao` mostra os mesmos números em um cartão fixo de "referência", separado dos valores ao vivo.

## Início rápido (3 passos)

Requisito: **Docker com Docker Compose v2** (2.20 ou mais novo, porque o `compose.yaml` da raiz usa `include`). Não precisa de `make`, Node, pnpm nem arquivo `.env`. Funciona igual em Linux, macOS e Windows (PowerShell, CMD ou Git Bash).

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git   # 1. baixe o código
cd polling-vs-events
docker compose up -d --build --wait                                  # 2. compile e suba a stack, espere ficar saudável
# 3. abra http://localhost:8090
```

A primeira execução compila as imagens da API e do web localmente e baixa as imagens-base, então é mais lenta que as próximas, que reaproveitam o cache do Docker. O tempo depende da sua máquina e da conexão; ele não foi medido para esta página.

| O quê | URL (publicadas só em `127.0.0.1`) |
| --- | --- |
| Painel; a página inicial redireciona para `/comparacao` | http://localhost:8090 |
| API (`/healthz`, `/readyz`, `/metrics`, `/tickets`, `/stream`) | http://localhost:3000 |
| Grafana, dashboard provisionado "Polling vs Events", leitor anônimo | http://localhost:3001 |
| Prometheus | http://localhost:9090 |
| PostgreSQL / Redis (para depuração) | `localhost:5432` / `localhost:6379` |

Parar e limpar:

```bash
docker compose down                                                # para, mantém o volume do banco
docker compose --profile bench --profile tools down -v --remove-orphans   # para e remove os volumes
```

Se a porta 8090, 3000, 3001 ou 9090 estiver ocupada, mude o lado esquerdo do mapeamento em [`infra/docker-compose.yml`](infra/docker-compose.yml). Outros casos: [solução de problemas](docs/07-guia-de-desenvolvimento.md#12-solução-de-problemas).

## Tour do painel

| Rota | Pergunta que responde | Captura |
| --- | --- | --- |
| `/comparacao` (página inicial) | Quanto o banco economiza com eventos e quanto isso custa? Os dois transportes lado a lado, com o cartão de referência do benchmark. | [escuro](docs/img/comparacao-dark.png), [claro](docs/img/comparacao-light.png) |
| `/polling` | O que o modo polling faz? Uma requisição por intervalo, mesmo sem novidade. | [escuro](docs/img/polling-dark.png) |
| `/events` | O que o modo eventos faz? Um stream, o servidor empurra cada mudança. | [escuro](docs/img/eventos-dark.png) |
| `/telemetry` | O sistema está saudável e para onde vai o custo, banco ou API? KPIs, fluxo do evento e gráficos dos sinais de ouro, lidos de `GET /metrics` no navegador. | [escuro](docs/img/telemetria-dark.png), [claro](docs/img/telemetria-light.png) |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/telemetria-dark.png">
    <img src="docs/img/telemetria-light.png" alt="A tela /telemetry: sete KPIs, o fluxo do evento, quatro gráficos e as abas de detalhes, com a carga rodando" width="920">
  </picture>
  <br>
  <sub><code>/telemetry</code> com a carga rodando: a tela que quem avalia usa para ver para onde o custo vai.</sub>
</p>

Toda tela cabe em 1440x900 e em 1920x1080 sem rolagem (verificado por teste automático), tem tema claro e escuro e funciona por teclado. As capturas de `docs/img/` são geradas a partir da stack em execução por [`e2e/tests/screenshots.spec.ts`](e2e/tests/screenshots.spec.ts).

## Teste de carga: três caminhos

Os três caminhos diferem no rigor. Escolha pelo que você quer saber.

| Caminho | Comando | Rigor | Para quê |
| --- | --- | --- | --- |
| 1. **Botão** | "Gerar carga" em `/comparacao` ou `/telemetry` | Demonstração | Ver o efeito ao vivo. Taxa de 2/s, 5/s, 15/s ou um pedido personalizado de 1 a 2.500 escritas/s (teto de pedido, não promessa: o navegador mediu cerca de 1.050 a 1.100/s), por até 60 s e 100.000 escritas, só começa quando você pede. A tela mostra "pedido X/s · efetivo Y/s". O histórico da telemetria e a carga sobrevivem à troca de tela e à aba oculta (um indicador no cabeçalho, com o Parar, mostra a carga em todas as rotas); recarregar a página (F5) limpa o histórico. |
| 2. **k6 por linha de comando** | `docker compose run --rm k6-compare` | Indicativo, 1 repetição | O mesmo teste nos dois modos e uma tabela lado a lado em cerca de 1,5 minuto. |
| 3. **`make bench`** | `make bench` | Referência | Repetições alternadas, regras de validade, veredito, hardware no relatório. |

<p align="center">
  <img src="docs/img/carga-personalizada.png" alt="O controle de carga com o campo Personalizado aberto em 20 escritas por segundo e o texto de ajuda" width="920">
  <br>
  <sub>Caminho 1: o controle de carga com o campo personalizado aberto. O teto fica no cliente, porque a API não tem limite de taxa; a tela mostra a taxa pedida e a efetiva.</sub>
</p>

O **caminho 2** só precisa de Docker. Os parâmetros são variáveis de ambiente com faixas seguras (clientes de 1 a 2.000, escritas de 1 a 2.500/s, janela de 10 a 300 s); valores fora da faixa, ou um teste cuja memória estimada passa do orçamento, abortam antes de qualquer requisição. Medido na máquina do autor, 2.500/s não é atingido de forma válida: o teto prático foi de cerca de 2.450 escritas/s, saturado pela CPU da API (veja as Limitações conhecidas).

```bash
docker compose run --rm -e CLIENTS=100 -e WRITES_PER_SECOND=10 -e DURATION_SECONDS=30 k6-compare
```

Saída real desse comando (30/11/2026, na mesma máquina; levou 1 min 37 s de ponta a ponta):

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

(A tabela foi encurtada aqui; o comando também imprime as linhas por `kind`.) Com 100 clientes a redução é menor que com 1.000 porque a fórmula depende do número de clientes: menos leitores, menos a economizar.

**A entrega no modo eventos é `n/d` no k6 de propósito.** O k6 puro não lê um stream SSE evento a evento, e uma extensão de terceiros (xk6) não é usada de propósito. A entrega por evento vem da tela `/events` e do `make bench`, cujo harness em Node interpreta cada frame. Detalhes em [`k6/README.md`](k6/README.md).

O **caminho 3** é a medição de referência. Com `make`:

```bash
make bench                      # padrão: CLIENTS=1000 WRITES_PER_SECOND=20 POLL_INTERVAL_MS=2000, alguns minutos
CLIENTS=5000 make bench         # execução maior; o relatório registra os parâmetros
make bench-ci                   # perfil reduzido
```

Sem `make` (por exemplo no Windows): `docker compose up -d --build --wait` e depois `docker compose --profile bench run --rm --build bench`. Feche antes as abas do navegador, porque `/comparacao` roda os dois transportes ao mesmo tempo e dobra a carga. A execução leva alguns minutos: 3 repetições de cada modo, cada uma com rampa, 15 s de aquecimento e 60 s de janela.

## Arquitetura

**Figura 1. Visão geral.** O navegador fala direto com a API (REST e um stream SSE); o contêiner web só serve arquivos estáticos. O polling consulta o Postgres a cada requisição; o modo eventos consulta o Postgres só no primeiro snapshot e nas escritas.

```mermaid
flowchart LR
  classDef app fill:#eef2f7,stroke:#51606f,color:#15171a
  classDef store fill:#e8f0fe,stroke:#3b6fd4,color:#15171a
  classDef obs fill:#f4f4f5,stroke:#8a8f98,color:#15171a

  browser["Navegador<br/>SPA React"]:::app
  web["web<br/>nginx, arquivos estáticos, CSP"]:::app
  api["api<br/>Fastify: REST, gateway SSE, /metrics"]:::app
  postgres[("postgres 16<br/>tickets, change_seq")]:::store
  redis[("redis 7<br/>canal tickets.changed")]:::store
  prom["prometheus + exporters + cadvisor"]:::obs
  graf["grafana"]:::obs

  web -- "serve o bundle" --> browser
  browser -- "modo polling: GET /tickets?since= a cada 2 s" --> api
  browser -- "modo eventos: GET /stream (SSE), uma conexão" --> api
  api -- "SELECT a cada poll; INSERT e UPDATE nas escritas" --> postgres
  api -- "PUBLISH após o commit" --> redis
  redis -- "SUBSCRIBE" --> api
  prom -- "scrape /metrics" --> api
  graf -- "PromQL" --> prom
```

**Figura 2. A vida de uma escrita no modo eventos.** A resposta a quem escreve não espera a publicação; uma publicação que falha vira métrica, nunca um commit perdido.

```mermaid
sequenceDiagram
  autonumber
  participant W as Escritor (UI ou k6)
  participant A as api (REST)
  participant P as postgres
  participant R as redis
  participant S as api (subscriber, buffer de replay)
  participant G as api (gateway SSE)
  participant C as Navegador /events

  W->>A: POST /tickets
  A->>P: INSERT ... RETURNING * (uma instrução)
  P-->>A: ticket com change_seq = 901, version = 1
  A-->>W: 201 Created
  A->>R: PUBLISH tickets.changed (id do evento = 901)
  R-->>S: mensagem
  S->>S: buffer.push(evento)
  S->>G: broadcast(evento)
  G-->>C: id: 901, event: ticket
  Note over C: aplica o ticket só se a version for mais nova
```

Conjunto completo de diagramas (contexto C4, contêineres, componentes, implantação, reconexão, telemetria, k6): [`docs/02-arquitetura.md`](docs/02-arquitetura.md).

## Destaques de engenharia

| Decisão | Por que um revisor deve se importar | Onde olhar |
| --- | --- | --- |
| **Cursor por `change_seq`**, uma sequência do banco renovada por gatilho a cada update | Monotônico e comparável, sem desvio de relógio; é o cursor do polling e o `id:` do SSE ao mesmo tempo | [ADR 0003](docs/adr/0003-cursor-por-change-seq.md), [`0001_init.sql`](apps/api/migrations/0001_init.sql) |
| **Replay com piso de cobertura** | Quem reconecta recebe o que perdeu da memória, ou um `reset` explícito; o sistema nunca finge que nada se perdeu | [ADR 0004](docs/adr/0004-buffer-de-replay-no-gateway.md), [`replayBuffer.ts`](apps/api/src/domain/replayBuffer.ts) |
| **Aplicação idempotente por `version`** no cliente | Duplicata, sobreposição no replay e reordenação são inofensivas por construção | [`ticketStore.ts`](apps/web/src/domain/ticketStore.ts) |
| **Uma instrução SQL por operação contada** | O contador da aplicação e o `pg_stat_statements` se comparam um a um; o catálogo SQL é um objeto só | [`ticketsRepo.ts`](apps/api/src/db/ticketsRepo.ts), [ADR 0005](docs/adr/0005-metodologia-do-benchmark.md) |
| **Rótulo `kind`** em `db_queries_total` e `http_requests_total` (`snapshot`, `poll`, `resync`, `write`, `other`) | O custo por tipo de requisição é medido no servidor, não inferido (ADR 0012) | [`kind.ts`](apps/api/src/observability/kind.ts) |
| **Publicar após o commit, com timeout, sem lançar exceção** | A lacuna da escrita dupla é declarada e observável (`events_published_total{result="error"}`), não escondida | [`publisher.ts`](apps/api/src/events/publisher.ts) |
| **Papéis de banco com privilégio mínimo** | O pool em execução usa `pve_app` (SELECT, INSERT, UPDATE em `tickets`); a URL de admin serve uma vez para migrar e é descartada | [`01-init.sql`](infra/postgres/init/01-init.sql), [`runtime.ts`](apps/api/src/runtime.ts) |
| **CSP sem `unsafe-inline`**, tokens de design, fontes auto-hospedadas (Inter, IBM Plex Mono) | Scripts, estilos e fontes só da mesma origem; o gate do build falha com script inline ou atributo de estilo no HTML | [`nginx.conf`](apps/web/nginx.conf), [ADR 0008](docs/adr/0008-redesign-do-painel-tokens-e-css-modules.md) |
| **Domínio puro, I/O barrado pelo ESLint** | `domain/` não importa `pg`, `ioredis`, `fastify` nem `react`; a camada de UI não importa camadas de dados | [`eslint.config.js`](eslint.config.js) |
| **Acessibilidade verificada, não afirmada** | axe sem violação séria ou crítica em toda rota e aba nos dois temas, operação por teclado, tabela alternativa por gráfico | [`a11y.spec.ts`](e2e/tests/a11y.spec.ts) |
| **Orçamento de bundle** | JS inicial até 130 kB gzip e CSS até 8 kB gzip, imposto pelo build (hoje 114,7 kB e 5,6 kB) | [`check-bundle-size.mjs`](apps/web/scripts/check-bundle-size.mjs) |
| **Teste E2E de layout: sem rolagem** | Toda tela cabe em 1440x900 e 1920x1080, no claro e no escuro | [`layout.spec.ts`](e2e/tests/layout.spec.ts) |
| **Benchmark honesto** | Repetições alternadas, regras de validade, veredito `INCONCLUSIVE` nunca vira `PASS`, CPU da API impressa ao lado da CPU do banco | [ADR 0005](docs/adr/0005-metodologia-do-benchmark.md), [`bench/`](bench) |

## Evidências de qualidade

Contagens de uma execução local em 30/11/2026 (os workflows do GitHub Actions estão escritos, mas ainda não rodaram no GitHub; veja [Limitações conhecidas](#limitações-conhecidas)). Reproduza com os comandos da última coluna depois de `pnpm install --frozen-lockfile` (Node 22 e pnpm para desenvolver; Docker para as camadas de integração e E2E).

| Camada | Resultado | Comando |
| --- | --- | --- |
| Unitário da API | 111 testes, 8 arquivos; cobertura do domínio 93,7% das instruções, 95,3% das linhas | `pnpm --filter @pve/api run test:unit` |
| Unitário do web | 482 testes, 39 arquivos; domínio e view-models com 99,7% das linhas | `pnpm --filter @pve/web run test:unit` |
| Unitário do bench | 97 testes, 7 arquivos; estatística e relatório com 100% das linhas | `pnpm --filter @pve/bench run test:unit` |
| Integração da API (Postgres e Redis reais por Testcontainers) | 76 testes, 6 arquivos | `pnpm --filter @pve/api run test:integration` |
| Integração do bench (harness, cenários de caos contra uma API simulada) | 27 passaram, 1 ignorado, 4 arquivos | `pnpm --filter @pve/bench run test:integration` |
| Contrato da API (OpenAPI) | 10 testes; lint do Redocly válido | `pnpm exec redocly lint apps/api/openapi.yaml` e `pnpm --filter @pve/api run test:contract` |
| Lógica de comparação do k6 | 14 testes | `node --test k6/test` |
| Ponta a ponta (Playwright, stack real) | 130 testes em 10 arquivos, todos passaram em duas execuções seguidas; mais 2 em `test:ops` (provisionamento do Grafana, alvos do Prometheus) | `pnpm --filter @pve/e2e run test` (stack no ar; `E2E_CHANNEL=chrome` para usar o Chrome instalado) |
| Bundle do web | JS inicial 114,7 kB, CSS 5,6 kB gzip (orçamento de 130 kB e 8 kB) | `pnpm --filter @pve/web build` |
| Tipos e lint | `tsc --noEmit` em 4 pacotes; ESLint e Prettier | `pnpm -r run typecheck` e `pnpm run lint` |

## Mapa do repositório

```text
apps/api/        API Fastify: REST, gateway SSE, publisher e subscriber Redis, métricas, migrações, OpenAPI
apps/web/        Painel React + Vite (app, features, ui, charts, domain, lib), imagem nginx
bench/           Orquestrador do benchmark e harness de clientes (Node), gerador do relatório
k6/              Scripts k6 e a tabela de comparação (rodam por linha de comando no Docker)
e2e/             Specs Playwright, código de apoio e o gerador de capturas
infra/           Stack do Compose, regras do Prometheus, provisionamento do Grafana, init do Postgres
results/         Relatório de referência (example-report.*); execuções geradas não são versionadas
scripts/         bench.sh (preflight e execução), notas de release
docs/            Arquitetura, design, testes, segurança, operação, ADRs, guia do avaliador
compose.yaml     Entrada na raiz: inclui infra/docker-compose.yml
```

## Decisões (ADRs)

| ADR | Decisão |
| --- | --- |
| [0001](docs/adr/0001-sse-vs-websocket.md) | SSE em vez de WebSocket: fluxo unidirecional, HTTP puro, reconexão nativa |
| [0002](docs/adr/0002-pubsub-vs-streams.md) | Redis Pub/Sub em vez de Streams: simplicidade; Streams é o caminho para replay durável |
| [0003](docs/adr/0003-cursor-por-change-seq.md) | Cursor monotônico `change_seq` em vez de timestamps |
| [0004](docs/adr/0004-buffer-de-replay-no-gateway.md) | Buffer de replay em memória no gateway, com piso de cobertura |
| [0005](docs/adr/0005-metodologia-do-benchmark.md) | Metodologia do benchmark: contagem dentro do banco, mesmo harness nos dois modos |
| [0006](docs/adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | `pg` direto, sem ORM; monorepo pnpm |
| [0007](docs/adr/0007-dashboard-de-telemetria-no-cliente.md) | Telemetria lida de `/metrics` no navegador, com gráficos SVG próprios |
| [0008](docs/adr/0008-redesign-do-painel-tokens-e-css-modules.md) | Tokens de design com CSS Modules; sem Tailwind, sem Radix |
| [0009](docs/adr/0009-k6-como-servico-de-linha-de-comando.md) | k6 como serviço de linha de comando com script fixo (um serviço de carga separado foi descartado) |
| [0010](docs/adr/0010-execucao-por-qualquer-pessoa-compose-na-raiz.md) | Qualquer pessoa executa: `compose.yaml` na raiz, sem `make`, sem `.env` |
| [0011](docs/adr/0011-carga-de-demonstracao-no-navegador.md) | Carga de demonstração gerada no navegador, com teto no cliente |
| [0012](docs/adr/0012-rotulo-kind-nas-metricas.md) | Rótulo `kind` nas métricas de banco e HTTP |

Índice com status e relações: [`docs/adr/README.md`](docs/adr/README.md).

## Limitações conhecidas

- **Sem autenticação e com uma única instância da API.** A multi-instância atrás de um balanceador está no roadmap; os IDs de evento são globais (`change_seq`), então um segundo gateway não quebra o replay.
- **O Redis Pub/Sub entrega no máximo uma vez.** Um evento publicado enquanto um gateway está desconectado do Redis se perde. O gateway detecta a lacuna e envia `reset`, e os clientes recarregam o snapshot (ADR 0004).
- **A janela de replay é curta e em memória** (`SSE_REPLAY_WINDOW_SECONDS`, padrão 120 s, no máximo `SSE_REPLAY_MAX_EVENTS` = 10.000). Fora dela, os clientes recarregam o snapshot.
- **Escrita dupla.** O commit no Postgres e a publicação no Redis não são atômicos; uma queda entre os dois perde um evento até a próxima ressincronização. O outbox transacional que fecha essa lacuna está fora do escopo da v0.1.
- **A API é o gargalo do modo eventos** com 1.000 streams (cerca de 90% de um núcleo na execução de referência).
- **O benchmark divide a máquina com o sistema medido**, e os números variam entre máquinas. O relatório sinaliza as execuções em que o harness satura; compare razões.
- **A entrega por evento não é medida pelo k6** (`n/d`); ela vem das telas e do `make bench`.
- **A carga embutida não tem limite no servidor.** O teto (um pedido de até 2.500 escritas/s, 100.000 escritas e 60 s por execução, uma execução por vez, 64 requisições em voo) é aplicado pelo navegador, porque a API não tem limite de taxa. É um teto de pedido: medido em 30/11/2026, o navegador envia no máximo cerca de 1.050 a 1.100 escritas/s (um pedido de 2.500/s deu 1.073/s efetivos e 5.728 escritas descartadas em 4 s) e a CPU da API chega a cerca de um núcleo; o que o navegador não consegue enviar é descartado e contado, nunca enfileirado. Para taxas maiores use o `k6-compare`, cujo teto prático nesta máquina foi de cerca de 2.450 escritas/s (um pedido de 2.500/s deu rodada inválida). `/comparacao` roda os dois transportes ao mesmo tempo, então dobra a carga.
- **No Docker Desktop (WSL2) o cAdvisor não expõe o nome dos contêineres**, então o painel "Container CPU" do Grafana fica vazio nessa plataforma; a CPU do relatório vem do `docker stats` e a da tela vem de `/metrics`.
- **O CI não rodou no GitHub.** Os workflows de `.github/workflows` (lint, typecheck, unitários, integração, contrato, build, E2E, bench-ci, segurança, CodeQL, release) estão escritos e validados localmente, mas a conta de hospedagem está com a cobrança bloqueada, então nunca foram executados lá. Não há selo de CI de propósito.
- **A interface e a documentação, exceto o README em inglês, estão em português.** O WebSocket é discutido só no ADR 0001; não há implementação com WebSocket.

## Roadmap

- **Próximo:** rodar os workflows no GitHub e manter os resultados públicos.
- **v0.2:** duas instâncias da API atrás de um proxy, outbox transacional para a publicação, benchmark grande noturno.
- **v1.0:** backend de replay opcional em Redis Streams, contrato de API congelado, histórico e tendência de relatórios.

Detalhes e critérios de saída: [`docs/08-roadmap-e-riscos.md`](docs/08-roadmap-e-riscos.md).

## Documentação

Comece pelo [mapa da documentação](docs/README.md). Se você está avaliando o trabalho, leia o [guia do avaliador](docs/09-guia-do-avaliador.md) (10 minutos). O restante: [requisitos](docs/01-visao-e-requisitos.md), [arquitetura](docs/02-arquitetura.md), [design detalhado](docs/03-design-detalhado.md), [estratégia de testes](docs/04-estrategia-de-testes.md), [segurança e ameaças](docs/05-seguranca-e-ameacas.md), [observabilidade e operação](docs/06-observabilidade-e-operacao.md), [guia de desenvolvimento](docs/07-guia-de-desenvolvimento.md), [roadmap e riscos](docs/08-roadmap-e-riscos.md), [histórico de decisões](docs/governance/HISTORICO-E-DECISOES.md), [changelog](CHANGELOG.md).

## Segurança

Este é um **laboratório local**: as portas são publicadas só em `127.0.0.1`, não há autenticação e as senhas de desenvolvimento do `compose.yaml` e do `.env.example` são públicas de propósito (não protegem nada). Não o exponha a uma rede. Para reportar uma vulnerabilidade: [`SECURITY.md`](SECURITY.md).

## Licença e autoria

MIT. Copyright (c) 2026 Leonardo Lima. Veja [LICENSE](LICENSE). Contribuições: [CONTRIBUTING.md](.github/CONTRIBUTING.md).

Feito por Leonardo Lima.

<sub>um sistema KREV</sub>
