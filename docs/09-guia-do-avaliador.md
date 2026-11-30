# 09. Guia do avaliador: em 10 minutos

Versão 0.1 (30/11/2026) · Autor: Leonardo Lima. Para quem tem pouco tempo e quer decidir se este trabalho é sólido. Cada afirmação abaixo aponta para o arquivo, o comando ou a tela onde você mesmo confere. Nada aqui depende de confiar no texto: os números vêm de execuções repetíveis e os limites do projeto estão ditos na seção 5.

**O projeto em uma frase:** o mesmo painel de tickets em tempo real implementado duas vezes (consultando o banco e empurrando eventos por Redis Pub/Sub e SSE), com um benchmark que mostra o que o banco deixa de pagar e para onde o custo vai.

## 1. Roteiro de 10 minutos

| Minuto | O que fazer | Onde | O que você deve ver |
| --- | --- | --- | --- |
| 0 a 2 | Ler o topo do [README](../README.md) (ou a [versão em português](../README.pt-BR.md)) | `README.md` | A tese, a captura de `/comparacao` e a tabela "O que isto prova": queries/s no banco de 520,6 para 20,5 (redução de 96,1%) **e** a CPU da API subindo de 42,4% para 90,5%. O custo que se desloca está na mesma tabela. |
| 2 a 5 | Subir e abrir o painel | `docker compose up -d --build --wait`, depois http://localhost:8090 | Só precisa de Docker. A primeira execução compila as imagens (mais lenta que as seguintes). Abre em `/comparacao`. |
| 5 a 6 | Gerar carga | Botão "Gerar carga" (Normal, 5/s), em `/comparacao` | À esquerda, o polling consultando a cada 2 s (entrega p95 perto de 2 s); à direita, eventos chegando em dezenas de milissegundos. |
| 6 a 7 | Ver para onde vai o custo | `/telemetry` | Sete KPIs, o fluxo do evento (POST, Postgres, Redis, gateway, SSE) e quatro gráficos, lidos de `GET /metrics` no navegador. |
| 7 a 9 | Rodar o teste de carga por linha de comando | `docker compose run --rm -e CLIENTS=100 -e WRITES_PER_SECOND=10 -e DURATION_SECONDS=30 k6-compare` | Uma tabela polling contra eventos em cerca de 1,5 minuto, com a entrega de eventos marcada `n/d` e o motivo. |
| 9 a 10 | Ler os diagramas e uma decisão | [`02-arquitetura.md`](02-arquitetura.md) e [ADR 0004](adr/0004-buffer-de-replay-no-gateway.md) | Contexto, contêineres, componentes e fluxos desenhados com os nomes reais do código. |

Sem Docker, dá para avaliar só lendo: as capturas estão em [`img/`](img) e o relatório completo em [`results/example-report.md`](../results/example-report.md).

## 2. Sete coisas que mostram a qualidade do trabalho

| # | O que olhar | Por que importa | Evidência (clique ou rode) |
| --- | --- | --- | --- |
| 1 | **O resultado é medido, publicado com o hardware e inclui o lado ruim** | Um benchmark que só mostra a vitória é propaganda. Este imprime a CPU da API (90,5%) e a latência de escrita (40,6 ms contra 4,0 ms) ao lado da economia no banco. A contagem é feita **dentro do Postgres** (`pg_stat_statements`), e a métrica da aplicação serve de segunda fonte. | [`results/example-report.md`](../results/example-report.md), [ADR 0005](adr/0005-metodologia-do-benchmark.md), README, "O que isto prova" |
| 2 | **Corretude sob falha, não só no caminho feliz** | O Pub/Sub entrega no máximo uma vez. Em vez de esconder a perda, o gateway guarda um buffer com **piso de cobertura**: dentro da janela o cliente recebe o que perdeu (replay com sobreposição); fora dela recebe `reset` e recarrega. O cliente aplica por `version`, então duplicata e reordenação são inofensivas. | [ADR 0004](adr/0004-buffer-de-replay-no-gateway.md), [`replayBuffer.ts`](../apps/api/src/domain/replayBuffer.ts), [`ticketStore.ts`](../apps/web/src/domain/ticketStore.ts), diagrama 7.4 em [`02`](02-arquitetura.md), E2E-002 (10 s de falha de rede, tickets aparecem uma vez) em [`reconnect.spec.ts`](../e2e/tests/reconnect.spec.ts), cenários de caos CH-001 a CH-003 em [`chaos.test.ts`](../bench/test/integration/chaos.test.ts) |
| 3 | **Uma instrução SQL por operação contada** | O contador da aplicação e o `pg_stat_statements` se comparam um a um (na referência, 520,5 queries/s nos dois). O rótulo `kind` separa `snapshot`, `poll`, `resync`, `write` e `other`: o custo por tipo de requisição é medido, não inferido. | [`ticketsRepo.ts`](../apps/api/src/db/ticketsRepo.ts), [`kind.ts`](../apps/api/src/observability/kind.ts), [ADR 0012](adr/0012-rotulo-kind-nas-metricas.md) |
| 4 | **Observabilidade de verdade** | Métricas com catálogo fechado, logs JSON com `requestId`, Grafana provisionado, regras de alerta, runbooks (inclusive para a falha do próprio teste de carga) e uma tela de telemetria que funciona sem Prometheus. | [`06-observabilidade-e-operacao.md`](06-observabilidade-e-operacao.md), `/telemetry`, [`infra/prometheus/alerts.yml`](../infra/prometheus/alerts.yml), [ADR 0007](adr/0007-dashboard-de-telemetria-no-cliente.md) |
| 5 | **Segurança proporcional ao escopo** | CSP sem `unsafe-inline` (tokens de design e fontes auto-hospedadas), papéis de banco com privilégio mínimo, portas só em `127.0.0.1`, k6 sem privilégios (somente leitura, `cap_drop: ALL`), modelo de ameaças STRIDE, e a ressalva clara: é um laboratório local, sem autenticação. | [`apps/web/nginx.conf`](../apps/web/nginx.conf), [`05-seguranca-e-ameacas.md`](05-seguranca-e-ameacas.md), [`infra/postgres/init/01-init.sql`](../infra/postgres/init/01-init.sql), [`SECURITY.md`](../SECURITY.md) |
| 6 | **Testes em camadas, com contagem real** | 690 testes unitários, 103 de integração (Postgres e Redis reais), 10 de contrato, 14 do k6 e 130 E2E em navegador real, mais lint e tipos estritos. O domínio é puro e o ESLint barra I/O nele. | README, "Evidências de qualidade" (com o comando de cada linha); [`04-estrategia-de-testes.md`](04-estrategia-de-testes.md); [`eslint.config.js`](../eslint.config.js) |
| 7 | **Decisões registradas com alternativas e consequências** | Treze ADRs, cada um com as alternativas descartadas e o motivo, mais um histórico de decisões. Inclui as decisões que mudaram no caminho (um serviço de carga foi cancelado e o ADR diz por quê). | [`adr/README.md`](adr/README.md), [`governance/HISTORICO-E-DECISOES.md`](governance/HISTORICO-E-DECISOES.md) |

Extras no front, verificáveis: orçamento de bundle imposto no build (JS 114,7 kB e CSS 5,6 kB gzip contra 130 kB e 8 kB), axe sem violação séria ou crítica em todas as rotas e abas nos dois temas ([`a11y.spec.ts`](../e2e/tests/a11y.spec.ts)) e teste de que nenhuma tela rola em 1440x900 e 1920x1080 ([`layout.spec.ts`](../e2e/tests/layout.spec.ts)).

## 3. Perguntas que um recrutador faria

**Isso não é só um CRUD de tickets?**
O CRUD é de propósito o menor possível: o assunto é o transporte. O que há de engenharia está em volta dele: cursor monotônico por sequência do banco, replay com piso de cobertura, aplicação idempotente no cliente, contagem independente de queries, e um benchmark com regras de validade. Veja a seção 2, itens 1 a 3.

**Por que SSE e não WebSocket?**
O fluxo é só do servidor para o cliente, SSE é HTTP puro e o navegador já reconecta enviando `Last-Event-ID`, que casa com o cursor. WebSocket não ganharia nada aqui. [ADR 0001](adr/0001-sse-vs-websocket.md).

**Por que Pub/Sub e não Streams?**
Simplicidade e o foco da comparação. O Pub/Sub não retém histórico, então o replay mora no gateway e a lacuna é declarada. Streams é a evolução para replay durável, atrás da interface `ReplayStore`. [ADR 0002](adr/0002-pubsub-vs-streams.md), [ADR 0004](adr/0004-buffer-de-replay-no-gateway.md).

**O que acontece se o Redis cair?**
As escritas continuam (o commit não depende do Redis), a difusão para e `/readyz` vira 503. Quando o Redis volta, o subscriber refaz a assinatura, sobe o piso de cobertura e manda `reset`; os clientes recarregam o snapshot com jitter. Há runbook e teste de caos. [`02`](02-arquitetura.md) (figura 7.5), [`06`](06-observabilidade-e-operacao.md) (RB-02).

**Os números são reais? Como eu reproduzo?**
São de `make bench`, com os parâmetros e o hardware impressos no relatório (1.000 clientes, 20 escritas/s, 3 repetições alternadas por modo, 6 de 6 válidas, em 30/11/2026). Para reproduzir: `make bench` ou, sem `make`, `docker compose --profile bench run --rm --build bench`. Para uma versão rápida e indicativa: `docker compose run --rm k6-compare`. O relatório de referência não é editado à mão.

**E a latência de entrega no modo eventos no k6?**
É `n/d` de propósito: o k6 puro não lê um stream SSE evento a evento e uma extensão de terceiros foi descartada. A entrega vem da tela `/events` e do harness do `make bench`, que interpreta cada frame. A tabela do k6 diz isso em vez de inventar o número.

**Escala?**
Neste tamanho a API é o gargalo do modo eventos (cerca de 90% de um núcleo para 1.000 streams), e está dito. Multi-instância atrás de proxy, outbox e Streams estão no roadmap com gatilhos definidos. [`08-roadmap-e-riscos.md`](08-roadmap-e-riscos.md), [`02`](02-arquitetura.md) (seção 13).

**Funciona no Windows?**
Sim; o desenvolvimento foi feito em Windows com Docker Desktop (WSL2). Só Docker é necessário para rodar, sem `make`. O guia traz os equivalentes de cada alvo do `make` e os problemas reais que apareceram (porta 8080 ocupada, caminhos no Git Bash, memória do Docker). [`07-guia-de-desenvolvimento.md`](07-guia-de-desenvolvimento.md).

**Tem CI?**
Os workflows existem (lint, tipos, unitários, integração, contrato, build, E2E, bench reduzido, segurança, CodeQL, release), mas **nunca rodaram no GitHub**: a conta de hospedagem está com a cobrança bloqueada. Por isso não há selo de CI. Todas as verificações foram rodadas localmente e as contagens estão no README.

**O que ficou de fora ou é fraco?**
Está listado, sem enfeite, em "Limitações conhecidas" do README: sem autenticação, instância única, escrita dupla sem outbox, janela de replay em memória, benchmark que divide a máquina com o sistema medido e resultado de uma única máquina. A seção 5 abaixo acrescenta o que não foi verificado.

**Como o trabalho foi conduzido?**
Documentação primeiro, depois código, com requisitos rastreáveis, ADRs e um histórico de decisões atualizado no mesmo commit de cada mudança. O histórico do repositório e [`governance/HISTORICO-E-DECISOES.md`](governance/HISTORICO-E-DECISOES.md) registram o que foi feito e quando.

## 4. Onde está cada prova (atalho)

| Quero ver... | Abra |
| --- | --- |
| Os números e como foram obtidos | [`results/example-report.md`](../results/example-report.md), [ADR 0005](adr/0005-metodologia-do-benchmark.md) |
| O desenho do sistema | [`02-arquitetura.md`](02-arquitetura.md) |
| O contrato da API e o protocolo SSE | [`03-design-detalhado.md`](03-design-detalhado.md), [`apps/api/openapi.yaml`](../apps/api/openapi.yaml) |
| O que é testado e como | [`04-estrategia-de-testes.md`](04-estrategia-de-testes.md) |
| Ameaças e controles | [`05-seguranca-e-ameacas.md`](05-seguranca-e-ameacas.md) |
| Como operar e diagnosticar | [`06-observabilidade-e-operacao.md`](06-observabilidade-e-operacao.md) |
| Como desenvolver e reproduzir | [`07-guia-de-desenvolvimento.md`](07-guia-de-desenvolvimento.md) |
| Riscos, dívidas e próximos passos | [`08-roadmap-e-riscos.md`](08-roadmap-e-riscos.md) |

## 5. O que este guia não garante

- **O CI do GitHub nunca foi executado.** As verificações citadas foram feitas na máquina de desenvolvimento, em 30/11/2026.
- **O benchmark de referência é de uma única máquina** (Intel Core i7-10700F, Docker Desktop com WSL2). Compare razões, não valores absolutos.
- **O `k6-compare` é uma repetição indicativa.** O veredito de referência é do `make bench`.
- **O tempo do primeiro `docker compose up` não foi medido**; depende da máquina e da conexão.
- **O laboratório não tem autenticação nem limite de taxa na API.** Não o exponha a uma rede.
