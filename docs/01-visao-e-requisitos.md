# 01. Visão e requisitos

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima · Estado: v0.1.0 implementada e coberta por testes; publicação pública pendente (seção 12 e `08-roadmap-e-riscos.md`).

Esta é a especificação do que o laboratório faz e por quê. Cada requisito tem um ID estável, cada história tem critérios de aceite verificáveis e a matriz da seção 11 liga requisito, história,
teste e componente. O catálogo de testes e as contagens reais estão em [`04-estrategia-de-testes.md`](04-estrategia-de-testes.md); o contrato e os parâmetros, em [`03-design-detalhado.md`](03-design-detalhado.md).

## 1. Contexto

Painéis em tempo real costumam nascer com polling: o navegador pergunta ao servidor a cada N segundos "mudou alguma coisa?"
e o servidor responde consultando o banco. Com poucos clientes isso é invisível. Com centenas ou milhares de abas abertas, a
carga no banco passa a depender do **número de clientes e do intervalo**, não da **quantidade de mudanças**: 1.000 abas a
cada 2 s são cerca de 500 consultas por segundo, mesmo quando nada mudou. Em pico, o banco satura, a latência sobe, os
clientes repetem as chamadas e o sistema entra em espiral.

Este projeto nasce de um caso real de produção (anonimizado, sem citar o sistema de origem) em que a troca de polling no
banco por eventos (Redis Pub/Sub + SSE) removeu essa dependência. O repositório transforma o caso em laboratório público:
o **mesmo painel implementado duas vezes** e um **benchmark reproduzível** que gera os números.

O projeto não é um produto; é uma peça de evidência de decisão de arquitetura. Por isso a honestidade metodológica (o que se
mede, como, em qual hardware, com qual variabilidade) pesa tanto quanto o código.

```mermaid
flowchart LR
  P["Polling<br/>cada aba consulta o banco a cada T s"] -->|"carga no banco = C/T + W"| D[("PostgreSQL")]
  E["Eventos<br/>Redis Pub/Sub + SSE"] -->|"carga no banco = W (só escritas)"| D
  D --> M["Evidência<br/>make bench, k6-compare, painel"]
```

Legenda: C é o número de clientes, T o intervalo de polling e W as escritas por segundo. A expectativa teórica `C/T ÷ (C/T + W)` é impressa como contexto, nunca como resultado (RN-009).

## 2. Objetivos

| ID | Objetivo | Indicador de sucesso |
| --- | --- | --- |
| OBJ-01 | Demonstrar, com números gerados pelo próprio repositório, a redução de queries e de latência ao migrar de polling para Redis Pub/Sub + SSE. | `results/report.md` com a comparação; RNF-001 e RNF-002 avaliados como PASS ou FAIL, sem ajuste manual. |
| OBJ-02 | Garantir reprodutibilidade e honestidade metodológica: qualquer pessoa reproduz o benchmark só com Docker, e o relatório declara hardware, parâmetros e variabilidade. (Objetivo deste repositório, acrescentado pela documentação.) | RNF-003 verificado no CI; relatório com seção de hardware e intervalo min-máx entre repetições. |
| OBJ-03 | Documentar as decisões de arquitetura com alternativas descartadas e consequências, para que um avaliador julgue o raciocínio sem ler o código. (Idem.) | ≥ 2 ADRs exigidos pelo padrão comum; o repositório entrega 13 (`adr/README.md`). |

Os IDs OBJ-02 e OBJ-03 valem apenas dentro deste repositório; no portfólio, OBJ-02 pertence a outro projeto.

## 3. Escopo

### 3.1 Dentro

- Dois modos do mesmo painel: `/polling` (modo A) e `/events` (modo B), mais a tela `/comparacao` (os dois lado a lado) e o dashboard `/telemetry`.
- API REST de tickets (criar, alterar, listar por cursor) e gateway SSE com reconexão por `Last-Event-ID`.
- Benchmark de referência (`make bench`): harness de clientes simulados e escritas por segundo, com relatório.
- Teste de carga k6 de script fixo, igual nos dois modos, executado só com Docker (`docker compose run --rm k6-compare`), com resultado indicativo.
- Carga de demonstração iniciada pelo usuário no próprio painel (botão "Gerar carga").
- Dashboards Grafana provisionados (queries/s, CPU, P95, conexões abertas) e métricas Prometheus, com o rótulo `kind` por tipo de requisição.
- `compose.yaml` na raiz: a stack sobe com `docker compose up -d --build --wait`, sem `make` e sem `.env`.
- Benchmark reduzido no CI e documentação (este dossiê e os ADRs).

### 3.2 Fora

| Item | Tratamento |
| --- | --- |
| Autenticação e autorização | Fora. O laboratório não tem usuários; ver `05-seguranca-e-ameacas.md` para a postura de segurança compensatória. |
| Multi-instância com balanceador | Roadmap (v0.2). O desenho já prepara IDs globais de evento. |
| WebSocket | Fora da implementação; citado só no ADR 0001. |
| Outbox transacional, idempotência de escrita (`Idempotency-Key`) | Fora (dívida técnica registrada; v0.2). |
| Persistência durável de eventos (replay após reinício) | Fora; Redis Streams é a evolução (ADR 0002). |
| Dados pessoais reais | Fora. Os tickets são sintéticos. |
| Serviço que executa processos a pedido do navegador (`loadlab`) e a tela `/carga` | **Cancelado em 30/11/2026** pelo dono do projeto (ADR 0009): mais um serviço e mais uma tela a manter, com superfície de ataque maior que a do k6 em linha de comando. |
| k6 compilado com extensão de terceiros (`xk6-sse`) | Fora, **não autorizado** pelo dono. Sem ele, a entrega por evento no modo eventos não é medida pelo k6 (RF-016, AD-02). |
| Medição de referência pela tela ou pelo k6 | Fora: a referência é o `make bench`; k6 e painel são indicativos (RN-009). |

## 4. Stakeholders

| Parte | Interesse | Como é atendida |
| --- | --- | --- |
| Avaliador técnico (CTO, staff engineer, recrutador técnico) | Julgar o ganho e a qualidade do raciocínio sem ler o código. | `README`, `/comparacao`, `results/example-report.md`, ADRs. Personas de US-001, US-007 e US-008. |
| Operador do painel (persona de negócio) | Ver tickets novos assim que são criados. | Modo `/events`. Persona de US-002. |
| Engenheiro de plataforma ou SRE | Observar o banco e operar o gateway sob carga. | Grafana provisionado, `/telemetry`, métricas, runbooks, k6. Personas de US-003, US-005, US-006 e US-009. |
| Contribuidor open source | Rodar, entender e estender. | `CONTRIBUTING.md`, guia de desenvolvimento. |
| Autor e mantenedor (Leonardo Lima) | Peça de portfólio reproduzível, fixada no perfil. | DoD transversal, SemVer, `v0.1.0`. |

## 5. Glossário

| Termo | Definição neste projeto |
| --- | --- |
| Polling | O cliente chama `GET /tickets?since=<cursor>` a cada `POLL_INTERVAL_MS`; a API consulta o Postgres a cada chamada. |
| Evento | Mensagem JSON publicada no canal `tickets.changed` após o commit de uma criação ou alteração de ticket. |
| SSE | Server-Sent Events: resposta HTTP `text/event-stream` de longa duração, de servidor para cliente. |
| Gateway SSE | Módulo da API que assina `tickets.changed` e empurra eventos para as conexões abertas em `GET /stream`. |
| Cursor | Valor `change_seq` do último ticket visto pelo cliente. Em polling é o `since`; em SSE é o `Last-Event-ID`. |
| `change_seq` | Número monotônico (sequência do Postgres) atribuído a cada criação e alteração de ticket. É o ID do evento SSE. |
| `version` | Contador por ticket, incrementado a cada alteração. Base da idempotência no cliente. |
| Janela de replay | Intervalo recente (`SSE_REPLAY_WINDOW_SECONDS`) em que o gateway ainda guarda eventos para reenviar. |
| Piso de cobertura (`coverageFloorId`) | Maior ID de evento que o gateway não garante ter no buffer. Reconexão com cursor abaixo do piso recebe `reset`. |
| `reset` | Evento SSE que manda o cliente recarregar o snapshot em vez de confiar em replay. |
| Snapshot | `GET /tickets` sem `since`: os tickets mais recentes mais o cursor para continuar. |
| `kind` | Rótulo de baixa cardinalidade (`snapshot`, `poll`, `resync`, `write`, `other`) que classifica uma requisição HTTP ou uma query (RF-014, ADR 0012). |
| Harness | Programa do `bench/` que simula clientes abertos e coleta latência e recursos. |
| Rodada (k6) | Uma execução de `k6/scenarios/compare.js` em um modo, com rampa, aquecimento descartado e janela de medição; produz um JSON em `results/k6/`. |
| `k6-compare` | Serviço do Compose (perfil `tools`) que executa uma rodada em polling, outra em eventos, e imprime a tabela comparativa. |
| Carga de demonstração | Escritas reais geradas pelo navegador a pedido do usuário (US-008, ADR 0011); não é medição. |
| Indicativo | Rótulo de todo número do k6 e do painel: vale para aquele hardware e aquela execução; a referência é o `make bench`. |
| Regime estável | Janela de medição após o aquecimento, sem ramp-up de conexões. |
| Redução | `(1 − queries/s eventos ÷ queries/s polling) × 100`, no regime estável. |

## 6. Regras de negócio

| ID | Regra |
| --- | --- |
| RN-001 | Cada criação ou alteração de ticket recebe um `change_seq` novo e gera exatamente um evento cujo `id` é esse `change_seq`. |
| RN-002 | O cliente aplica um evento ou item de lista apenas se a `version` recebida for maior que a que ele já tem para aquele `id` de ticket (idempotência). |
| RN-003 | Os dois modos são comparados com os mesmos parâmetros: número de clientes, escritas por segundo, duração, hardware e seed de dados. No k6, o mesmo script, só `MODE` muda. |
| RN-004 | O relatório compara razões entre modos; valores absolutos só valem para o hardware declarado (RISK-01). |
| RN-005 | O replay só ocorre dentro da janela de retenção. Fora dela, ou após qualquer lacuna conhecida de assinatura, o gateway responde com `reset`. |
| RN-006 | No modo eventos, o banco é lido apenas no carregamento inicial (snapshot) e após um `reset`; nenhuma leitura periódica. |
| RN-007 | Transições de status válidas: `open → in_progress`, `open → closed`, `in_progress → resolved`, `in_progress → open`, `in_progress → closed`, `resolved → closed`, `resolved → open`. `closed` é terminal. |
| RN-008 | Uma execução do benchmark é inválida (e marcada como tal no relatório) se menos de 99% dos clientes estiverem conectados no regime estável ou se mais de 1% das escritas planejadas não forem emitidas. |
| RN-009 | Nenhum número é inventado: sem medição, a interface e os relatórios mostram "sem dados" ou "n/d". Expectativa teórica aparece rotulada como tal, e todo resultado do k6 e do painel é rotulado como indicativo. |
| RN-010 | Uma rodada do k6 é válida somente se: clientes conectados ≥ 99% do alvo; escritas emitidas ≥ 99% das planejadas e taxa de escrita efetiva (o que a API recebeu por segundo na janela) ≥ 99% da pedida; respostas 5xx e requisições com falha ≤ 0,5%; nenhum contador da API reiniciou na janela. Rodada inválida informa o motivo. |
| RN-011 | O rótulo `kind` só assume valores de uma lista fechada; qualquer outro valor de entrada é ignorado. Só `resync` pode vir do cliente (cabeçalho `x-pve-kind`) e apenas em `GET /tickets` com `since`. |
| RN-012 | Indicador de estado: **contador acumulado → aumento em janela recente** (nunca o total desde o início da API, que prenderia o estado); **gauge → valor instantâneo**. Reinício de contador vira "sem dado", nunca valor negativo. |

## 7. Requisitos funcionais

IDs RF-001 a RF-004 e RNF-001 a RNF-003 vêm do dossiê original. Os demais foram acrescentados por esta documentação ou por pedidos posteriores do dono do projeto (coluna Origem).

| ID | Requisito | Prioridade | Origem |
| --- | --- | --- | --- |
| RF-001 | O sistema deve oferecer o painel em modo polling com intervalo configurável por variável de ambiente (`VITE_POLLING_INTERVAL_MS` no front; `POLL_INTERVAL_MS` no harness). | Must | Dossiê |
| RF-002 | Quando um ticket for criado ou alterado, o sistema deve publicar o evento no Redis e entregá-lo via SSE aos clientes conectados. | Must | Dossiê |
| RF-003 | Se a conexão SSE cair, então o cliente deve reconectar e receber os eventos perdidos a partir do `Last-Event-ID`, dentro da janela de retenção. | Must | Dossiê |
| RF-004 | O sistema deve gerar um relatório comparativo dos dois modos com um único comando (`make bench`). | Must | Dossiê |
| RF-005 | O sistema deve permitir criar (`POST /tickets`), alterar (`PATCH /tickets/{id}`) e consultar tickets, validando entrada e transições de status (RN-007). | Must | Novo |
| RF-006 | O sistema deve listar tickets por cursor (`GET /tickets?since=<change_seq>&limit=`), em ordem crescente de `change_seq`, e devolver um snapshot quando `since` for omitido. | Must | Novo |
| RF-007 | O sistema deve provisionar automaticamente datasource e dashboard Grafana com queries/s, CPU, P95 e conexões abertas. | Must | Novo (do dossiê: "Grafana mostra...") |
| RF-008 | O relatório deve registrar os parâmetros usados e o hardware; se o Docker não estiver disponível, o comando deve falhar com mensagem de pré-requisito e código de saída ≠ 0. | Must | Novo (do dossiê: US-001-CA-02/03) |
| RF-009 | Se o limite de conexões SSE ou o limite de buffer por cliente for excedido, então o gateway deve recusar a conexão com 503 (`Retry-After`) ou desconectar o cliente lento, sem afetar os demais. | Should | Novo |
| RF-010 | A API deve expor `GET /healthz`, `GET /readyz` e `GET /metrics` (formato de exposição Prometheus). | Must | Novo |
| RF-011 | O cliente deve ignorar eventos repetidos ou antigos, comparando `version` por ticket, de modo que a lista nunca duplique. | Must | Novo (do dossiê: US-002-CA-03) |
| RF-012 | O front deve oferecer a rota `/telemetry` com indicadores, fluxo do evento e gráficos dos sinais de ouro (tráfego, latência, erros, saturação), a partir de `GET /metrics`, com os limiares de `infra/prometheus/alerts.yml` e alternativa acessível em tabela (ADR 0007). A coleta é **única e contínua** em todas as rotas (aba visível ou oculta), com o histórico e as preferências de visualização na sessão (ADR 0013); contador acumulado vira estado pelo **aumento em janela recente**, gauge pelo valor instantâneo (regra de US-006-CA-10). | Should | Pedido de 30/11/2026 |
| RF-013 | O front deve apresentar polling e eventos lado a lado em `/comparacao` (página inicial), com KPIs hierarquizados, tabela compacta com rolagem interna e o cartão de referência do benchmark, e as quatro rotas devem caber na primeira dobra em 1440x900 e 1920x1080 (ADR 0008). | Must | Pedido de 30/11/2026 |
| RF-014 | A API deve rotular `db_queries_total`, `http_requests_total` e `http_request_duration_seconds` com `kind` (`snapshot`, `poll`, `resync`, `write`, `other`), de baixa cardinalidade, aceitar o cabeçalho opcional `x-pve-kind: resync` em `GET /tickets?since=` (liberado no CORS) e documentá-lo no OpenAPI (ADR 0012). No banco, `resync` não existe: só o HTTP o distingue. | Should | Novo (ADR 0008) |
| RF-015 | O painel deve oferecer, em `/telemetry` e `/comparacao`, o controle "Gerar carga": escritas reais iniciadas só pelo usuário, nas intensidades Leve (2/s), Normal (5/s), Alta (15/s) ou Personalizado (inteiro de 1 a 2.500 escritas/s, que é o **teto de pedido**: o navegador envia menos, ver US-008-CA-08), por no máximo 60 s e 100.000 escritas por execução, uma execução por vez, no máximo 64 requisições em voo (o excedente é descartado e contado, nunca enfileirado), parada após 3 erros seguidos, cancelamento imediato em qualquer rota, execução e coleta que **sobrevivem à troca de rota e à aba oculta do navegador** (indicador global no cabeçalho; ADR 0013), taxa pedida e taxa efetiva visíveis e requisições fora dos contadores dos painéis (ADR 0011). | Could | Pedido de 30/11/2026 |
| RF-016 | O sistema deve oferecer um teste de carga k6 de script fixo (`k6/scenarios/compare.js`), idêntico em polling e em eventos (só parâmetros quantitativos mudam, dentro de faixas seguras: até 2.000 clientes, de 1 a 2.500 escritas/s, de 10 a 300 s; escritas em lote automáticas acima de 200/s; recusa por orçamento de memória), executado só com Docker: o serviço `k6` roda uma rodada em um modo e o serviço `k6-compare` roda polling e depois eventos, imprime a tabela lado a lado e grava JSON em `results/k6/`. A carga no banco e na API é medida por deltas de `GET /metrics`; a entrega é medida só no polling (no modo eventos, "n/d"); todo resultado é rotulado como indicativo (ADR 0009). | Must | Pedido de 30/11/2026 (reescopado) |
| RF-017 | O repositório deve subir com `docker compose up -d --build --wait` na raiz, sem `make` e sem `.env`, e expor o k6 como serviço de linha de comando no perfil `tools` (`docker compose run --rm k6`) (ADR 0010). | Must | Pedido de 30/11/2026 |

## 8. Requisitos não funcionais

| ID | Requisito | Verificação | Prioridade | Origem |
| --- | --- | --- | --- | --- |
| RNF-001 | Desempenho: com 1.000 clientes e 20 escritas/s, o modo eventos deve reduzir as queries/s no banco em ≥ 90% frente ao polling de 2 s. | `make bench` (LT-004); referência: `results/example-report.md` (redução de 96,1%, PASS) | Must | Dossiê |
| RNF-002 | Latência: P95 entre a escrita e a chegada no cliente < 200 ms no modo eventos, em máquina local. | Harness + `updatedAt` no payload (LT-005); referência: P95 de 45 ms, PASS | Should | Dossiê |
| RNF-003 | Reprodutibilidade: o benchmark roda em máquina limpa só com Docker. | CI executa um bench reduzido (LT-001); o job nunca rodou no GitHub (AD-18) | Must | Dossiê |
| RNF-004 | Segurança do laboratório: portas publicadas só em `127.0.0.1`, sem segredos reais no repositório, limite de corpo de requisição, CORS restrito a origens declaradas; contêineres do k6 somente leitura, sem capacidades e sem escalada de privilégio; faixas máximas no k6 (até 2.500 escritas/s, 2.000 clientes, orçamento de memória e VUs) e no controle de carga (até 2.500 escritas/s, 100.000 por execução); limites de memória, CPU e processos do contêiner do k6. | ST-001 a ST-010, UT-091, UT-098, K6-001, revisão do compose | Must | Novo |
| RNF-005 | Observabilidade: toda a API instrumentada com as métricas do catálogo (`06-observabilidade-e-operacao.md`), logs estruturados em JSON com `requestId`. | IT-011, IT-015, OT-001, OT-002 | Must | Novo |
| RNF-006 | Qualidade: cobertura ≥ 70% no domínio, CI verde na `main`, lint, typecheck, contrato e build como portões. | Portões do CI (`04`, seção 7); o CI nunca rodou no GitHub (AD-18) | Must | Dossiê (DoD) |
| RNF-007 | Tempo de subida: clone, `docker compose up` e painel acessível em menos de 5 minutos em máquina limpa. | Medição manual registrada em `results/` (a medir; `[A DEFINIR: Léo]`) | Must | Dossiê (DoD) |
| RNF-008 | Portabilidade: Linux, macOS e Windows com Docker Desktop. | Execução validada em Windows com Docker Desktop (WSL2); Linux e macOS não verificados | Should | Novo |
| RNF-009 | Acessibilidade e orçamento de entrega do front: sem violação séria ou crítica no axe, navegação por teclado, sem violação de CSP; JavaScript inicial ≤ 130 kB gzip, CSS inicial ≤ 8 kB gzip, sem `.map` na imagem. | E2E-A11Y, E2E-LAYOUT, portão de bundle (`check-bundle-size.mjs`); medido em 30/11/2026: 114,75 kB e 5,61 kB | Must | Novo (ADR 0008) |

## 9. Histórias e critérios de aceite

Convenção de IDs: `US-00X-CA-0Y`. Onde o dossiê já definia o critério, o ID e o sentido foram preservados; os acréscimos estão
marcados. Permissão não se aplica (sem autenticação no escopo); onde relevante, o cenário de "permissão" é substituído por
limite de recurso, origem de requisição e privilégio mínimo.

### Estado das histórias em 30/11/2026

"Entregue" significa implementada, com os testes do catálogo verdes localmente. Nenhuma delas foi ainda executada no CI do GitHub (AD-18). Os critérios sem evidência estão listados na coluna de lacunas.

| História | Estado | Evidência principal | Lacunas |
| --- | --- | --- | --- |
| US-001 | Entregue | `results/example-report.md`: 6 de 6 execuções válidas, redução de 96,1%, P95 de 45 ms; UT-061 a UT-063, LT-001, LT-006, LT-007 | CA-03 (`CLIENTS=5000`, LT-003) não executado nem registrado |
| US-002 | Entregue | IT-005 a IT-008; E2E-001 a E2E-003 | Nenhuma |
| US-003 | Entregue | OT-001, OT-002, OT-003 | CA-02 (200 clientes e leitura de 100/s) sem teste dedicado; OT-002 só prova que as queries do dashboard devolvem dados |
| US-004 | Entregue | UT-053; E2E-004/005 | Nenhuma |
| US-005 | Entregue | IT-009, IT-010, ST-006 | Nenhuma |
| US-006 | Entregue | Testes do web (domínio e componentes), E2E-TEL-001 a E2E-TEL-009 e UT-102 | CA-07 em 375 e 768 px verificado manualmente em 30/11/2026, sem teste automático nessas larguras |
| US-007 | Entregue | E2E-007a a E2E-007e, E2E-LAYOUT, E2E-A11Y, portão de bundle | Nenhuma |
| US-008 | Entregue | UT-091 a UT-102; E2E-008a a E2E-008h; E2E-009a a E2E-009f | O teto de pedido (2.500/s) não é atingido pelo navegador: efetivo medido de cerca de 1.050 a 1.100/s |
| US-009 | Entregue, reescopada em 30/11/2026 (o `loadlab` foi cancelado) | K6-001 a K6-014; rodadas reais em `results/k6/` (indicativas; ver `04`, K6-SMOKE e K6-CARGA) | Rodada completa com 1.000 clientes não executada; 2.500 escritas/s não é atingido de forma válida nesta máquina (teto prático medido: cerca de 2.450/s) |

### US-001 Comparar os modos

Como avaliador técnico, quero rodar um comando e ver os dois modos lado a lado, para julgar o ganho sem ler o código.

```gherkin
# language: pt
Funcionalidade: Comparar os modos com um comando

  Cenário: US-001-CA-01 Relatório comparativo (feliz)
    Dado o repositório clonado e o Docker em execução
    Quando executo "make bench"
    Então "results/report.md" traz queries/s, CPU do banco e P95 dos dois modos
    E o relatório registra parâmetros e hardware

  Cenário: US-001-CA-02 Pré-requisito ausente (erro)
    Dado o Docker parado
    Quando executo "make bench"
    Então recebo mensagem clara de pré-requisito
    E o código de saída é diferente de zero

  Cenário: US-001-CA-03 Carga maior (limite)
    Dado CLIENTS=5000
    Quando rodo o bench
    Então o relatório registra o parâmetro usado
    E o bench conclui sem travar

  Cenário: US-001-CA-04 Execução inválida é sinalizada (erro, acréscimo)
    Dado que menos de 99% dos clientes conseguiram conectar no regime estável
    Quando o bench termina
    Então o relatório marca a execução como INVÁLIDA e explica o motivo
    E não declara PASS para RNF-001 nem RNF-002
```

### US-002 Receber atualizações sem recarregar

Como operador do painel, quero ver tickets novos assim que são criados, para agir sem atraso.

```gherkin
# language: pt
Funcionalidade: Atualização em tempo real

  Cenário: US-002-CA-01 Ticket aparece em menos de 1 s (feliz)
    Dado o painel aberto em "/events"
    Quando um ticket é criado
    Então ele aparece em menos de 1 s

  Cenário: US-002-CA-02 Queda de rede de 10 s (erro e recuperação)
    Dado que a rede cai por 10 s
    Quando ela volta
    Então os tickets criados no intervalo aparecem sem duplicar

  Cenário: US-002-CA-03 Evento duplicado (idempotência)
    Dado o mesmo evento entregue duas vezes
    Quando o cliente processa
    Então a lista não duplica

  Cenário: US-002-CA-04 Fora da janela de replay (limite, acréscimo)
    Dado que a rede ficou fora por mais que SSE_REPLAY_WINDOW_SECONDS
    Quando o cliente reconecta
    Então recebe "reset", recarrega o snapshot e a lista fica completa e sem duplicatas
```

### US-003 Observar o impacto no banco

Como engenheiro de plataforma, quero um dashboard pronto com queries/s, CPU, P95 e conexões, para ver o efeito da troca de modo sem montar painéis.

```gherkin
# language: pt
Funcionalidade: Dashboard provisionado

  Cenário: US-003-CA-01 Dashboard existe sem import manual (feliz, acréscimo)
    Dado a stack recém-subida com "docker compose up -d --build --wait"
    Quando abro o Grafana em http://localhost:3001
    Então o dashboard "Polling vs Events" já está disponível
    E o datasource Prometheus está configurado

  Cenário: US-003-CA-02 Carga em polling aparece no painel (feliz, acréscimo)
    Dado 200 clientes em modo polling a cada 2 s
    Quando aguardo 30 s
    Então o painel "Queries/s da API" mostra valor próximo de 100 leituras/s

  Cenário: US-003-CA-03 Prometheus sem dados (erro, acréscimo)
    Dado o Prometheus recém-reiniciado
    Quando abro o dashboard
    Então os painéis mostram "No data" sem erro de provisionamento
```

### US-004 Configurar o intervalo de polling

Como avaliador técnico, quero mudar o intervalo de polling por variável de ambiente, para testar outros cenários sem editar código.

```gherkin
# language: pt
Funcionalidade: Intervalo de polling configurável

  Cenário: US-004-CA-01 Padrão de 2 s (feliz, acréscimo)
    Dado VITE_POLLING_INTERVAL_MS não definida
    Quando abro "/polling"
    Então o painel chama GET /tickets?since= a cada 2000 ms (tolerância de 10%)

  Cenário: US-004-CA-02 Valor configurado (feliz, acréscimo)
    Dado VITE_POLLING_INTERVAL_MS=5000
    Quando abro "/polling"
    Então o intervalo observado entre chamadas é de 5000 ms (tolerância de 10%)

  Cenário: US-004-CA-03 Valor inválido ou fora do limite (erro e limite, acréscimo)
    Dado VITE_POLLING_INTERVAL_MS=100 ou "abc"
    Quando o painel inicia
    Então o intervalo efetivo é 2000 ms
    E um aviso aparece no console do navegador
```

Limites aceitos: 250 ≤ intervalo ≤ 60000 ms.

### US-005 Operar o gateway sob carga

Como engenheiro de plataforma, quero que o gateway proteja a si mesmo de excesso de conexões e de clientes lentos, para que um cliente ruim não derrube os demais.

```gherkin
# language: pt
Funcionalidade: Proteção do gateway SSE

  Cenário: US-005-CA-01 Limite de conexões (limite, acréscimo)
    Dado SSE_MAX_CONNECTIONS=2 e duas conexões abertas
    Quando uma terceira conexão pede GET /stream
    Então recebe 503 com cabeçalho Retry-After
    E as duas primeiras seguem recebendo eventos

  Cenário: US-005-CA-02 Cliente lento (erro, acréscimo)
    Dado um cliente que não lê o socket e acumula mais que SSE_MAX_BUFFERED_BYTES
    Quando novos eventos são publicados
    Então o gateway fecha a conexão desse cliente
    E incrementa sse_clients_dropped_total{reason="slow"}
    E os demais clientes continuam recebendo eventos
```

### US-006 Acompanhar a telemetria do laboratório

Como avaliador técnico, quero ver em um único painel o tráfego, a latência, os erros e a saturação do sistema em tempo real, para julgar a diferença entre polling e eventos sem abrir o Grafana.

Os critérios abaixo refletem a tela após o redesign da US-007 (sete indicadores em vez dos 21 placares da primeira versão; ADR 0008).

```gherkin
# language: pt
Funcionalidade: Dashboard de telemetria (/telemetry)

  Cenário: US-006-CA-01 Indicadores, fluxo e gráficos (feliz)
    Dado a API no ar e a página /telemetry aberta
    Quando passam dois intervalos de coleta (VITE_TELEMETRY_INTERVAL_MS)
    Então os sete indicadores aparecem em ordem de leitura e ao menos quatro mostram valor e unidade
    E o fluxo do evento mostra as quatro etapas (escrita, publicação, gateway, entrega)
    E os quatro gráficos da grade desenham a série
    E a pílula de saúde sai de "Sem dados" e indica "Operacional"

  Cenário: US-006-CA-02 Reflexo de uma escrita (feliz)
    Dado /telemetry aberta
    Quando tickets são criados pela API
    Então as escritas do fluxo do evento ficam acima de 0 em poucas coletas (a taxa só existe a partir da segunda leitura; o E2E dá 20 s de folga)

  Cenário: US-006-CA-03 API indisponível (erro)
    Dado /telemetry aberta e a coleta de /metrics falhando
    Então o painel mostra há quanto tempo está sem dados
    E os indicadores aparecem como "sem dados", nunca como 0
    E a pílula de saúde indica "Sem dados"
    E, quando a API volta, o painel se recupera sozinho

  Cenário: US-006-CA-04 Limiares dos alertas (limite)
    Dado capacidade SSE ou buffer de replay acima de 90%, ou espera no pool acima de 0,
         ou erro de publicação acima de 0
    Então o indicador correspondente muda de estado com texto e ícone, não só com cor
    E os limiares são os mesmos de infra/prometheus/alerts.yml (os que não vêm de lá são rotulados como escolha de apresentação)

  Cenário: US-006-CA-05 Janela e memória (limite)
    Dado a janela de 1, 5 ou 15 minutos selecionável
    Então o histórico mantido no cliente nunca passa do teto de 15 minutos
    E o reinício de um contador da API (queda a zero) não gera taxa negativa

  Cenário: US-006-CA-10 Estado por janela, não por total acumulado (limite)
    Dado uma conexão SSE derrubada (ou recusada com 503) há mais de um minuto, ou antes de a página abrir
    Então o estado "conexões derrubadas" (ou "recusadas") volta a ok: só o aumento nos últimos 60 s o deixa em atenção
    E as linhas informativas "desde o início da API" (`dropped-total` e `rejected-total`) não têm estado
    E o reinício de um contador da API vira "sem dado", nunca um aumento negativo
    E o encerramento esperado (`shutdown`) não entra no estado; derrubadas lentas e por erro entram
    E a regra vale para todo indicador: contador acumulado vira estado pelo aumento em janela recente, gauge pelo valor instantâneo

  Cenário: US-006-CA-06 Acessibilidade (permissão de uso por todos)
    Dado qualquer gráfico do painel
    Então tem título, descrição e alternativa em tabela
    E o tooltip é alcançável por teclado
    E o contraste é AA nos temas claro e escuro
    E prefers-reduced-motion é respeitado

  Cenário: US-006-CA-07 Responsivo (limite)
    Dado viewports estreitos
    Então não há rolagem horizontal

  Cenário: US-006-CA-08 A coleta não distorce o experimento (limite)
    Dado /telemetry coletando /metrics
    Então as coletas não entram no contador de requisições de /polling e /events
    E a coleta não consulta o banco

  Cenário: US-006-CA-09 Latência de entrega no cliente
    Dado /polling ou /events aberta
    Então o painel mostra a latência de entrega p50 e p95 e os eventos/s recebidos, medidos no navegador
```

### US-007 Entender a tese do projeto em poucos segundos

Como recrutador ou avaliador técnico, quero abrir o painel e ver polling e eventos lado a lado, com poucos indicadores bem hierarquizados e tudo na primeira tela, para entender a diferença e a qualidade da engenharia em cerca de dez segundos.

```gherkin
# language: pt
Funcionalidade: Painel de alta densidade, sem rolagem (/comparacao, /polling, /events, /telemetry)

  Cenário: US-007-CA-01 Primeira dobra (feliz)
    Dado viewports de 1440x900 e 1920x1080, nos temas claro e escuro, com 100 tickets carregados
    Quando abro /comparacao, /polling, /events ou cada aba de /telemetry
    Então a página não rola (scrollHeight <= innerHeight e scrollWidth <= innerWidth)
    E o conteúdo principal usa a largura total menos as margens

  Cenário: US-007-CA-02 Comparação lado a lado (feliz)
    Dado /comparacao aberta
    Quando crio um ticket pelo botão "Criar ticket nos dois"
    Então a linha acende no painel de eventos em menos de 1 s
    E aparece no painel de polling em até um intervalo de polling mais 1 s
    E o contador de requisições do polling sobe sozinho enquanto o de eventos não

  Cenário: US-007-CA-03 Referência do benchmark (limite)
    Dado /comparacao aberta
    Então um cartão "Referência do benchmark" mostra os números de results/example-report.json
    E informa data, parâmetros e hardware
    E nunca mistura esses valores com os medidos ao vivo

  Cenário: US-007-CA-04 KPI sem ruído (feliz)
    Dado qualquer KPI em estado ok
    Então não exibe chip de estado
    E KPIs em atenção ou crítico exibem ícone e texto, não só cor
    E a altura do KPI é a mesma com e sem dados

  Cenário: US-007-CA-05 Fluxo da telemetria (feliz)
    Dado /telemetry aberta
    Então a ordem de leitura é veredito, indicadores, fluxo do evento e gráficos
    E os indicadores secundários ficam em abas que cabem na primeira dobra

  Cenário: US-007-CA-06 Telas pequenas e zoom (limite)
    Dado viewport menor que 1280x760 ou zoom de 200%
    Então a página volta a rolar normalmente e nenhum conteúdo é cortado

  Cenário: US-007-CA-07 Acessibilidade e segurança (permissão)
    Dado qualquer rota
    Então o axe não reporta violações sérias ou críticas
    E a navegação completa é possível só por teclado
    E nenhuma violação de CSP ocorre e nenhuma fonte ou script vem de outra origem

  Cenário: US-007-CA-08 Orçamento de entrega (limite)
    Dado o build de produção
    Então o JavaScript inicial tem no máximo 130 kB gzip e o CSS no máximo 8 kB gzip
    E a imagem final não contém arquivos .map

  Cenário: US-007-CA-09 Queries por modo medidas no servidor (feliz)
    Dado db_queries_total e http_requests_total com o rótulo kind (snapshot, poll, resync, write)
    Então o painel mostra queries por tipo sem inferência
```

### US-008 Ver o painel reagir sem rodar o benchmark

Como recrutador ou avaliador técnico, quero gerar uma carga curta de demonstração a partir do próprio painel, para ver os indicadores, o fluxo do evento e os gráficos reagirem sem precisar rodar o `make bench`.

```gherkin
# language: pt
Funcionalidade: Carga de demonstração (/telemetry e /comparacao)

  Cenário: US-008-CA-01 Gerar carga (feliz)
    Dado /telemetry aberta com a API no ar
    Quando escolho a intensidade Normal (5 escritas/s) e aciono "Gerar carga"
    Então o painel envia escritas reais por até 60 s e para sozinho
    E mostra o tempo restante e, no fim, um resumo de escritas enviadas e com erro
    E as escritas do fluxo do evento sobem em poucas coletas (o E2E dá 12 s de folga)

  Cenário: US-008-CA-02 Mistura de escritas (feliz)
    Dado uma carga em andamento
    Então cerca de 70% das escritas são POST e 30% são PATCH de prioridade ou descrição
    E o PATCH só altera tickets criados nessa execução

  Cenário: US-008-CA-03 Limites (limite)
    Dado qualquer intensidade (Leve 2/s, Normal 5/s, Alta 15/s) ou taxa personalizada
    Então a taxa personalizada é um inteiro de 1 a 2.500 por segundo (o teto de pedido) e a faixa é recusada com a mensagem "Use um inteiro de 1 a 2.500"
    E a duração nunca passa de 60 s e uma execução nunca passa de 100.000 escritas (ao atingir, termina sozinha e o resumo diz "limite de 100.000 escritas")
    E há no máximo uma execução por vez e no máximo 64 requisições em voo (as excedentes são descartadas e contadas, nunca enfileiradas)
    E três erros consecutivos param a carga e mostram o motivo

  Cenário: US-008-CA-08 Taxa pedida e taxa efetiva (limite)
    Dado uma taxa personalizada que o navegador não consegue sustentar (por exemplo, 2.500/s)
    Então a tela mostra "pedido X/s · efetivo Y/s" ao vivo, com o efetivo medido por uma média móvel de cerca de 2 s
    E o que o navegador não conseguiu enviar é contado como descartado, nunca enfileirado nem escondido
    E, se o efetivo ficar abaixo de 80% do pedido por mais de 3 s, uma dica de limite aparece e é anunciada uma vez por execução
    E o resumo final diz "pedido X/s · efetivo Y/s · N enviadas · D descartadas · E com erro"

  Cenário: US-008-CA-04 Não distorce a comparação (limite)
    Dado uma carga em andamento
    Então as requisições da carga não entram nos contadores de requisições dos painéis
    E o controle fica desabilitado, com explicação, se a API estiver indisponível

  Cenário: US-008-CA-05 Parar e sair (feliz)
    Dado uma carga em andamento
    Quando aciono "Parar" (em qualquer rota, inclusive no cabeçalho), a execução chega a 60 s, atinge 100.000 escritas ou três erros seguidos a encerram
    Então nenhuma nova escrita é enviada
    E trocar de rota ou ocultar a aba do navegador NÃO encerra a execução (US-008-CA-09 e CA-11)

  Cenário: US-008-CA-06 Acessibilidade e layout (permissão de uso por todos)
    Dado o controle em qualquer rota onde aparece
    Então é operável por teclado, anuncia só início, fim e erro, e o axe não reporta violação séria
    E o cabeçalho continua cabendo na primeira dobra em 1440x900 e 1920x1080, inclusive com o campo personalizado aberto

  Cenário: US-008-CA-07 Nunca começa sozinha (permissão)
    Dado qualquer rota onde o controle aparece
    Então nenhuma escrita é enviada antes de o usuário acionar "Gerar carga"
    E o texto de ajuda informa que os tickets são reais, onde está o limite e que a referência é o make bench
```

  Cenário: US-008-CA-09 CA-A: a execução e o histórico sobrevivem à troca de rota (feliz)
    Dado uma carga em andamento iniciada em /telemetry
    Quando navego para outra rota e volto
    Então o histórico da telemetria não é zerado (o número de pontos só cresce) e a carga não é cancelada
    E ela segue até 60 s, até o Parar, até 3 erros seguidos ou até 100.000 escritas

  Cenário: US-008-CA-10 CA-B: indicador global no cabeçalho (feliz)
    Dado uma carga em andamento
    Então toda rota mostra no cabeçalho "Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" e o botão Parar
    E acima de 1280 px mostra pedido e efetivo, abaixo mostra só o tempo restante e o Parar
    E o cabeçalho continua com 48 px, sem cortar texto, nos dois temas, em 1440x900 e 1920x1080
    E, ao terminar, o resumo permanece onde há o controle e sai do cabeçalho depois de alguns segundos

  Cenário: US-008-CA-11 CA-C: aba do navegador oculta (limite)
    Dado uma carga em andamento e a telemetria coletando
    Quando a aba do navegador fica oculta
    Então a carga não para e a coleta de /metrics continua; ao voltar, há coleta imediata
    E o ritmo recupera o atraso de um temporizador estrangulado (até 60 s, limitado aos slots livres de requisições em voo), sem passar dos tetos
    E, com a aba visível, um relógio travado continua sendo perdoado depois de 250 ms

  Cenário: US-008-CA-12 CA-D: preferências sobrevivem à troca de rota (feliz)
    Dado a janela (1, 5 ou 15 min), o eixo, a pausa, a aba de Detalhes, a intensidade escolhida e o último valor válido do campo personalizado
    Quando navego para outra rota e volto
    Então todos permanecem como estavam e trocar a aba de Detalhes não perde nem recalcula dados

  Cenário: US-008-CA-13 CA-E: o que NÃO persiste, por desenho (limite)
    Dado os feeds de /polling, /events e /comparacao
    Então continuam por página: medem "enquanto o painel está aberto" e ligar polling em segundo plano distorceria a comparação
    E recarregar a página (F5) limpa o histórico, que existe só em memória

  Cenário: US-008-CA-14 CA-F: limites mantidos (limite)
    Dado a execução compartilhada e a coleta contínua
    Então o histórico continua limitado a 15 minutos e a carga mantém uma execução por vez, 60 s, 1 a 2.500 escritas/s, 64 em voo, 100.000 escritas e parada após 3 erros
    E o aria-live só anuncia início, fim e erro, nunca uma execução em segundo plano

  Cenário: US-008-CA-15 CA-G: uma execução, várias rotas (feliz)
    Dado uma carga iniciada em /comparacao
    Quando abro /telemetry
    Então a mesma execução está em andamento, o controle mostra o estado dela e o Parar a encerra

Notas de segurança: a API do laboratório não tem limite de taxa nem autenticação (uso local), então o limite fica no cliente e é dito no texto de ajuda do controle. A carga cria tickets reais no banco do laboratório, e o `make bench` zera a tabela. O CA-07 foi acrescentado em 30/11/2026 para registrar o que o E2E-008a já verificava, e o CA-08 para registrar o limite medido do navegador.

Medição real do navegador em 30/11/2026 (Chrome via Playwright, API quieta, 4 s por taxa, `/readyz` 200 em todas): pedido de 100/s resultou em 100/s efetivos (403 enviadas, 0 descartadas); 500/s em 499/s (2.013); 1.000/s em 995/s (4.022 enviadas, 5 descartadas); 2.500/s em 1.073/s (4.342 enviadas, 5.728 descartadas, 0 erros). O platô do navegador fica em cerca de 1.050 a 1.100 escritas/s (HTTP/1.1 com cerca de 6 conexões por origem) e **o pedido de 2.500/s nunca foi atingido pelo navegador**; nesse pedido a API ficou em cerca de 100% de um núcleo. Com 8 requisições em voo a taxa medida era de 315/s, com 16 cerca de 600/s, com 32 cerca de 1.000/s, com 64 de 1.097/s e com 128 de 1.075/s: acima de 64 o navegador só enfileira, e por isso o limite é 64. Para taxas maiores, use o `k6-compare` (US-009).

### US-009 Rodar o mesmo teste de carga k6 nos dois modos com um comando

Como avaliador técnico ou engenheiro, quero rodar um único comando que executa o mesmo teste de carga k6 em polling e em eventos e mostra uma tabela lado a lado, para comparar o custo no banco sem escrever código, sem instalar o k6 e sem usar a linha de comando do benchmark.

Contexto da decisão: a primeira versão desta história previa um serviço `loadlab` e uma tela `/carga`. O dono do projeto a cancelou em 30/11/2026 (ADR 0009, DEC-026) e manteve o k6 em Docker com script fixo. O fluxo real está em [`03-design-detalhado.md`](03-design-detalhado.md), seção 8.5.

```gherkin
# language: pt
Funcionalidade: Teste de carga k6 nos dois modos (k6-compare)

  Cenário: US-009-CA-01 Mesmo teste nos dois modos (feliz)
    Dado a stack no ar ("docker compose up -d --build --wait") e só Docker na máquina
    Quando executo "docker compose run --rm k6-compare"
    Então o k6 executa k6/scenarios/compare.js com MODE=polling e depois com MODE=events, com os mesmos parâmetros
    E imprime uma tabela lado a lado com queries/s no banco (total, leitura, escrita e por kind), requisições HTTP/s por kind,
        CPU da API, conexões SSE, lag p95 no servidor, entrega, escritas planejadas x emitidas, p95 de escrita e validade
    E imprime a redução de queries/s com a expectativa teórica ao lado, rotulada como contexto
    E grava results/k6/polling-<carimbo>.json, events-<carimbo>.json e compare-<carimbo>.json

  Cenário: US-009-CA-02 Só parâmetros numéricos (permissão)
    Dado o serviço k6-compare
    Então o usuário altera apenas números por variáveis de ambiente (CLIENTS, WRITES_PER_SECOND, DURATION_SECONDS, POLL_INTERVAL_MS, ...)
    E o script é fixo no repositório e montado somente leitura, sem upload nem edição
    E o contêiner roda como usuário sem privilégios, com sistema de arquivos somente leitura, sem capacidades e sem escalada de privilégio
    E API_URL e o caminho de saída só aceitam o formato esperado

  Cenário: US-009-CA-03 Valor fora da faixa (limite)
    Dado CLIENTS=5000 (faixa permitida 1 a 2000), ou WRITES_PER_SECOND=3000 (faixa permitida 1 a 2500)
    Quando executo o k6-compare
    Então o teste aborta antes de qualquer requisição, listando cada parâmetro inválido e a faixa permitida
    E nenhuma escrita é feita, nenhuma comparação é gerada e o código de saída é diferente de zero

  Cenário: US-009-CA-09 Memória e limites do contêiner (limite)
    Dado parâmetros dentro das faixas, mas cuja estimativa de memória passa do orçamento (K6_MEM_BUDGET_MB, padrão 1200 MiB)
    Quando executo o k6-compare
    Então o teste recusa antes de qualquer requisição, informando a estimativa e quantos clientes cabem
    E os contêineres do k6 rodam com mem_limit (padrão 1536m), cpus (padrão 3) e pids_limit 1024
    E o código de saída 137 é explicado como falta de memória

  Cenário: US-009-CA-04 API fora do ar (erro)
    Dado a API sem responder em GET /metrics
    Quando executo o k6-compare
    Então a rodada falha com a mensagem "a API está no ar?" e o script de comparação informa qual rodada falhou
    E nenhuma comparação é gerada

  Cenário: US-009-CA-05 Honestidade dos números (limite)
    Dado qualquer resultado do k6
    Então vem rotulado "indicativo; a medição de referência é o make bench"
    E uma rodada que não cumpriu a carga (RN-010) é marcada INVÁLIDA com o motivo, sem esconder os números
    E o registro traz a taxa de escrita pedida, a emitida e a efetiva (o que a API recebeu por segundo na janela), com o lote, os VUs e os descartes
    E a entrega no modo eventos aparece como "n/d" com a explicação, nunca como número inventado

  Cenário: US-009-CA-06 Qualquer pessoa executa (feliz, RF-017)
    Dado um computador só com Docker e Docker Compose v2
    Quando executo "docker compose up -d --build --wait" na raiz do repositório, sem make e sem arquivo .env
    Então o painel abre em http://localhost:8090
    E "docker compose run --rm k6-compare" funciona sem nenhuma outra instalação

  Cenário: US-009-CA-07 Um modo só, com a CLI do k6 (feliz)
    Dado a stack no ar
    Quando executo "docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=events -e CLIENTS=200"
    Então uma rodada é executada e o resumo da rodada é impresso
    E o JSON é gravado em results/k6/

  Cenário: US-009-CA-08 Limiar do k6 violado (erro)
    Dado uma rodada em que um limiar do k6 foi cruzado (falhas, p95 de escrita ou escritas descartadas)
    Quando o k6 termina com código 99
    Então a rodada ainda é registrada e entra na comparação
    E a comparação lista os limiares violados
```

### Criação e alteração de tickets (suporte às histórias acima)

```gherkin
# language: pt
Funcionalidade: API de tickets (RF-005 e RF-006)

  Cenário: RF-005-CA-01 Criar ticket (feliz)
    Quando envio POST /tickets com título "Falha no login"
    Então recebo 201 com id, version 1 e changeSeq

  Cenário: RF-005-CA-02 Título inválido (erro)
    Quando envio POST /tickets com título vazio
    Então recebo 400 com code "validation_error"

  Cenário: RF-005-CA-03 Transição inválida (erro)
    Dado um ticket "closed"
    Quando envio PATCH /tickets/{id} com status "open"
    Então recebo 409 com code "invalid_transition"

  Cenário: RF-006-CA-01 Cursor (limite)
    Dado 3 tickets alterados após o cursor 100
    Quando chamo GET /tickets?since=100&limit=2
    Então recebo 2 itens, hasMore true e cursor igual ao changeSeq do segundo item
```

## 10. Definition of Ready e Definition of Done

### DoR (item pronto para ser puxado)

- [ ] Objetivo e "para quê" claros; persona definida.
- [ ] Critérios de aceite em Dado/Quando/Então cobrindo feliz, erro e limite (permissão: "não aplicável" justificado).
- [ ] Requisitos RF/RNF vinculados na matriz da seção 11.
- [ ] Dependências e `[A DEFINIR]` com responsável identificados; nenhum bloqueante aberto.
- [ ] Estimativa e risco registrados em `08-roadmap-e-riscos.md`.
- [ ] Se envolver decisão de arquitetura, ADR proposto antes da implementação (ver `adr/README.md`).

### DoD (item pronto para entregar)

Herda o DoD transversal do dossiê e o especializa:

- [ ] Clona e sobe com um comando em máquina limpa, em menos de 5 minutos (RNF-007).
- [ ] CI verde na `main`, cobertura ≥ 70% no domínio (RNF-006).
- [ ] README com diagrama e print do resultado.
- [ ] ≥ 2 ADRs escritos (o repositório traz 13).
- [ ] Cada critério de aceite do item confirmado com evidência (ID do teste ou arquivo gerado), e as lacunas declaradas na tabela de estado da seção 9.
- [ ] `CHANGELOG.md` e `docs/governance/HISTORICO-E-DECISOES.md` atualizados no mesmo commit.
- [ ] Número novo vem de execução real, com a fonte (comando ou arquivo); nada inventado (RN-009).
- [ ] Tag `v0.1.0` publicada e repositório fixado no perfil.

## 11. Matriz de rastreabilidade

Legenda de componentes (definidos em `02-arquitetura.md`): `web` (apps/web), `web.shell`, `web.telemetry`, `web.compare`, `web.demo-load`, `api.rest` (rotas de tickets), `api.gateway`
(SSE), `api.publisher`, `api.subscriber`, `api.buffer` (ReplayBuffer), `api.db` (repositório), `api.metrics`, `bench.orchestrator`,
`bench.clients`, `bench.writer` (k6 do bench), `k6` (`k6/scenarios`, `k6/lib`, `k6/compare.sh`), `compose.yaml` e `infra` (compose, Prometheus, Grafana). Os testes estão descritos em `04-estrategia-de-testes.md`;
IDs sem marca no nome do teste são mapeados por arquivo na seção 6 daquele documento.

| Requisito | História / critério | Testes | Componentes |
| --- | --- | --- | --- |
| RF-001 | US-004-CA-01, CA-02, CA-03 | UT-053, E2E-004/005 | `web` |
| RF-002 | US-002-CA-01 | IT-001, IT-005, E2E-001 | `api.rest`, `api.publisher`, `api.subscriber`, `api.gateway` |
| RF-003 | US-002-CA-02, CA-04 | UT-004, UT-005, PT-002, IT-006, IT-007, IT-008, E2E-002, CH-001, CH-002 | `api.buffer`, `api.gateway`, `web` |
| RF-004 | US-001-CA-01, CA-03, CA-04 | UT-061, UT-062, LT-001, LT-003, LT-007 | `bench.orchestrator` |
| RF-005 | RF-005-CA-01, CA-02, CA-03 | UT-040, UT-041, IT-001, IT-002, IT-014, CT-002, CT-003 | `api.rest`, `api.db` |
| RF-006 | RF-006-CA-01 | UT-030, IT-003, IT-004, CT-002 | `api.rest`, `api.db` |
| RF-007 | US-003-CA-01, CA-02, CA-03 | OT-001, OT-002 | `infra` |
| RF-008 | US-001-CA-02, CA-03 | UT-062, UT-063, LT-002, LT-003 | `bench.orchestrator` |
| RF-009 | US-005-CA-01, CA-02 | IT-009, IT-010, ST-006 | `api.gateway` |
| RF-010 | (suporte a US-003) | IT-011, OT-002 | `api.rest`, `api.metrics` |
| RF-011 | US-002-CA-03 | UT-050, UT-051, PT-001, E2E-003 | `web` |
| RF-012 | US-006-CA-01 a CA-10 | UT-070 a UT-079, UT-102, E2E-TEL-001 a E2E-TEL-009, E2E-A11Y | `web.telemetry` |
| RF-013 | US-007-CA-01 a CA-08 | UT-080 a UT-085, E2E-007a a E2E-007e, E2E-LAYOUT, E2E-A11Y, portão de bundle (`GATE-BUNDLE`) | `web.shell`, `web.compare` |
| RF-014 | US-007-CA-09 | UT-090, IT-015, UT-085, CT-001 | `api.metrics`, `api.rest`, `web` (cabeçalho `x-pve-kind`) |
| RF-015 | US-008-CA-01 a CA-15 | UT-091 a UT-101, E2E-008a a E2E-008h, E2E-009a a E2E-009f, E2E-TEXT | `web.demo-load` |
| RF-016 | US-009-CA-01 a CA-05, CA-07 a CA-09 | K6-001 a K6-014, K6-SMOKE e K6-CARGA (manuais) | `k6`, `infra` |
| RF-017 | US-009-CA-06 | CI-COMPOSE (manual hoje; sem job de CI) | `compose.yaml`, `infra` |
| RNF-001 | US-001-CA-01 | LT-004, LT-006 | `bench.*`, `api.db` |
| RNF-002 | US-002-CA-01 | LT-005, E2E-001 | `api.gateway`, `bench.clients` |
| RNF-003 | US-001-CA-01 | LT-001 (job `bench-ci`) | `bench.*`, `infra` |
| RNF-004 | (transversal) | ST-001 a ST-010, UT-091, UT-098, UT-099, K6-001, K6-012 | `api.*`, `infra`, `k6`, `web.demo-load` |
| RNF-005 | US-003 | IT-011, IT-015, OT-001, OT-002, OT-003 | `api.metrics`, `infra` |
| RNF-006 | (transversal) | Portões de CI | todos |
| RNF-007 | DoD | Medição manual (a medir) | `infra` |
| RNF-008 | (transversal) | Execução manual em Windows com Docker Desktop; sem matriz de SO no CI | todos |
| RNF-009 | US-007-CA-01, CA-06, CA-07, CA-08 | E2E-LAYOUT, E2E-A11Y, `GATE-BUNDLE` | `web.*` |

Cobertura inversa: todo critério `US-00X-CA-0Y` e `RF-00X-CA-0Y` aparece na tabela "critério → teste" da seção 6.5 de `04-estrategia-de-testes.md`, com as lacunas declaradas (CA-03 da US-001, CA-02 da US-003, CA-07 da US-006 em 375 e 768 px).

## 12. Premissas e lacunas

### 12.1 Premissas

| ID | Premissa | Se falhar |
| --- | --- | --- |
| PRE-01 | Backend em TypeScript sobre Node 22 LTS (`[PREMISSA]` do dossiê). | Reavaliar ADR 0006. |
| PRE-02 | O relógio dos contêineres é o mesmo (mesmo kernel ou mesma VM do Docker), então a latência medida com `updatedAt` não sofre desvio entre máquinas. | Medir latência por eco no próprio cliente (ADR 0005, alternativa). |
| PRE-03 | O avaliador tem Docker Compose v2. Para subir, abrir o painel e rodar o k6 não precisa de `make`, Node nem `.env` (ADR 0010); o `make bench` exige `make` (no Windows, WSL ou Git Bash). | Fornecer `scripts/bench.sh` equivalente (já existe) ou um comando Compose para o bench (v0.2). |
| PRE-04 | O hardware de referência do README é o da máquina do autor, declarado no `results/example-report.md`. | Publicar o relatório mesmo assim, comparando razões (RISK-01). |
| PRE-05 | Tickets são sintéticos; nenhum dado pessoal circula. | Aplicar a seção de privacidade de `05-seguranca-e-ameacas.md` antes de qualquer uso com dados reais. |
| PRE-06 | O k6 do projeto (imagem `grafana/k6`, versão `K6_VERSION`) não lê um fluxo SSE evento a evento; por isso a entrega no modo eventos não é medida pelo k6. | Reavaliar com `xk6-sse` somente com autorização do dono (AD-02). |

### 12.2 `[A DEFINIR]` e pendências

| ID | Pergunta ou pendência | Situação | Responsável |
| --- | --- | --- | --- |
| AD-01 | O 99,9% do caso real de produção refere-se a qual métrica (redução de queries? de CPU? de requisições?) e em qual período? Necessário para a frase do README. | Aberta | Léo |
| AD-02 | Compilar o k6 com `xk6-sse` para medir a entrega por evento no modo eventos dentro do k6. | Aberta: **não autorizado** pelo dono; enquanto isso, "n/d" no k6 e medição pelo `make bench` e pela página (ADR 0009) | Léo |
| AD-03 | Fixar as versões exatas das imagens. | Resolvida em 30/11/2026 para as imagens do Compose (k6 0.54.0, Prometheus v2.54.1, Grafana 11.2.0, cAdvisor v0.49.1, exporters). O rótulo de contêiner do cAdvisor usado no dashboard não foi reverificado nesta revisão. | Léo |
| AD-04 | Hardware de referência e data de início da implementação. | Resolvida: hardware declarado em `results/example-report.md` (CPU, núcleos, Docker); implementação iniciada em 29/11/2026 | Léo |
| AD-05 | Repositório do projeto. | Resolvida em 30/11/2026: `leonardomalves/polling-vs-events`, criado como privado | Léo |
| AD-06 | Print ou GIF do painel e do Grafana para o README. | Parcial: capturas de tela em `docs/img/` geradas por `pnpm --filter @pve/e2e run screenshots`; GIF não feito | Léo |
| AD-17 | Visibilidade pública do repositório e nome no npm, se houver. | Aberta (o repositório segue privado) | Léo |
| AD-18 | O CI do GitHub nunca rodou: os jobs foram bloqueados por falha de pagamento ou limite de gastos da conta. Sem ele não há badge verde nem evidência de CI para RNF-003 e RNF-006. | Aberta, bloqueada por cobrança da conta | Léo |
| AD-19 | Registro de governança Framework 35 da entrega: não feito. | Aberta | Léo |

## 13. Fontes

- Dossiê "Projetos open source" (28/11/2026), Projeto 1: requisitos RF-001 a RF-004 e RNF-001 a RNF-003.
- Código e execuções de 30/11/2026: `apps/api/openapi.yaml`, `k6/README.md`, `k6/compare.sh`, `results/example-report.json`, saídas de teste citadas em `04-estrategia-de-testes.md`.
- `adr/` (ADR 0001 a 0013) e `governance/HISTORICO-E-DECISOES.md` (DEC-001 a DEC-034).
