# 01. Visão e requisitos

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima · Estado: pronto para implementar, com as lacunas da seção 12 registradas.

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

## 2. Objetivos

| ID | Objetivo | Indicador de sucesso |
| --- | --- | --- |
| OBJ-01 | Demonstrar, com números gerados pelo próprio repositório, a redução de queries e de latência ao migrar de polling para Redis Pub/Sub + SSE. | `results/report.md` com a comparação; RNF-001 e RNF-002 avaliados como PASS ou FAIL, sem ajuste manual. |
| OBJ-02 | Garantir reprodutibilidade e honestidade metodológica: qualquer pessoa reproduz o benchmark só com Docker, e o relatório declara hardware, parâmetros e variabilidade. (Objetivo deste repositório, acrescentado pela documentação.) | RNF-003 verificado no CI; relatório com seção de hardware e intervalo min-máx entre repetições. |
| OBJ-03 | Documentar as decisões de arquitetura com alternativas descartadas e consequências, para que um avaliador julgue o raciocínio sem ler o código. (Idem.) | ≥ 2 ADRs exigidos pelo padrão comum; este dossiê entrega 6. |

Os IDs OBJ-02 e OBJ-03 valem apenas dentro deste repositório; no portfólio, OBJ-02 pertence a outro projeto.

## 3. Escopo

### 3.1 Dentro

- Dois modos do mesmo painel: `/polling` (modo A) e `/events` (modo B).
- API REST de tickets (criar, alterar, listar por cursor) e gateway SSE com reconexão por `Last-Event-ID`.
- Gerador de carga: N clientes abertos simulados e M escritas por segundo.
- Dashboards Grafana provisionados (queries/s, CPU, P95, conexões abertas) e métricas Prometheus.
- `make bench`, que gera `results/report.md` com tabela comparativa, parâmetros e hardware.
- Benchmark reduzido no CI.
- Documentação: este dossiê e os ADRs.

### 3.2 Fora

| Item | Tratamento |
| --- | --- |
| Autenticação e autorização | Fora. O laboratório não tem usuários; ver `docs/05-seguranca-e-ameacas.md` para a postura de segurança compensatória. |
| Multi-instância com balanceador | Roadmap (v0.2). O desenho já prepara IDs globais de evento. |
| WebSocket | Fora da implementação; citado só no ADR 0001. |
| Outbox transacional, idempotência de escrita (`Idempotency-Key`) | Fora (dívida técnica registrada; v0.2). |
| Persistência durável de eventos (replay após reinício) | Fora; Redis Streams é a evolução (ADR 0002). |
| Dados pessoais reais | Fora. Os tickets são sintéticos. |

## 4. Stakeholders

| Parte | Interesse | Como é atendida |
| --- | --- | --- |
| Avaliador técnico (CTO, staff engineer, recrutador técnico) | Julgar o ganho e a qualidade do raciocínio sem ler o código. | `README`, `results/report.md`, ADRs. Persona de US-001. |
| Operador do painel (persona de negócio) | Ver tickets novos assim que são criados. | Modo `/events`. Persona de US-002. |
| Engenheiro de plataforma ou SRE | Observar o banco e operar o gateway sob carga. | Grafana provisionado, métricas, runbooks. Personas de US-003 e US-005. |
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
| Harness | Programa do `bench/` que simula clientes abertos e coleta latência e recursos. |
| Regime estável | Janela de medição após o aquecimento, sem ramp-up de conexões. |
| Redução | `(1 − queries/s eventos ÷ queries/s polling) × 100`, no regime estável. |

## 6. Regras de negócio

| ID | Regra |
| --- | --- |
| RN-001 | Cada criação ou alteração de ticket recebe um `change_seq` novo e gera exatamente um evento cujo `id` é esse `change_seq`. |
| RN-002 | O cliente aplica um evento ou item de lista apenas se a `version` recebida for maior que a que ele já tem para aquele `id` de ticket (idempotência). |
| RN-003 | Os dois modos são comparados com os mesmos parâmetros: número de clientes, escritas por segundo, duração, hardware e seed de dados. |
| RN-004 | O relatório compara razões entre modos; valores absolutos só valem para o hardware declarado (RISK-01). |
| RN-005 | O replay só ocorre dentro da janela de retenção. Fora dela, ou após qualquer lacuna conhecida de assinatura, o gateway responde com `reset`. |
| RN-006 | No modo eventos, o banco é lido apenas no carregamento inicial (snapshot) e após um `reset`; nenhuma leitura periódica. |
| RN-007 | Transições de status válidas: `open → in_progress`, `open → closed`, `in_progress → resolved`, `in_progress → open`, `in_progress → closed`, `resolved → closed`, `resolved → open`. `closed` é terminal. |
| RN-008 | Uma execução do benchmark é inválida (e marcada como tal no relatório) se menos de 99% dos clientes estiverem conectados no regime estável ou se mais de 1% das escritas planejadas não forem emitidas. |

## 7. Requisitos funcionais

IDs RF-001 a RF-004 e RNF-001 a RNF-003 vêm do dossiê original. Os demais foram acrescentados por esta documentação.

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
| RF-012 | O front deve oferecer a rota `/telemetry` com placares e gráficos dos sinais de ouro (tráfego, latência, erros, saturação), a partir de `GET /metrics`, com os limiares de `infra/prometheus/alerts.yml` e alternativa acessível em tabela. | Should | Novo (pedido de 30/11/2026) |
| RF-013 | O front deve apresentar polling e eventos lado a lado em `/comparacao`, com KPIs hierarquizados, tabela compacta com rolagem interna e referência do benchmark, e as quatro rotas devem caber na primeira dobra em 1440x900 e 1920x1080. | Must | Novo (pedido de 30/11/2026) |
| RF-014 | A API deve rotular `db_queries_total` e `http_requests_total` com `kind` (`snapshot`, `poll`, `resync`, `write`, `other`), de baixa cardinalidade, para medir o custo por tipo de requisição no servidor. | Should | Novo |

## 8. Requisitos não funcionais

| ID | Requisito | Verificação | Prioridade | Origem |
| --- | --- | --- | --- | --- |
| RNF-001 | Desempenho: com 1.000 clientes e 20 escritas/s, o modo eventos deve reduzir as queries/s no banco em ≥ 90% frente ao polling de 2 s. | `make bench` (LT-004) | Must | Dossiê |
| RNF-002 | Latência: P95 entre a escrita e a chegada no cliente < 200 ms no modo eventos, em máquina local. | Harness + `updatedAt` no payload (LT-005) | Should | Dossiê |
| RNF-003 | Reprodutibilidade: o benchmark roda em máquina limpa só com Docker. | CI executa um bench reduzido (LT-001) | Must | Dossiê |
| RNF-004 | Segurança do laboratório: portas publicadas só em `127.0.0.1`, sem segredos reais no repositório, limite de corpo de requisição, CORS restrito a origens declaradas. | ST-001 a ST-009 | Must | Novo |
| RNF-005 | Observabilidade: toda a API instrumentada com as métricas do catálogo (`docs/06`), logs estruturados em JSON com `requestId`. | IT-011, OT-001, OT-002 | Must | Novo |
| RNF-006 | Qualidade: cobertura ≥ 70% no domínio, CI verde na `main`, lint, typecheck, contrato e build como portões. | Portões do CI | Must | Dossiê (DoD) |
| RNF-007 | Tempo de subida: clone, `docker compose up` e painel acessível em menos de 5 minutos em máquina limpa. | Medição manual registrada em `results/` (a medir) | Must | Dossiê (DoD) |
| RNF-008 | Portabilidade: Linux, macOS e Windows com Docker Desktop. | Matriz de SO no CI só para a camada de build; execução do bench validada em Linux (a confirmar para os demais) | Should | Novo |

## 9. Histórias e critérios de aceite

Convenção de IDs: `US-00X-CA-0Y`. Onde o dossiê já definia o critério, o ID e o sentido foram preservados; os acréscimos estão
marcados. Permissão não se aplica (sem autenticação no escopo); onde relevante, o cenário de "permissão" é substituído por
limite de recurso e origem de requisição.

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
    Dado a stack recém-subida com "make up"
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

```gherkin
# language: pt
Funcionalidade: Dashboard de telemetria (/telemetry)

  Cenário: US-006-CA-01 Placares e gráficos (feliz)
    Dado a API no ar e a página /telemetry aberta
    Quando passam dois intervalos de coleta (VITE_TELEMETRY_INTERVAL_MS)
    Então ao menos 10 placares mostram valor e unidade
    E cada gráfico tem pelo menos 2 pontos
    E o banner de saúde indica "Operacional"

  Cenário: US-006-CA-02 Reflexo de uma escrita (feliz)
    Dado /telemetry aberta
    Quando um ticket é criado pela API
    Então o placar de escritas/s no banco fica acima de 0 em até 2 coletas

  Cenário: US-006-CA-03 API indisponível (erro)
    Dado /telemetry aberta e a coleta de /metrics falhando
    Então o painel mostra "sem dados há N s"
    E os placares aparecem como "sem dados", nunca como 0
    E o banner de saúde indica "Sem dados"
    E, quando a API volta, o painel se recupera sozinho

  Cenário: US-006-CA-04 Limiares dos alertas (limite)
    Dado capacidade SSE ou buffer de replay acima de 90%, ou espera no pool acima de 0,
         ou erro de publicação acima de 0
    Então o placar correspondente muda de estado com texto e ícone, não só com cor
    E os limiares são os mesmos de infra/prometheus/alerts.yml

  Cenário: US-006-CA-05 Janela e memória (limite)
    Dado a janela de 1, 5 ou 15 minutos selecionável
    Então o histórico mantido no cliente nunca passa do teto de 15 minutos
    E o reinício de um contador da API (queda a zero) não gera taxa negativa

  Cenário: US-006-CA-06 Acessibilidade (permissão de uso por todos)
    Dado qualquer gráfico do painel
    Então tem título, descrição e alternativa em tabela
    E o tooltip é alcançável por teclado
    E o contraste é AA nos temas claro e escuro
    E prefers-reduced-motion é respeitado

  Cenário: US-006-CA-07 Responsivo (limite)
    Dado viewports de 375, 768 e 1440 px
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
- [ ] Estimativa e risco registrados em `docs/08-roadmap-e-riscos.md`.

### DoD (item pronto para entregar)

Herda o DoD transversal do dossiê e o especializa:

- [ ] Clona e sobe com um comando em máquina limpa, em menos de 5 minutos (RNF-007).
- [ ] CI verde na `main`, cobertura ≥ 70% no domínio (RNF-006).
- [ ] README com diagrama e GIF ou print do resultado.
- [ ] ≥ 2 ADRs escritos (este dossiê traz 6).
- [ ] Cada critério de aceite do item confirmado com evidência (ID do teste ou arquivo gerado).
- [ ] `CHANGELOG.md` e `docs/governance/HISTORICO-E-DECISOES.md` atualizados no mesmo commit.
- [ ] Tag `v0.1.0` publicada e repositório fixado no perfil.

## 11. Matriz de rastreabilidade

Legenda de componentes (definidos em `docs/02-arquitetura.md`): `web` (apps/web), `api.rest` (rotas de tickets), `api.gateway`
(SSE), `api.publisher`, `api.subscriber`, `api.buffer` (ReplayBuffer), `api.db` (repositório), `api.metrics`, `bench.orchestrator`,
`bench.clients`, `bench.writer` (k6), `infra` (compose, Prometheus, Grafana). Os testes estão descritos em `docs/04-estrategia-de-testes.md`.

| Requisito | História / critério | Testes | Componentes |
| --- | --- | --- | --- |
| RF-001 | US-004-CA-01, CA-02, CA-03 | UT-053, E2E-004, E2E-005 | `web` |
| RF-002 | US-002-CA-01 | IT-001, IT-005, E2E-001 | `api.rest`, `api.publisher`, `api.subscriber`, `api.gateway` |
| RF-003 | US-002-CA-02, CA-04 | UT-004, UT-005, PT-002, IT-006, IT-007, IT-008, E2E-002, CH-001, CH-002 | `api.buffer`, `api.gateway`, `web` |
| RF-004 | US-001-CA-01, CA-03, CA-04 | UT-061, UT-062, LT-001, LT-003, LT-007 | `bench.orchestrator` |
| RF-005 | RF-005-CA-01, CA-02, CA-03 | UT-040, UT-041, IT-001, IT-002, IT-014, CT-002, CT-003 | `api.rest`, `api.db` |
| RF-006 | RF-006-CA-01 | UT-030, IT-003, IT-004, CT-002 | `api.rest`, `api.db` |
| RF-007 | US-003-CA-01, CA-02, CA-03 | OT-001, OT-002 | `infra` |
| RF-008 | US-001-CA-02, CA-03 | UT-062, UT-063, LT-002, LT-003 | `bench.orchestrator` |
| RF-009 | US-005-CA-01, CA-02 | IT-009, IT-010, ST-006 | `api.gateway` |
| RF-012 | US-006-CA-01 a CA-09 | UT-070 a UT-079, E2E-006 | `web.telemetry` |
| RF-013 | US-007-CA-01 a CA-08 | UT-080 a UT-089, E2E-007 | `web.shell`, `web.compare` |
| RF-014 | US-007-CA-09 | UT-090, IT-015 | `api.metrics` |
| RF-010 | (suporte a US-003) | IT-011, OT-002 | `api.rest`, `api.metrics` |
| RF-011 | US-002-CA-03 | UT-050, UT-051, PT-001, E2E-003 | `web` |
| RNF-001 | US-001-CA-01 | LT-004, LT-006 | `bench.*`, `api.db` |
| RNF-002 | US-002-CA-01 | LT-005, E2E-001 | `api.gateway`, `bench.clients` |
| RNF-003 | US-001-CA-01 | LT-001 (job `bench-ci`) | `bench.*`, `infra` |
| RNF-004 | (transversal) | ST-001 a ST-009 | `api.*`, `infra` |
| RNF-005 | US-003 | IT-011, OT-001, OT-002, OT-003 | `api.metrics`, `infra` |
| RNF-006 | (transversal) | Portões de CI | todos |
| RNF-007 | DoD | Medição manual (a medir) | `infra` |
| RNF-008 | (transversal) | Matriz de build no CI | todos |

Cobertura inversa: todo critério `US-00X-CA-0Y` e `RF-00X-CA-0Y` aparece ao menos uma vez na coluna "História / critério" ou é
rastreado pelo catálogo de testes de `docs/04` (tabela "teste → critério").

## 12. Premissas e lacunas

### 12.1 Premissas

| ID | Premissa | Se falhar |
| --- | --- | --- |
| PRE-01 | Backend em TypeScript sobre Node 22 LTS (`[PREMISSA]` do dossiê). | Reavaliar ADR 0006. |
| PRE-02 | O relógio dos contêineres é o mesmo (mesmo kernel ou mesma VM do Docker), então a latência medida com `updatedAt` não sofre desvio entre máquinas. | Medir latência por eco no próprio cliente (ADR 0005, alternativa). |
| PRE-03 | O avaliador tem Docker Compose v2 e `make`. No Windows, `make` vem do WSL ou do Git Bash. | Fornecer `scripts/bench.sh` equivalente (v0.2). |
| PRE-04 | O hardware de referência do README será o da máquina do autor, declarado no `results/example-report.md`. | Publicar o relatório mesmo assim, comparando razões (RISK-01). |
| PRE-05 | Tickets são sintéticos; nenhum dado pessoal circula. | Aplicar `docs/05` (LGPD) antes de qualquer uso com dados reais. |

### 12.2 `[A DEFINIR]`

| ID | Pergunta | Responsável |
| --- | --- | --- |
| AD-01 | O 99,9% do caso real de produção refere-se a qual métrica (redução de queries? de CPU? de requisições?) e em qual período? Necessário para a frase do README. | Léo |
| AD-02 | O k6 vigente suporta cliente SSE nativamente ou por extensão? A decisão atual (ADR 0005) usa harness em Node para SSE e polling; confirmar se vale reavaliar. | Léo |
| AD-03 | Fixar as versões exatas das imagens (`grafana/k6`, cAdvisor, Grafana, Prometheus, exporters) e o rótulo correto de contêiner no cAdvisor para o dashboard. | Léo |
| AD-04 | Hardware de referência a declarar e data de início da implementação (Dia 1 do plano). | Léo |
| AD-05 | Resolvida em 30/11/2026: repositório `leonardomalves/polling-vs-events` (privado até decisão de publicar). Falta decidir a visibilidade pública e o nome no npm, se houver. | Léo |
| AD-06 | Print ou GIF do painel e do Grafana para o README (depende da implementação). | Léo |
