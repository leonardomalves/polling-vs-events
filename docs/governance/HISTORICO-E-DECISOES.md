# Histórico e decisões: polling-vs-events

Memória de decisões do repositório. Consumir antes de propor ou mudar algo; alimentar no mesmo commit da mudança.
Regras: sem copiar segredos, endereços de produção ou dados pessoais; sem inventar motivo, data ou pessoa; onde a fonte não registra o motivo, a tabela diz isso.

Última atualização: 30/11/2026.

## 1. Resumo

`polling-vs-events` é um laboratório público: o mesmo painel de tickets em tempo real implementado duas vezes (polling no banco e Redis Pub/Sub + SSE), com benchmark reproduzível que
mostra quanto o banco deixa de sofrer ao trocar um modo pelo outro. Nasce de um caso real de produção, anonimizado e sem citar o sistema de origem. É o projeto 1 do portfólio de seis
repositórios open source (prioridade Must, esforço estimado de 2 a 3 dias, resultado real medido).

Estado em 30/11/2026: **v0.1.0 implementada, ainda não publicada**.

- **Entregue e com evidência:** os dois modos, API, gateway SSE com replay e `reset`, `make bench` e o relatório de referência (6 de 6 execuções válidas, redução de 96,1% das queries/s no banco, P95 de entrega de 45 ms no modo eventos); dashboard de telemetria, redesign do painel com comparação lado a lado, rótulo `kind`, carga de demonstração, teste de carga k6 em Docker e `compose.yaml` na raiz; 12 ADRs.
- **Verificado localmente em 30/11/2026:** 635 testes unitários, 76 de integração da API, 28 do bench, 10 de contrato, 10 do k6 e 110 E2E (108 do script `test` e 2 de `test:ops`, todos executados e verdes) (ver `04-estrategia-de-testes.md`, seção 2).
- **Pendente para publicar:** o CI do GitHub nunca rodou (conta com cobrança bloqueada), o registro de governança Framework 35 não foi feito, a visibilidade pública e o nome no npm estão por decidir, e a frase do 99,9% do caso real não foi definida.

Fonte dos requisitos originais: o dossiê "Projetos open source" (28/11/2026), seção do Projeto 1. A documentação o detalha, sem alterar seus requisitos e IDs, e acrescenta IDs novos onde indicado.

## 2. Linha do tempo

| Data | Evento | Fonte |
| --- | --- | --- |
| 28/11/2026 | Dossiê "Projetos open source, portfólio GitHub" escrito (autor: Leonardo Lima): visão geral, padrão comum, DoD transversal e a seção do Projeto 1 com problema, objetivo OBJ-01, stack, arquitetura dos modos A e B, escopo, RF-001 a RF-004, RNF-001 a RNF-003, US-001 e US-002 com critérios de aceite, estrutura do repositório, ADRs 0001 e 0002, riscos RISK-01 e RISK-02 e o plano para o dia seguinte. | Dossiê |
| 29/11/2026 | Criação da documentação de engenharia: README (inglês e português), docs 01 a 08, ADRs 0001 a 0006, este histórico, `CONTRIBUTING.md`, `CHANGELOG.md` e `LICENSE` (MIT, 2026, Leonardo Lima). Acréscimos de escopo documental: US-003, US-004, US-005; RF-005 a RF-011; RNF-004 a RNF-008; OBJ-02 e OBJ-03 (válidos só neste repositório); regras RN-001 a RN-008; riscos RISK-03 a RISK-12; dívidas D-01 a D-12. | `docs/01`, `docs/08` |
| 29/11/2026 | Implementação da v0.1.0 (commit `3cd437b`): monorepo pnpm, `@pve/api`, `@pve/web`, `@pve/bench`, `@pve/e2e`, infra em Compose, CI. Verificado localmente: lint, typecheck, build, 287 testes unitários, 72 de integração e a suíte E2E (E2E-001 a E2E-005 e operacionais; E2E-002 usa proxy TCP de teste, DEC-021). O registro Framework 35 não foi feito. | Corpo do commit `3cd437b` |
| 29/11/2026 | Repositório `leonardomalves/polling-vs-events` criado no GitHub como privado e placeholders de proprietário trocados pelo usuário do GitHub (commit `24c870b`). | DEC-022 |
| 30/11/2026 | Primeiro `make bench-ci` a frio: repetição de polling INVÁLIDA (RN-008: 94,9% das escritas emitidas), RNF-001 INCONCLUSIVE. Repetição com a stack aquecida: válida, redução de 90,6%. | `results/` (execuções locais) |
| 30/11/2026 | `make bench` completo (1.000 clientes, 20 escritas/s, 3 repetições por modo, todas válidas): redução de 96,1% das queries/s no banco, P95 de entrega de 41 ms no modo eventos, CPU da API de 88,4% contra 40,3% no polling. | `results/example-report.md` (versão anterior) |
| 30/11/2026 | Primeira tentativa de CI: a `main` foi enviada ao repositório privado, mas os jobs foram bloqueados por falha de pagamento ou limite de gastos da conta; nenhum workflow rodou até hoje (AD-18). | Anotação do job no GitHub Actions |
| 30/11/2026 | Dashboard de telemetria (`/telemetry`) implementado (commit `b21e311`; US-006, ADR 0007): placares e gráficos verificados no navegador (1440 e 375 px, temas claro e escuro), eixos corrigidos (rótulos repetidos e séries planas), 231 testes unitários do web e 13 E2E. | `apps/web`, `e2e/tests/telemetry.spec.ts` |
| 30/11/2026 | `make bench` completo repetido com o dashboard no ar (aba fechada durante a medição): 6 de 6 execuções válidas, redução de 96,1% (antes 96,1%), P95 de entrega de 45 ms no modo eventos (antes 41 ms; uma repetição isolada em 92 ms), CPU da API de 90,5% contra 42,4%. Leituras no banco no modo eventos subiram de 0,2 para 0,5 por segundo, causa não investigada. `results/example-report.md` regenerado: **é a referência vigente**. | `results/example-report.md` |
| 30/11/2026 | Redesign do painel (commit `9b8587c`; US-007, ADR 0008), após consulta a três especialistas (UX/UI, observabilidade, arquitetura de front-end) e decisões do dono: `/comparacao` como página inicial, telemetria reorganizada em níveis (de 21 placares para sete KPIs), base de UI (tokens, primitivas, padrões), orçamento de bundle, rótulo `kind` na API (RF-014, ADR 0012). Verificado com 596 testes unitários (API 111, bench 97, web 388), 67 E2E e 2 operacionais, contra as imagens reconstruídas. Bundle inicial de 106 kB gzip de JS e 5,4 kB de CSS. | `apps/web`, `apps/api`, `e2e` |
| 30/11/2026 | Carga de demonstração no painel (commit `6caaace`; US-008, ADR 0011): intensidades Leve, Normal e Alta e taxa personalizada de 1 a 100 escritas/s. Os E2E-008a e E2E-008b foram corrigidos para contar só o que a própria página envia, e não o cursor global da API (`04`, seção 9). Verificado localmente: lint, typecheck, 427 testes unitários do web e 77 E2E. | Corpo do commit `6caaace` |
| 30/11/2026 | Pedido de um laboratório de carga com k6 acionado pela tela, Docker acessível a qualquer pessoa, `.gitignore` e documentação diagramada para repositório público. A compilação de um k6 com a extensão de terceiros `xk6-sse` foi bloqueada pelo controle de permissões e **não foi feita**; o dono não a autorizou. A primeira redação do ADR 0009 propunha um serviço `loadlab` e uma tela `/carga`. | ADR 0009 |
| 30/11/2026 | **Decisão do dono: cancelar o serviço `loadlab` e a tela de carga** (um serviço que executa processos a pedido do navegador, mais uma tela a manter) e manter o k6 em Docker com script fixo, igual nos dois modos (DEC-026, DEC-028). Nenhum código do `loadlab` havia sido escrito. | ADR 0009 |
| 30/11/2026 | k6 em Docker e comando único `k6-compare` (commit `cf75ffd`; US-009, RF-016, RF-017, ADR 0009 e ADR 0010): `k6/scenarios/compare.js`, serviços `k6` e `k6-compare` no perfil `tools`, `compose.yaml` na raiz, 10 testes do k6. Verificado localmente: o comando rodando os dois modos contra a API real, a partir da raiz e sem `.env`, com 20 clientes, 2 escritas/s e 10 s; cargas grandes e hosts Linux não foram verificados. Quatro rodadas de fumaça em `results/k6/` (não versionado): redução entre 69,7% e 73,9% (expectativa teórica de 83,3%); uma rodada com o modo eventos inválido (18 de 20 clientes conectados). Resultados indicativos. | Corpo do commit `cf75ffd`; `results/k6/` |
| 30/11/2026 | `.gitignore` reorganizado por categoria (commit `531a948`). | Corpo do commit |
| 30/11/2026 | Revisão dos documentos de especificação e decisões: contagens reais de teste (869 automatizados, ver `04`), reescrita de US-009, RF-016 e dos ADRs 0009 e 0010, novos ADR 0011 e ADR 0012, ameaças T-17 a T-23, estado real da v0.1.0 e checklist de publicação, CHANGELOG, CONTRIBUTING e SECURITY. | Este commit |
| 30/11/2026 | Polimento de acabamento: textos de KPI e cabeçalhos que apareciam cortados passaram a caber inteiros, o aviso de honestidade de `/comparacao` ganhou linha própria, e o teste `textFit.spec.ts` (31 casos) impede a regressão. Capturas de `docs/img/` regeneradas. Suíte E2E em 108 testes no script `test` mais 2 de `test:ops`, estáveis em duas execuções seguidas. | `e2e/tests/textFit.spec.ts`, `docs/img/` |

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
| DEC-021 | 30/11/2026 | E2E-002 usa um proxy TCP de teste que corta os sockets, e não `context.setOffline`. | `setOffline` não derrubou a conexão SSE já aberta: o ticket criado durante a queda chegou ao navegador, e o teste passaria sem provar RF-003. | `context.setOffline` (reprovado empiricamente); `docker pause` da API (impede criar os tickets durante a queda). | Execução local; `docs/04` 5.4; `e2e/support/flakyProxy.ts` | Vigente (resolve AD-08) |
| DEC-022 | 29/11/2026 | Repositório criado em `leonardomalves/polling-vs-events`, com visibilidade privada. | Não houve instrução de visibilidade; privado é reversível e público não. | Criar como público. | Commit `24c870b`; `gh repo create` | Vigente (a visibilidade pública segue aberta, AD-17) |
| DEC-023 | 30/11/2026 | Dashboard de telemetria no front (`/telemetry`) lendo `/metrics` no navegador, séries no cliente, gráficos SVG próprios e limiares iguais aos de `alerts.yml`; a coleta fica fora do contador de requisições e do banco. | Ver tráfego, latência, erros e saturação sem depender do Prometheus e do Grafana, sem distorcer o experimento. | Iframe do Grafana; biblioteca de gráficos; endpoint agregado na API; consulta à API do Prometheus; métricas por SSE. | ADR 0007; US-006; pedido de 30/11/2026 | Vigente |
| DEC-024 | 30/11/2026 | Redesign do painel (US-007): `/comparacao` como página inicial, largura total, tudo na primeira dobra, KPIs refinados, telemetria em níveis; tokens com CSS Modules sem Tailwind nem Radix; Inter e IBM Plex Mono auto-hospedadas; ícones Lucide; assinatura "um sistema KREV" no rodapé; rótulo `kind` nas métricas da API (detalhado na DEC-030). | Painel é a porta de entrada para avaliadores; CSP rígida; clareza da tese do projeto. | Tailwind e shadcn (como o marketplace); biblioteca de componentes pronta; fontes externas; manter o CSS atual. | ADR 0008; US-007; especialistas de UX, observabilidade e front-end; respostas do dono em 30/11/2026 | Vigente |
| DEC-025 | 30/11/2026 | Carga de demonstração iniciada pelo usuário no painel (US-008): escritas reais, no máximo 15 por segundo por 60 s, mistura de 70% POST e 30% PATCH, requisições fora dos contadores dos painéis, nunca iniciada sozinha. | A telemetria aberta a frio parece vazia para quem avalia; o `make bench` é o caminho oficial de medição, mas não é imediato. | Iniciar carga automaticamente ao abrir (descartada: ação não solicitada e distorce a comparação); dados fictícios no cliente (descartada: números inventados); só documentar o `make bench`. | US-008; pedido de 30/11/2026 | **Substituída pela DEC-029** (o teto de 15/s passa a 100/s com taxa personalizada; o resto permanece) |
| DEC-026 | 30/11/2026 | **Cancelar o serviço `loadlab` e a tela `/carga`** e manter o k6 em linha de comando. A proposta inicial era um serviço (Node + Fastify + k6) acionado por uma tela, com API de execução, progresso por SSE e proxy pelo nginx. | O dono decidiu que um serviço que executa processos a pedido do navegador, mais uma tela a manter, não compensa para um laboratório cujo valor está em ser pequeno e seguro; o k6 em CLI entrega a mesma comparação com menos superfície. Nenhum código do `loadlab` havia sido escrito. | Manter o `loadlab` (descartada: serviço e tela novos, validação de origem e de faixas, execução de processo a pedido de um cliente HTTP, mais testes e mais risco); gerar toda a carga no navegador (descartada: não executa o k6 nem mede com o mesmo script); disparar o `bench` pela tela (descartada: exigiria socket do Docker e papel administrativo do banco e apaga dados); k6 com `xk6-sse` (descartada por ora: compilar código de terceiros, não autorizado). | ADR 0009; decisão do dono em 30/11/2026 | Vigente (substitui a proposta inicial do `loadlab`, nunca implementada) |
| DEC-027 | 30/11/2026 | `compose.yaml` na raiz com `include` do `infra/docker-compose.yml`, mesmo nome de projeto, sem `.env` obrigatório; só Docker necessário; `.gitignore` por categoria. | O projeto é público e precisa subir com um comando em qualquer sistema. | Exigir `make`; script de instalação; manter `-f infra/docker-compose.yml`; mover tudo para a raiz; imagens em registro. | ADR 0010; US-009-CA-06; commits `cf75ffd` e `531a948` | Vigente |
| DEC-028 | 30/11/2026 | Teste de carga k6 de script fixo (`k6/scenarios/compare.js`), o mesmo nos dois modos e só com parâmetros quantitativos em faixas seguras; serviços `k6` e `k6-compare` no perfil `tools`, com contêiner somente leitura, sem capacidades e sem novos privilégios; medição por deltas de `/metrics`; entrega medida só no polling (no modo eventos, `n/d`); rodadas alternadas; resultado sempre rotulado como indicativo; a referência segue sendo o `make bench`. | Dar a qualquer pessoa, só com Docker, a comparação dos dois modos com o mesmo script, sem privilégio e sem inventar número. | Serviço `loadlab` (DEC-026); `xk6-sse` (não autorizado); k6 no host; rodar os dois modos ao mesmo tempo; script editável pelo usuário; medir pela API do Prometheus. | ADR 0009; US-009; RF-016; `k6/README.md` | Vigente |
| DEC-029 | 30/11/2026 | Carga de demonstração com intensidades Leve (2/s), Normal (5/s) e Alta (15/s) e taxa personalizada de 1 a 100 escritas/s, 60 s no máximo, no máximo 8 requisições em voo, três erros param, aba oculta para; limite só no cliente. | Quem avalia quer testar além do teto de 15/s; os guarda-corpos de duração, voo e erros seguem protegendo o laboratório. | Manter o teto de 15/s sem taxa personalizada; carga no servidor (endpoint na API); serviço de carga (DEC-026). | ADR 0011; US-008; commit `6caaace` | Vigente (substitui a DEC-025) |
| DEC-030 | 30/11/2026 | Rótulo `kind` com lista fechada (`snapshot`, `poll`, `resync`, `write`, `other`) em `db_queries_total`, `http_requests_total` e `http_request_duration_seconds`, derivado no servidor; cabeçalho opcional `x-pve-kind: resync` em `GET /tickets?since=`, único valor aceito do cliente; `resync` só em HTTP. | Medir o custo por tipo de requisição no servidor sem inferir, com cardinalidade limitada. | Rótulo `mode` declarado pelo cliente; aceitar qualquer valor do cabeçalho; distinguir só por rota; query string no rótulo; rotas separadas; métrica nova; `resync` também no banco; traços (OpenTelemetry). | ADR 0012; RF-014; commit `9b8587c` | Vigente |
| DEC-031 | 30/11/2026 | Os testes E2E julgam o efeito da própria página (requisições que ela envia e tickets que ela cria), não o estado global compartilhado da API (cursor, totais). | Os E2E-008a e E2E-008b falhavam por o cursor global ser movido por outro escritor (outra execução, outra aba), sem que a página tivesse feito algo. | Aumentar a espera (esconde a dependência); isolar a API por teste (custo alto no Compose); desligar o teste (proibido sem issue). | `docs/04` seção 9; commit `6caaace` | Vigente |

Substituições até esta data: a DEC-025 (teto de 15 escritas/s) foi substituída pela DEC-029; a proposta inicial do `loadlab` (primeira redação da DEC-026 e do ADR 0009, ambas de 30/11/2026) foi cancelada antes de qualquer código, e a DEC-026 passou a registrar o cancelamento. Nenhum dos ADRs 0001 a 0012 foi marcado como "Substituída por".

```mermaid
flowchart LR
  D23["DEC-023 telemetria no cliente"] --> D24["DEC-024 redesign do painel"]
  D24 --> D30["DEC-030 rótulo kind"]
  D25["DEC-025 carga de demonstração (15/s)"] -->|substituída| D29["DEC-029 carga de demonstração (até 100/s)"]
  P["Proposta loadlab (nunca implementada)"] -->|cancelada| D26["DEC-026 cancelar loadlab"]
  D26 --> D28["DEC-028 k6 compare em Docker"]
  D30 --> D28
  D27["DEC-027 compose na raiz"] --> D28
  D29 --> D31["DEC-031 E2E contam só o que a página envia"]
```

## 4. Pendências

Todas com responsável Léo, salvo indicação. Nenhuma bloqueia o desenvolvimento; as marcadas como bloqueio condicionam a publicação da `v0.1.0`.

| ID | Pendência | Situação em 30/11/2026 | Onde aparece | Bloqueia |
| --- | --- | --- | --- | --- |
| AD-01 | A qual métrica o 99,9% do caso real se refere e em qual período. | Aberta | README, `docs/01` | Publicação da frase no README |
| AD-02 | Compilar o k6 com `xk6-sse` para medir a entrega por evento no modo eventos dentro do k6. | Aberta: não autorizado pelo dono; enquanto isso, `n/d` no k6 | `docs/01`, ADR 0009, ADR 0005 | Não |
| AD-03 | Fixar versões exatas de imagens (k6, cAdvisor, Grafana, Prometheus, exporters) e versão do pnpm. | Resolvida em 30/11/2026 (tags fixas no compose; k6 em `K6_VERSION`; pnpm em `packageManager`). O rótulo `name` do cAdvisor e os nomes de métricas dos exporters não foram reverificados nesta revisão | `docs/06`, `docs/07` | Não |
| AD-04 | Hardware de referência e data de início da implementação. | Resolvida: hardware no `results/example-report.md`; início em 29/11/2026 | `docs/08`, README | Não |
| AD-05 | Repositório do projeto. | Resolvida em 30/11/2026: `leonardomalves/polling-vs-events`, privado. A visibilidade pública é a AD-17 | Léo | Não |
| AD-06 | Print ou GIF do painel e do Grafana para o README. | Parcial: capturas em `docs/img/` (geradas por `pnpm --filter @pve/e2e run screenshots`); GIF não feito | README | Tag `v0.1.0` (README) |
| AD-07 | Fórmula de memória do contêiner por versão de cgroup para o relatório. | Aberta | `docs/03`, seção 9.2 | Não |
| AD-08 | Técnica de queda de rede no E2E-002. | Resolvida (DEC-021: proxy TCP de teste) | `docs/04`, seção 5.4 | Não |
| AD-09 | CSP final ajustado ao build do Vite. | Resolvida: CSP sem `unsafe-inline`, build com CSS e JavaScript externos, verificada por E2E-A11Y | `docs/05`, seção 4.1 | Não |
| AD-10 | Formato do SBOM, atestado de proveniência e ferramenta de verificação de licenças. | Aberta; Trivy e SBOM nem estão nos workflows (D-17) | `docs/05`, seção 4.4 | Não |
| AD-11 | Exigir commits assinados na `main`? | Aberta | `docs/05`, seção 7 | Não |
| AD-12 | Calibrar limiares de alerta e os limiares do CI (`BENCH_MIN_REDUCTION_PCT`, `BENCH_MAX_P95_MS`) com as primeiras execuções. | Aberta (o CI nunca rodou) | `docs/06`, seção 8; `docs/03`, seção 8.4; D-12 | Não |
| AD-13 | Harness em mais de um contêiner se `CLIENTS` > 10.000 for desejado. | Aberta | `docs/06`, RB-07 | Não |
| AD-14 | Transformar o init de papéis em script que leia variáveis (v0.2). | Aberta | `docs/07`, seção 6; D-06 | Não |
| AD-15 | Avaliar WebTransport como alternativa futura ao SSE. | Aberta | ADR 0001 | Não |
| AD-16 | Reavaliar o migrador próprio quando houver mais de uma migração. | Aberta | ADR 0006 | Não |
| AD-17 | Visibilidade pública do repositório e nome no npm, se houver. | Aberta | `docs/08` (checklist) | Publicação |
| AD-18 | O CI do GitHub nunca rodou: jobs bloqueados por falha de pagamento ou limite de gastos da conta. | Aberta | `docs/04` seção 8, `docs/08` (RISK-13) | Badges, evidência de CI e a tag |
| AD-19 | Registro de governança Framework 35 da entrega. | Aberta (não feito) | `docs/08` (checklist) | Tag `v0.1.0` |

## 5. Divergências e lacunas

### 5.1 Divergências entre o dossiê e esta documentação

| # | Dossiê | Documentação | Tratamento |
| --- | --- | --- | --- |
| 1 | Estrutura do repositório lista dois ADRs (`0001-sse-vs-websocket`, `0002-pubsub-vs-streams`). | Doze ADRs (0003 a 0012 acrescentados). | O padrão comum exige mínimo de 2; os acréscimos são decisões reais do projeto. Nomes dos dois primeiros preservados. |
| 2 | Stack e estrutura citam k6 como gerador de carga ("cenários k6 + gerador de escrita"). | k6 gera as escritas do bench; os clientes simulados (polling e SSE) rodam em harness Node. Além disso, o k6 agora é um teste de carga indicativo próprio (`k6-compare`). | DEC-013, DEC-028 e ADR 0005; AD-02 registra a reavaliação com `xk6-sse`. |
| 3 | RNF-002: "Verificação: k6 + timestamp no payload". | Verificação pelo harness com `ticket.updatedAt` (relógio único). | ADR 0005. A intenção (timestamp no payload) foi mantida. |
| 4 | "O banco só é lido no carregamento inicial" (modo B). | Também é lido após `reset` (recarga do snapshot). | RN-006 reescreve a regra; o `reset` é o custo declarado da lacuna do Pub/Sub. |
| 5 | Estrutura do repositório sem `.github/`, `e2e/`, `scripts/` e `k6/`. | Esses diretórios existem para CI, E2E, `bench.sh` e o teste de carga. | Adições a refletir em `docs/07`. |
| 6 | "Como rodar (`docker compose up`)". | Hoje é literal: `docker compose up -d --build --wait` na raiz, sem `make` e sem `.env` (DEC-027). O `make up` continua como atalho. | Divergência resolvida em 30/11/2026. |
| 7 | `GET /tickets?since=` sem especificar o tipo do cursor nem o comportamento sem `since`. | `since` é `change_seq`; sem `since`, devolve o snapshot e o cursor. | ADR 0003 e RF-006. |
| 8 | Plano para amanhã com nove itens. | Plano de 3 dias com blocos e ordem de corte. | Mapeamento item a item em `docs/08`. |

### 5.2 Divergências internas corrigidas em 30/11/2026

| # | O que estava escrito | O que é verdade | Correção |
| --- | --- | --- | --- |
| 9 | US-009 e RF-016 descreviam o serviço `loadlab` e a tela `/carga`, com critérios de runner, porta e origem. | O `loadlab` foi cancelado (DEC-026); a história é `k6-compare` em Docker. | Reescritos em `docs/01`; ADR 0009 reescrito. |
| 10 | RF-015 e DEC-025 fixavam o teto de 15 escritas/s. | A carga tem intensidades de 2, 5 e 15/s e taxa personalizada de 1 a 100/s. | DEC-029 e ADR 0011. |
| 11 | `docs/01` e `docs/04` usavam IDs UT-100 a UT-110, IT-016 a IT-020 e E2E-009 para o `loadlab`; E2E-006 para a telemetria; IT-015 para o teste opcional de escrita dupla. | Os IDs reais do código: K6-001 a K6-010, E2E-TEL-001 a E2E-TEL-008, E2E-007a a E2E-008g; IT-015 é o teste do rótulo `kind`. O teste de escrita dupla passa a IT-016 (planejado). | `docs/01`, `docs/04` e `docs/08`. |
| 12 | `docs/01` descrevia 21 placares na telemetria (US-006-CA-01). | Sete KPIs, fluxo do evento e gráficos, após o redesign (ADR 0008). | US-006 reescrita. |
| 13 | `docs/04` e `docs/05` descreviam Trivy e SBOM no job `security` e no release. | O `ci.yml` só roda `pnpm audit` e gitleaks; o `release.yml` não gera SBOM. | Marcados como planejados (ST-008, D-17). |
| 14 | `docs/04` descrevia CH-001 a CH-003 só como execução contra a stack real. | Há também `chaos.test.ts`, que testa a lógica de observação e avaliação contra uma API simulada (8 testes, no job de integração); a execução real é `make chaos`, manual e não registrada. | `docs/04` seção 5.7. |
| 15 | `docs/01` previa matriz de SO no CI para RNF-008. | Não há matriz de SO; a execução foi validada só em Windows com Docker Desktop. | RNF-008 reescrito. |

### 5.3 Lacunas e limitações conhecidas (herdadas e assumidas)

- O 99,9% do caso real não tem métrica nem período definidos (AD-01).
- Perda de evento por escrita dupla (commit e publicação não atômicos) e lacuna de commit no cursor de polling são limitações conhecidas (RISK-05, D-03, D-08).
- A calibração dos limiares de CI e de alertas depende de execuções do CI que ainda não aconteceram (AD-12).
- Compatibilidade do benchmark em Linux e macOS não foi verificada; a validação é em Windows com Docker Desktop (WSL2) (RNF-008). O k6 em hosts Linux e cargas grandes também não foram verificados (corpo do commit `cf75ffd`).
- O k6 em Docker não mede a entrega por evento no modo eventos (AD-02, D-16); o número da tabela do k6 é de uma repetição e indicativo.
- O LT-003 (`CLIENTS=5000`) não foi executado nem registrado.
- Não há job de CI para os testes do k6 (D-13) nem para o Compose da raiz sem `make` e sem `.env` (D-14).
- O registro de governança Framework 35 da entrega não foi feito (AD-19).
- Os 108 E2E do script `test` e os 2 de `test:ops` foram executados e passaram em 30/11/2026 (local, Windows, Docker Desktop); a execução no CI do GitHub e a reexecução final antes da `v0.1.0` seguem pendentes (AD-18).
