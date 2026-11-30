# Histórico e decisões: polling-vs-events

Memória de decisões do repositório. Consumir antes de propor ou mudar algo; alimentar no mesmo commit da mudança.
Regras: sem copiar segredos, endereços de produção ou dados pessoais; sem inventar motivo, data ou pessoa; onde a fonte não registra o motivo, a tabela diz isso.

Última atualização: 29/11/2026.

## 1. Resumo

`polling-vs-events` é um laboratório público: o mesmo painel de tickets em tempo real implementado duas vezes (polling no banco e Redis Pub/Sub + SSE), com benchmark reproduzível que
mostra quanto o banco deixa de sofrer ao trocar um modo pelo outro. Nasce de um caso real de produção, anonimizado e sem citar o sistema de origem. É o projeto 1 do portfólio de seis
repositórios open source (prioridade Must, esforço estimado de 2 a 3 dias, resultado real medido).

Estado em 29/11/2026: **documentação de engenharia completa e pré-código**. Nenhum código existe; nenhum benchmark foi executado; todo número de desempenho é alvo ou "a medir".
Fonte única de requisitos: o dossiê "Projetos open source" (28/11/2026), seção do Projeto 1. A documentação o detalha, sem alterar seus requisitos e IDs, e acrescenta IDs novos onde indicado.

## 2. Linha do tempo

| Data | Evento | Fonte |
| --- | --- | --- |
| 28/11/2026 | Dossiê "Projetos open source, portfólio GitHub" escrito (autor: Leonardo Lima): visão geral, padrão comum, DoD transversal e a seção do Projeto 1 com problema, objetivo OBJ-01, stack, arquitetura dos modos A e B, escopo, RF-001 a RF-004, RNF-001 a RNF-003, US-001 e US-002 com critérios de aceite, estrutura do repositório, ADRs 0001 e 0002, riscos RISK-01 e RISK-02 e o plano para o dia seguinte. | Dossiê |
| 29/11/2026 | Criação desta documentação de engenharia: README (inglês e português), docs 01 a 08, ADRs 0001 a 0006, este histórico, `CONTRIBUTING.md`, `CHANGELOG.md` e `LICENSE` (MIT, 2026, Leonardo Lima). | Esta documentação |
| 29/11/2026 | Acréscimos de escopo documental: US-003, US-004, US-005; RF-005 a RF-011; RNF-004 a RNF-008; OBJ-02 e OBJ-03 (válidos só neste repositório); regras RN-001 a RN-008; riscos RISK-03 a RISK-12; dívidas D-01 a D-12. | `docs/01`, `docs/08` |
| 29/11/2026 | Início da implementação (v0.1.0): monorepo pnpm, `@pve/api`, `@pve/web`, `@pve/bench`, infra em Compose, CI. Lint, typecheck e build passam; 287 testes unitários e 72 de integração da API passam. | Esta implementação |
| 30/11/2026 | Primeiro `make bench-ci` a frio: repetição de polling INVÁLIDA (RN-008: 94,9% das escritas emitidas), RNF-001 INCONCLUSIVE. Repetição com a stack aquecida: válida, redução de 90,6%. | `results/` (execuções locais) |
| 30/11/2026 | `make bench` completo (1.000 clientes, 20 escritas/s, 3 repetições por modo, todas válidas): redução de 96,1% das queries/s no banco, P95 de entrega de 41 ms no modo eventos, CPU da API de 88,4% contra 40,3% no polling. Relatório de referência em `results/example-report.md`. | `results/example-report.md` |
| 30/11/2026 | Suíte E2E (Playwright, Chrome): E2E-001 (ticket aparece em 381 ms), E2E-002 (queda de rede de 10 s, replay sem snapshot), E2E-003, E2E-004/005 (intervalos de 2000 e 5000 ms), OT-001, OT-002 e OT-003 passam; job `e2e` no CI. | `e2e/` |
| 30/11/2026 | Repositório publicado no GitHub (privado) e `main` enviada. O CI não iniciou: os jobs foram bloqueados por falha de pagamento ou limite de gastos da conta, então nenhum workflow rodou ainda. | GitHub Actions (anotação do job) |
| 30/11/2026 | Dashboard de telemetria (`/telemetry`) implementado (US-006, ADR 0007): placares e gráficos verificados no navegador (1440 e 375 px, tema claro e escuro) contra a imagem Docker, eixos corrigidos (rótulos repetidos e séries planas), 231 testes unitários do web e 13 E2E passam. | `apps/web`, `e2e/tests/telemetry.spec.ts` |
| 30/11/2026 | `make bench` completo repetido com o dashboard no ar (aba fechada durante a medição): 6 de 6 execuções válidas, redução de 96,1% (antes 96,1%), P95 de entrega de 45 ms no modo eventos (antes 41 ms; uma repetição isolada em 92 ms), CPU da API de 90,5% contra 42,4%. Leituras no banco no modo eventos subiram de 0,2 para 0,5 por segundo, causa não investigada. `results/example-report.md` regenerado. | `results/example-report.md` |
| 30/11/2026 | Início do redesign do painel (US-007, ADR 0008) após consulta a três especialistas (UX/UI, observabilidade, arquitetura de front-end) e decisões do dono. | ADR 0008 |
| 30/11/2026 | Redesign do painel (US-007, ADR 0008) implementado: `/comparacao`, telemetria reorganizada, base de UI (tokens, primitivas, padrões) e rótulo `kind` na API. Verificado com 596 testes unitários (API 111, bench 97, web 388), 67 E2E (inclui 28 combinações de "sem rolagem" em duas resoluções e dois temas, axe e CSP) e 2 operacionais, contra as imagens reconstruídas. Bundle inicial de 106 kB gzip de JS e 5,4 kB de CSS. | `apps/web`, `apps/api`, `e2e` |
| (a definir) | Início da implementação (Dia 1 do plano). | `[A DEFINIR: Léo]` (AD-04) |

## 3. Registro de decisões

Situação: **Vigente** (aceita e em uso), **Vigente (premissa)** (marcada como premissa no dossiê), **Substituída** (indica a decisão que a substitui).

| ID | Data | Decisão | Motivo | Alternativas | Fonte | Situação |
| --- | --- | --- | --- | --- | --- | --- |
| DEC-001 | 28/11/2026 | Construir `polling-vs-events` como o primeiro repositório do portfólio, com o mesmo painel em dois modos e benchmark reproduzível. | Provar "resultado real em produção, medido" e decisão de arquitetura, não volume de código; é o caso real anonimizado virado laboratório público. | Motivo adicional ou alternativas não registrados no dossiê. | Dossiê, Visão geral e Projeto 1 | Vigente |
| DEC-002 | 28/11/2026 | Backend em TypeScript sobre Node 22 LTS. | Manter um perfil coerente em todos os repositórios. | Go, citado no dossiê apenas como opção do projeto 5. | Dossiê, `[PREMISSA]` da Visão geral | Vigente (premissa) |
| DEC-003 | 28/11/2026 | Stack: React + Vite (front), Node/TypeScript com Fastify (API), PostgreSQL, Redis, k6, Prometheus + Grafana, Docker Compose. | Motivo não registrado no dossiê (a coerência de TypeScript vem da DEC-002). | Não registradas. | Dossiê, Projeto 1, Stack | Vigente |
| DEC-004 | 28/11/2026 | SSE em vez de WebSocket. | Fluxo unidirecional, HTTP puro, reconexão nativa. | WebSocket (citado só no ADR). | Dossiê, ADR 0001; detalhado em `docs/adr/0001-sse-vs-websocket.md` | Vigente |
| DEC-005 | 28/11/2026 | Redis Pub/Sub em vez de Streams; Streams como evolução para replay durável. | Simplicidade. | Redis Streams. | Dossiê, ADR 0002; detalhado em `docs/adr/0002-pubsub-vs-streams.md` | Vigente |
| DEC-006 | 28/11/2026 | Fora do escopo da v0.1: autenticação, multi-instância com balanceador (roadmap) e WebSocket (só no ADR). | Motivo não registrado no dossiê (definição de escopo). | Não registradas. | Dossiê, Escopo | Vigente |
| DEC-007 | 28/11/2026 | RNF-001 e RNF-002 são alvos de laboratório; o 99,9% do caso real entra no README como contexto anonimizado, sem prometer o mesmo número no laboratório. | Não prometer no laboratório o resultado de outro ambiente. | Não registradas. | Dossiê, nota após a tabela de requisitos | Vigente (com pendência AD-01: a que métrica o 99,9% se refere) |
| DEC-008 | 28/11/2026 | Mitigar o RISK-01 publicando o hardware no relatório e comparando razões, não valores absolutos. | O benchmark local varia muito entre máquinas. | Não registradas. | Dossiê, RISK-01 | Vigente; ampliada pela DEC-013 |
| DEC-009 | 28/11/2026 | Mitigar o RISK-02 com um buffer curto por `Last-Event-ID` (RF-003) e um ADR que explique o limite. | O Pub/Sub perde evento com o cliente desconectado. | Não registradas. | Dossiê, RISK-02 | Vigente; detalhada pela DEC-012 |
| DEC-010 | 28/11/2026 | Nenhum código, nome ou dado do sistema de origem ou de clientes; tudo genérico; o caso real é citado como anonimizado. | Padrão comum a todos os repositórios do portfólio. | Não registradas. | Dossiê, Padrão comum e Projeto 1 | Vigente |
| DEC-011 | 29/11/2026 | O cursor de polling e o ID de evento SSE são o mesmo `change_seq` (sequência do Postgres atribuída a cada criação e alteração), com `version` por ticket para idempotência no cliente. | Um único inteiro monotônico serve ao polling (`since`) e ao `Last-Event-ID` nativo, sem depender de relógio. O dossiê não fixa o tipo do cursor. | `updated_at`, par `(updated_at, id)`, `version` por ticket, UUIDv7, `xmin`/snapshot, CDC por LSN, tabela de eventos (descartadas por colisão, relógio, escopo ou peso: ver ADR). | `docs/adr/0003-cursor-por-change-seq.md` | Vigente |
| DEC-012 | 29/11/2026 | Buffer de replay em memória no gateway, com piso de cobertura, `reset` fora da cobertura ou após lacuna de assinatura, sobreposição de replay e snapshot antes do stream. | Cumpre RF-003 sem tocar o banco na retomada (RN-006) e torna a lacuna do Pub/Sub explícita em vez de silenciosa. | Replay por consulta ao Postgres, buffer no Redis, Streams, sem replay, prova por contiguidade de IDs, piso por tempo. | `docs/adr/0004-buffer-de-replay-no-gateway.md` | Vigente |
| DEC-013 | 29/11/2026 | Metodologia do benchmark: queries contadas no banco (`pg_stat_statements`) com validação pela métrica da API; mesmo harness Node para os dois modos (k6 só gera escritas); repetições alternadas com mediana e intervalo; execuções inválidas explícitas (RN-008); relatório auto-descritivo. | Evidência independente da instrumentação, comparação simétrica e variabilidade declarada, em reforço à mitigação do RISK-01. | Contar só na aplicação, só `pg_stat_database`, k6 para tudo, clientes de navegador, eco no cliente, CPU por cAdvisor, execução única, valores absolutos, tracing. | `docs/adr/0005-metodologia-do-benchmark.md` | Vigente |
| DEC-014 | 29/11/2026 | `pg` direto com SQL à mão (uma instrução por operação) e migrador mínimo; monorepo com pnpm workspaces; Vitest; `openapi.yaml` escrito à mão. | A contagem de queries exige que cada operação emita uma instrução conhecida; menos camadas e dependências. | Drizzle, Kysely, Prisma, gerador a partir do OpenAPI, Express ou Koa, npm ou Yarn workspaces, Nx ou Turborepo, repositórios separados, Go. | `docs/adr/0006-pg-direto-sem-orm-e-monorepo-pnpm.md` | Vigente |
| DEC-015 | 29/11/2026 | Portas publicadas só em `127.0.0.1`, papéis de banco mínimos (`pve_app`, `pve_admin`, `pve_monitor`), sem segredos reais, CSP e limites de entrada; o socket do Docker só no perfil `bench`. | RNF-004: sem autenticação no escopo, a defesa é reduzir superfície e validar entrada. | Expor portas no host; usar um único papel de banco; coletar a CPU do relatório só por cAdvisor (dependente de ambiente, o que dispensaria o socket do Docker, mas tornaria o relatório menos portátil; ver ADR 0005). | `docs/05-seguranca-e-ameacas.md` | Vigente |
| DEC-016 | 29/11/2026 | Traces distribuídos fora da v0.1; correlação por `x-request-id` e histograma de lag da difusão; OpenTelemetry junto da multi-instância (v0.2). | Há um único serviço de aplicação; o histograma responde à mesma pergunta. | OpenTelemetry desde a v0.1. | `docs/06-observabilidade-e-operacao.md`, seção 5 | Vigente |
| DEC-017 | 29/11/2026 | Lógica de saída do benchmark em `scripts/bench.sh` (códigos 0, 2, 3, 4); `make bench` apenas o invoca. | O `make` devolve sempre 2 em falha de receita, o que apagaria a distinção entre pré-requisito ausente e veredito reprovado. | Implementar a lógica no Makefile. | `docs/03-design-detalhado.md`, seção 9.6; `docs/07`, seção 4 | Vigente |
| DEC-018 | 29/11/2026 | Plano de 3 dias com ordem de corte para 2 dias; a `v0.1.0` sai mesmo que RNF-001 ou RNF-002 reprovem, com o relatório honesto. | O objetivo é evidência, não aprovação; respeita a estimativa de 2 a 3 dias do dossiê. | Adiar a tag até aprovar os alvos. | `docs/08-roadmap-e-riscos.md` | Vigente |
| DEC-019 | 29/11/2026 | O cliente de eventos aplica jitter aleatório antes de recarregar o snapshot após `reset` e limita resets consecutivos. | Evitar que uma queda do Redis reproduza no banco a rajada de leituras do polling (T-15, RISK-11). | Recarregar imediatamente. | `docs/05`, T-15; `docs/03`, seções 6.2 e 8.2 | Vigente |
| DEC-020 | 30/11/2026 | Porta publicada do painel (`web`) muda de 8080 para 8090. | A porta 8080 da máquina de desenvolvimento já estava ocupada por outro projeto; o navegador chegava a ele e não ao laboratório. | Manter 8080 e exigir que o usuário libere a porta; 8081 e 8888 (livres no momento, sem vantagem). | Execução local; `infra/docker-compose.yml`, `Makefile`, `scripts/bench.sh` | Vigente |
| DEC-021 | 30/11/2026 | E2E-002 usa um proxy TCP de teste que corta os sockets, e não `context.setOffline`. | `setOffline` não derrubou a conexão SSE já aberta: o ticket criado durante a queda chegou ao navegador, e o teste passaria sem provar RF-003. | `context.setOffline` (reprovado empiricamente); `docker pause` da API (impede criar os tickets durante a queda). | Execução local; `docs/04` 4.4; `e2e/support/flakyProxy.ts` | Vigente (substitui a pendência de `docs/04` 4.4) |
| DEC-022 | 30/11/2026 | Repositório criado em `leonardomalves/polling-vs-events`, com visibilidade privada. | Não houve instrução de visibilidade; privado é reversível e público não. | Criar como público. | Execução local; `gh repo create` | Vigente |
| DEC-023 | 30/11/2026 | Dashboard de telemetria no front (`/telemetry`) lendo `/metrics` no navegador, séries no cliente, gráficos SVG próprios e limiares iguais aos de `alerts.yml`; a coleta fica fora do contador de requisições e do banco. | Ver tráfego, latência, erros e saturação sem depender do Prometheus e do Grafana, sem distorcer o experimento. | Iframe do Grafana; biblioteca de gráficos; endpoint agregado na API; consulta à API do Prometheus; métricas por SSE. | ADR 0007; US-006; pedido de 30/11/2026 | Vigente |
| DEC-024 | 30/11/2026 | Redesign do painel (US-007): `/comparacao` como página inicial, largura total, tudo na primeira dobra, KPIs refinados, telemetria em níveis; tokens com CSS Modules sem Tailwind nem Radix; Inter e IBM Plex Mono auto-hospedadas; ícones Lucide; assinatura "um sistema KREV" no rodapé; rótulo `kind` nas métricas da API. | Painel é a porta de entrada para avaliadores; CSP rígida; clareza da tese do projeto. | Tailwind e shadcn (como o marketplace); biblioteca de componentes pronta; fontes externas; manter o CSS atual. | ADR 0008; US-007; especialistas de UX, observabilidade e front-end; respostas do dono em 30/11/2026 | Vigente |

Nenhuma decisão foi substituída até esta data.

## 4. Pendências

Todas com responsável Léo, salvo indicação. Nenhuma bloqueia o início da implementação; AD-01 bloqueia a publicação da frase do caso real no README.

| ID | Pendência | Onde aparece | Bloqueia |
| --- | --- | --- | --- |
| AD-01 | A qual métrica o 99,9% do caso real se refere e em qual período. | README, `docs/01` | Publicação da frase no README |
| AD-02 | O k6 vigente suporta cliente SSE (nativo ou por extensão)? Reavaliar o uso do harness Node. | `docs/01`, ADR 0005 | Não |
| AD-03 | Fixar versões exatas de imagens (k6, cAdvisor, Grafana, Prometheus, exporters), versão do pnpm, rótulo `name` do cAdvisor e nomes de métricas dos exporters. | `docs/06`, `docs/07` | Dia 1 e Dia 3 do plano |
| AD-04 | Hardware de referência e data de início da implementação. | `docs/08`, README | Não |
| AD-05 | Resolvida em 30/11/2026: repositório `leonardomalves/polling-vs-events`, criado como privado. Falta decidir a visibilidade pública. | Léo | Esta documentação | Publicação do repositório |
| AD-06 | Print ou GIF do painel e do Grafana para o README. | README | Tag `v0.1.0` |
| AD-07 | Fórmula de memória do contêiner por versão de cgroup para o relatório. | `docs/03`, seção 9.2 | Não |
| AD-08 | Técnica de queda de rede no E2E-002 (`setOffline` ou proxy TCP de teste). | `docs/04`, seção 4.4 | Não |
| AD-09 | CSP final ajustado ao build do Vite (hashes ou nonces para estilos em linha). | `docs/05`, seção 4.1 | Não |
| AD-10 | Formato do SBOM, atestado de proveniência e ferramenta de verificação de licenças. | `docs/05`, seção 4.4 | Não |
| AD-11 | Exigir commits assinados na `main`? | `docs/05`, seção 7 | Não |
| AD-12 | Calibrar limiares de alerta e os limiares do CI (`BENCH_MIN_REDUCTION_PCT`, `BENCH_MAX_P95_MS`) com as primeiras execuções. | `docs/06`, seção 8; `docs/03`, seção 8.4; D-12 | Não |
| AD-13 | Harness em mais de um contêiner se `CLIENTS` > 10.000 for desejado. | `docs/06`, RB-07 | Não |
| AD-14 | Transformar o init de papéis em script que leia variáveis (v0.2). | `docs/07`, seção 6; D-06 | Não |
| AD-15 | Avaliar WebTransport como alternativa futura ao SSE. | ADR 0001 | Não |
| AD-16 | Reavaliar o migrador próprio quando houver mais de uma migração. | ADR 0006 | Não |

## 5. Divergências e lacunas

### 5.1 Divergências entre o dossiê e esta documentação

| # | Dossiê | Documentação | Tratamento |
| --- | --- | --- | --- |
| 1 | Estrutura do repositório lista dois ADRs (`0001-sse-vs-websocket`, `0002-pubsub-vs-streams`). | Seis ADRs (0003 a 0006 acrescentados). | O padrão comum exige mínimo de 2; os acréscimos são decisões reais do projeto. Nomes dos dois primeiros preservados. |
| 2 | Stack e estrutura citam k6 como gerador de carga ("cenários k6 + gerador de escrita"). | k6 gera as escritas; os clientes simulados (polling e SSE) rodam em harness Node; k6 de polling é validação cruzada opcional. | DEC-013 e ADR 0005; AD-02 registra a reavaliação. |
| 3 | RNF-002: "Verificação: k6 + timestamp no payload". | Verificação pelo harness com `ticket.updatedAt` (relógio único). | ADR 0005. A intenção (timestamp no payload) foi mantida. |
| 4 | "O banco só é lido no carregamento inicial" (modo B). | Também é lido após `reset` (recarga do snapshot). | RN-006 reescreve a regra; o `reset` é o custo declarado da lacuna do Pub/Sub. |
| 5 | Estrutura do repositório sem `.github/`, `e2e/` e `scripts/`. | Esses diretórios existem para CI, E2E e `bench.sh`. | Adições marcadas em `docs/07`. |
| 6 | "Como rodar (`docker compose up`)". | `make up` (e `docker compose --env-file .env -f infra/docker-compose.yml up -d --build --wait`), porque o compose fica em `infra/` e usa `.env`. | README documenta os dois caminhos. |
| 7 | `GET /tickets?since=` sem especificar o tipo do cursor nem o comportamento sem `since`. | `since` é `change_seq`; sem `since`, devolve o snapshot e o cursor. | ADR 0003 e RF-006. |
| 8 | Plano para amanhã com nove itens. | Plano de 3 dias com blocos e ordem de corte. | Mapeamento item a item em `docs/08`. |

### 5.2 Lacunas e limitações conhecidas (herdadas e assumidas)

- Nenhum benchmark foi executado; RNF-001 e RNF-002 não têm medição. O README mostra "a medir" e uma expectativa por fórmula, explicitamente rotulada como não medida.
- O 99,9% do caso real não tem métrica nem período definidos (AD-01).
- Perda de evento por escrita dupla (commit e publicação não atômicos) e lacuna de commit no cursor de polling são limitações conhecidas (RISK-05, D-03, D-08).
- A calibração dos limiares de CI e de alertas depende de medições ainda inexistentes (AD-12).
- Compatibilidade do benchmark em Windows e macOS (Docker Desktop) não foi verificada; a validação inicial é em Linux (RNF-008).
