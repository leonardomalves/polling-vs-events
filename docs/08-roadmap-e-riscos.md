# 08. Roadmap e riscos

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Esforço de referência do dossiê: **2 a 3 dias**, prioridade Must, primeiro dos três repositórios fixados no perfil.
Este documento diz o que está entregue (com evidência), o que falta para publicar e o que vem depois.

## 1. Marcos

```mermaid
flowchart LR
  subgraph v01["v0.1.0 (implementada; publicação pendente)"]
    A["Laboratório, bench e referência<br/>29 e 30/11/2026"] --> B["Telemetria, redesign, carga de demonstração<br/>US-006 a US-008"]
    B --> C["k6 em Docker e Compose na raiz<br/>US-009, RF-017"]
    C --> D{"Publicar?"}
  end
  D -- "CI verde, 99,9% resolvido,<br/>visibilidade decidida" --> P["Tag v0.1.0 e repositório público"]
  P --> V02["v0.2<br/>confiabilidade e escala"]
  V02 --> V10["v1.0<br/>contrato estável"]
```

### v0.1.0: laboratório completo e medido

Conteúdo entregue em 29 e 30/11/2026 (commits `3cd437b` a `531a948`):

- Os dois modos do painel, API de tickets, gateway SSE com replay e `reset`, harness de carga, `make bench` com relatório, Grafana provisionado, CI com bench reduzido, README e ADRs 0001 a 0006.
- Dashboard de telemetria em `/telemetry` (US-006, ADR 0007), redesign do painel com `/comparacao` como página inicial (US-007, ADR 0008), rótulo `kind` nas métricas (RF-014, ADR 0012) e carga de demonstração no navegador (US-008, ADR 0011).
- Teste de carga k6 de script fixo, igual nos dois modos, em Docker (`k6`, `k6-compare`; US-009, ADR 0009) e `compose.yaml` na raiz (RF-017, ADR 0010).

**Critérios de saída** e o estado de cada um em 30/11/2026:

| # | Critério | Estado | Evidência ou o que falta |
| --- | --- | --- | --- |
| 1 | Clona e sobe com um comando em máquina limpa em menos de 5 minutos | Parcial | O comando existe (`docker compose up -d --build --wait`) e a configuração da raiz valida sem `.env` (`docker compose config --quiet`). **O tempo de subida não foi medido** (RNF-007, `[A DEFINIR: Léo]`) |
| 2 | US-001 e US-002 validadas contra todos os critérios de aceite | Parcial | Tabela de `04`, seção 6.5: todos os critérios têm teste, exceto US-001-CA-03 (`CLIENTS=5000`, LT-003), que não foi executado |
| 3 | `make bench` gera `results/report.md` com parâmetros, hardware e vereditos de RNF-001 e RNF-002 | **Feito** | `results/example-report.md` versionado: 6 de 6 execuções válidas, redução de 96,1% (RNF-001 PASS), P95 de entrega de 45 ms no modo eventos (RNF-002 PASS), em Intel i7-10700F, Docker Desktop (WSL2) |
| 4 | CI verde na `main` com os nove jobs; cobertura do domínio ≥ 70% | **Bloqueado** (cobertura: feita) | Cobertura local: API 93,67%, web 98,96%, bench 100% de instruções. O CI do GitHub **nunca rodou**: os jobs foram bloqueados por falha de pagamento ou limite de gastos da conta (AD-18) |
| 5 | README com diagrama e print do resultado; seção "a medir" substituída por números do relatório | Em andamento | Capturas de tela geradas em `docs/img/`; o README é atualizado à parte. Conferir antes do release |
| 6 | ≥ 2 ADRs (entregues 13) e `HISTORICO-E-DECISOES.md` atualizado | **Feito** | `docs/adr/` (0001 a 0013) e `docs/governance/` |
| 7 | Frase do caso real de produção confirmada (AD-01) ou removida | **Pendente** | AD-01 aberta: a métrica e o período do 99,9% não foram definidos. Sem resposta, a frase sai do README |
| 8 | Tag `v0.1.0` publicada e repositório fixado no perfil | **Pendente** | O repositório está privado (AD-17) e o CI nunca rodou (AD-18) |

Se RNF-001 ou RNF-002 reprovarem, a `v0.1.0` **ainda sai** com o relatório honesto, e a investigação vira issue; o objetivo é evidência, não aprovação. (Não é o caso: ambos passaram na referência.)

#### Checklist de publicação pública

Ordem sugerida. Nada aqui foi marcado como feito sem evidência.

| # | Item | Estado | Observação |
| --- | --- | --- | --- |
| 1 | Resolver o bloqueio de cobrança da conta do GitHub e executar o CI (AD-18) | Pendente | Sem isso não há badge verde nem evidência de CI para RNF-003 e RNF-006 |
| 2 | CI verde na `main`: `lint`, `typecheck`, `unit`, `integration`, `contract`, `build`, `e2e`, `bench-ci`, `security` | Pendente | Reexecutar também o CodeQL; avaliar a calibração dos limiares de `bench-ci` (D-12) |
| 3 | Reexecutar o `pnpm --filter @pve/e2e run test` completo (130 testes) e o `test:ops` (2) contra a stack e guardar a saída | Pendente | Último registro: 130 E2E verdes (duas execuções seguidas) e 2 de `test:ops` verdes, em 30/11/2026 (local); falta a execução no CI do GitHub (AD-18) |
| 4 | Rodar o gitleaks no histórico completo (ST-007) | Pendente | Não executado localmente |
| 5 | Confirmar ou retirar a frase do 99,9% do caso real (AD-01) | Pendente | `[A DEFINIR: Léo]` |
| 6 | README em inglês e em português com capturas de tela de `docs/img/`, diagrama e números do `results/example-report.md` | Em andamento | Fora deste documento; conferir que os números do README batem com o relatório de referência |
| 7 | Medir o tempo de subida em máquina limpa e registrar (RNF-007) | Pendente | `[A DEFINIR: Léo]` |
| 8 | Badges de CI, cobertura e licença no README | Pendente | **Só quando o CI estiver verde**; badge vermelho ou "unknown" prejudica a primeira impressão |
| 9 | Decidir a visibilidade pública e o nome no npm, se houver (AD-17) | Pendente | `[A DEFINIR: Léo]`. Os pacotes do monorepo são privados (`private: true`); não há publicação no npm prevista |
| 10 | Habilitar *Private vulnerability reporting* e definir o contato do `SECURITY.md` | Pendente | `[A DEFINIR: Léo]` |
| 11 | Mover o conteúdo de `Unreleased` do `CHANGELOG.md` para `[0.1.0]` com a data do release | Pendente | O `release.yml` extrai as notas da seção da versão da tag (`scripts/release-notes.mjs`) |
| 12 | Registro de governança Framework 35 da entrega (AD-19) | Pendente | Não feito |
| 13 | Criar a tag `v0.1.0` e o release; fixar o repositório no perfil | Pendente | Depende dos itens 1 a 11 |
| 14 | Anexar `results/report.md` e `results/report.json` do release à tag | Pendente | Ver `04`, seção 10 |

### v0.2: confiabilidade e escala horizontal

| Item | Tamanho | Motivo |
| --- | --- | --- |
| Duas instâncias da API atrás de proxy (compose com `deploy.replicas` ou serviços nomeados) e teste de reconexão entre instâncias | G | Provar que IDs globais de evento mantêm o replay correto; item de roadmap do dossiê |
| Outbox transacional para publicação (fecha D-03) | M | Elimina a perda por escrita dupla; reaproveita o padrão do projeto irmão de mensageria |
| `Idempotency-Key` em `POST /tickets` | P | Retry seguro do escritor |
| `nightly.yml`: `CLIENTS=5000`, bench completo informativo e caos | M | LT-003 e CH-001 a CH-003 automáticos |
| Colocar `node --test k6/test` e um job de fumaça do k6 e do Compose da raiz no CI (fecha D-13 e D-14) | P | Os 14 testes do k6 e o "sobe sem `make` e sem `.env`" hoje não têm portão |
| Marcar nos testes os IDs de catálogo que ainda não estão no código (fecha D-15) | P | Rastreabilidade por `grep` |
| Trivy e SBOM no CI e no release (ST-008, D-17) | P | Previstos em `05`, ainda não implementados |
| Traces OpenTelemetry (spans de escrita, publicação, difusão) | M | Caminho passa a cruzar processos |
| Alertmanager local para demonstrar roteamento | P | Fecha D-05 |
| Atestado de proveniência, Actions fixadas por SHA, imagens por digest | P | Endurecimento da cadeia (T-13) |
| Limite de taxa por cliente (`@fastify/rate-limit`) | P | T-11, T-17 e T-20: transforma os guarda-corpos do k6 e do painel em controle da API |
| Comando Compose para o bench sem `make` | P | Hoje o `make bench` é o caminho principal; o README descreve a alternativa manual |
| Entrega por evento medida no k6 com `xk6-sse` | M | **Só com autorização do dono** (AD-02); hoje "n/d" |
| Dashboard Grafana por `kind` | P | O dashboard provisionado ainda não usa o rótulo (ADR 0012) |
| Init de papéis por script lendo variáveis | P | D-06 |

**Critérios de saída**: dois gateways sob carga com replay correto após trocar de instância (teste novo); CH-001 a CH-003 verdes no noturno por 7 dias seguidos; perda por escrita dupla provada zero em teste (IT-016).

### v1.0: contrato estável e replay durável opcional

| Item | Tamanho |
| --- | --- |
| Backend de replay opcional com Redis Streams (`REPLAY_BACKEND=memory\|streams`) via interface `ReplayStore`; ADR novo que complementa o 0002 e relativiza o 0004 | G |
| Contrato de API (`openapi.yaml`) e catálogo de métricas (inclusive o rótulo `kind`) congelados (SemVer 1.0) | P |
| Histórico e tendência de relatórios (JSON por release, gráfico no README) | M |
| Modo C (long polling) como terceiro ponto de comparação, se ainda for pedido | M |
| Revisão de segurança completa (STRIDE de `05` revisitado) | P |
| Documentação de adoção: guia "quando trocar polling por eventos" com os limites medidos | P |

**Critérios de saída**: nenhuma dívida D-01 a D-05 aberta; relatórios publicados para pelo menos três máquinas distintas; guia de adoção revisado.

## 2. Plano de entrega por dia (v0.1.0): plano original e resultado

O dossiê estima **2 a 3 dias**. O plano abaixo usou 3 dias de cerca de 8 horas e definiu **ordem de corte** para caber em 2. Foi executado em 29 e 30/11/2026 (primeiro commit funcional em 29/11/2026); as extensões US-006 a US-009 foram acrescentadas em 30/11/2026, fora do plano original. O checklist "plano para amanhã" do dossiê está mapeado item a item.

Data de início: 29/11/2026 (AD-04, resolvida). Dia 1 = primeiro dia de implementação.

### Dia 1: base e modo polling

| Bloco | Entrega | Item do dossiê | Verificação |
| --- | --- | --- | --- |
| 1 (1,5 h) | Repositório com MIT, `.editorconfig`, Conventional Commits (commitlint), pnpm workspace, CI com `lint` e `typecheck` rodando | "Criar o repo... CI vazio rodando" | CI verde |
| 2 (1,5 h) | Compose: Postgres (com `pg_stat_statements`), Redis, Prometheus, Grafana; init de papéis; `make up` com `--wait` | "Subir o compose" | `make up` saudável |
| 3 (3 h) | API: config, migração `0001_init.sql`, repositório, `POST /tickets`, `PATCH`, `GET /tickets` (snapshot e `since`), `/healthz`, `/readyz`, `/metrics`, `problem+json`; testes UT-030, UT-040, UT-041, UT-020, IT-001 (sem publicação), IT-002 a IT-004, IT-012 | "API com POST /tickets e GET /tickets?since=" | Testes verdes |
| 2 (2 h) | Front: roteador, `/polling`, `ticketStore`, `pollingInterval`, contador de requisições, botão de novo ticket; UT-050 a UT-053 | "Front com as rotas /polling e /events" (parte 1) | Painel funcional em `/polling` |

Saída do dia: modo A completo e testado; stack sobe com um comando.

### Dia 2: modo eventos

| Bloco | Entrega | Item do dossiê | Verificação |
| --- | --- | --- | --- |
| 1 (3 h) | Domínio de eventos: `ReplayBuffer`, `sseFrame`, `cursor`; testes UT-001 a UT-012, PT-001, PT-002 | "Publicação... e gateway SSE com Last-Event-ID" | Cobertura do domínio ≥ 70% |
| 2 (3 h) | Publisher, subscriber, gateway, rota `/stream`, métricas SSE, limites; IT-005 a IT-011, IT-013, IT-014, CT-001 a CT-004 | idem | Testes de integração verdes |
| 3 (1,5 h) | Front `/events`: snapshot, EventSource, `reset` com jitter, `ConnectionStatus`; E2E-001, E2E-003 | "Front com as rotas /polling e /events" (parte 2) | E2E verde |
| 4 (0,5 h) | ADRs 0001 e 0002 revisados contra o que foi construído | "ADRs 0001 e 0002" | Revisão |

Saída do dia: modo B completo; US-002-CA-01 a CA-04 com teste; `reset` e replay provados.

### Dia 3: benchmark, observabilidade e entrega

| Bloco | Entrega | Item do dossiê | Verificação |
| --- | --- | --- | --- |
| 1 (3 h) | `bench/`: Dockerfile, `k6/writer.js`, harness de polling e SSE, samplers, orquestrador, relatório; UT-060 a UT-063; `scripts/bench.sh` | "Cenário k6 e make bench gerando results/report.md" | `make bench-ci` gera o relatório |
| 2 (1,5 h) | Dashboard Grafana provisionado, regras de alerta, OT-001 a OT-003 | (RF-007) | Painel mostra a troca de modo ao vivo |
| 3 (1 h) | CI completo: `integration`, `contract`, `e2e`, `bench-ci`, `security` | "CI ... lint, typecheck, testes, build" | Nove jobs verdes (**não verificado: o CI nunca rodou**) |
| 4 (1,5 h) | `make bench` completo; `results/example-report.md`; README com diagrama, tabela de resultados e contexto do caso real; ADRs 0003 a 0006; histórico de decisões | "README com diagrama, tabela de resultados e o contexto real..." | Revisão do README |
| 5 (1 h) | Validar US-001 e US-002 contra todos os critérios; CHANGELOG; tag `v0.1.0`; fixar o repositório | "Validar US-001 e US-002... publicar v0.1.0" | Critérios de saída 1 a 8 (ver o estado na seção 1) |

### Ordem de corte (se o tempo apertar para 2 dias)

Remover nesta ordem, sem comprometer OBJ-01: (1) cAdvisor e painéis de CPU do Grafana (o relatório já usa o Docker Engine); (2) `bench/k6/polling-clients.js` e `make bench-crosscheck`;
(3) `make chaos` (CH-001 a CH-003 viram verificação manual documentada); (4) E2E-002 (rede cai) e `flakyProxy`; (5) SBOM e CodeQL (ficam para v0.2); (6) `BENCH_REPEATS` > 1 no perfil completo.
**Não cortar**: relatório com hardware e parâmetros, validação RN-008, ReplayBuffer com piso, testes de integração do SSE, ADRs.
Na prática, nada foi cortado do plano; o item (5) coincide com o que ficou de fora do CI (SBOM e Trivy ainda não implementados, D-17).

## 3. Registro de riscos

Escala: probabilidade e impacto em Alta (A), Média (M), Baixa (B). Responsável de todos: Léo.

| ID | Risco | Prob. | Impacto | Mitigação | Gatilho |
| --- | --- | --- | --- | --- | --- |
| RISK-01 | Benchmark local varia muito entre máquinas (dossiê) | A | M | Publicar hardware e parâmetros; comparar razões, não valores absolutos; repetições alternadas com mediana e intervalo; validade RN-008 | Intervalo min-máx da redução maior que 10 pontos percentuais entre repetições |
| RISK-02 | Pub/Sub perde evento com cliente desconectado (dossiê) | A | M | Buffer de replay por `Last-Event-ID` (RF-003), piso de cobertura, `reset` e ADR 0004 que explica o limite | `sse_replay_requests_total{result="reset"}` alto em operação normal |
| RISK-03 | O harness de clientes compete por CPU com o sistema medido e distorce o resultado | M | A | Harness em contêiner próprio; CPU do `pve-bench` medida e usada na validade (> 85% invalida); `SSE_HARNESS_WORKERS` configurável; aviso no relatório | CPU do `pve-bench` acima de 85% ou queda de clientes conectados |
| RISK-04 | Descritores de arquivo e portas efêmeras esgotam com `CLIENTS` alto (5.000) | M | M | `ulimits.nofile` 65.536 em API e bench; runbook RB-07; `CLIENTS` máximo documentado por máquina | `EMFILE` ou `EADDRNOTAVAIL` nos logs |
| RISK-05 | Escrita dupla (commit e publicação não atômicos) perde evento sem que o `reset` o detecte | M | M | Limitação declarada; métrica de erro de publicação; ressincronização opcional (`VITE_EVENTS_RESYNC_SECONDS`); outbox na v0.2 | `events_published_total{result="error"}` > 0 com Redis saudável |
| RISK-06 | Ferramentas de terceiros mudam (nomes de métrica do cAdvisor e exporters, formato do k6, caminho do binário) e quebram bench ou dashboards | M | M | Versões fixadas; Dependabot em PR separado; OT-001 e OT-002 no CI; relatório do bench depende só de `pg_stat_statements`, Docker Engine e métricas próprias | Falha de OT-001, OT-002 ou do build do bench após atualização |
| RISK-07 | O esforço estourar o estimado de 2 a 3 dias, pelo escopo maior que o do dossiê (harness próprio, Grafana, replay com piso) | M | M | Ordem de corte na seção 2; dias com saída verificável; v0.2 absorve o resto | Fim do Dia 2 sem o modo B testado |
| RISK-08 | Latência medida distorcida por relógios diferentes entre as partes | B | A | PRE-02: todos os contêineres no mesmo kernel ou VM; mesma fórmula nos dois modos; medida só dentro do `pve-bench` e do banco | Latências negativas ou implausíveis (menores que 0) nas amostras |
| RISK-09 | cAdvisor não funciona bem em Docker Desktop (Windows ou macOS), deixando os painéis de CPU vazios | M | B | Relatório não depende dele (usa o Docker Engine); painéis degradam para "No data" (US-003-CA-03); fallback documentado em RB-08 | Painel de CPU vazio com Prometheus saudável |
| RISK-10 | Publicar número do caso real sem confirmar o que mede (99,9%) | M | A | AD-01 bloqueia a frase do README; o laboratório declara que não promete o mesmo número | Frase presente no README com AD-01 aberto |
| RISK-11 | Tempestade de `reset` reproduz no banco o problema de polling | M | M | Jitter, limite de 3 resets consecutivos, snapshot limitado, alerta `PveResetStorm` | Pico de `GET /tickets` sem `since` após falha |
| RISK-12 | Resultado do bench reprovar RNF-001 ou RNF-002 e a narrativa do projeto enfraquecer | B | M | Publicar o relatório honesto, documentar a causa e o custo deslocado para a API; o valor do projeto é a metodologia e a decisão registrada | Veredito FAIL na execução completa |
| RISK-13 | O CI do GitHub permanece bloqueado por cobrança e o repositório é publicado sem CI verde, sem badge e sem evidência de CI (RNF-003, RNF-006) | A | M | Não publicar badges antes do CI verde; resolver a cobrança (ou usar outro runner) antes da tag; manter a execução local documentada em `04` | Passo 1 do checklist de publicação sem resolução |
| RISK-14 | O resultado indicativo do k6 ou da carga de demonstração é lido como medição de referência (menos repetições, uma máquina, sem entrega no modo eventos) | M | M | Rótulo "indicativo; a medição de referência é o make bench" em todo resultado; `n/d` em vez de número inventado (RN-009); README e ADR 0009 separam os três caminhos (painel, k6, bench) | Número do k6 citado no README ou em post sem a ressalva |
| RISK-15 | O k6 ou a carga de demonstração derruba a API local sem autenticação nem limite de taxa, ou invalida uma medição em curso. Com o teto de pedido de 2.500/s (30/11/2026), a API satura a CPU de um núcleo perto de 2.200 a 2.500 escritas/s: o teto está no limite do que ela suporta | M | M | Faixas validadas no script, recusa por orçamento de memória e de VUs, limites do contêiner (memória, CPU e processos); limites do controle do painel (2.500/s, 100.000 escritas, 64 em voo, 60 s); rodada inválida declarada (RN-010); T-17 e T-20 em `05`; limite de taxa na API (v0.2) | Rodadas inválidas por clientes ou escritas abaixo de 99% |
| RISK-16 | Registro de governança e de decisões desatualizado em relação ao código, e IDs de teste sem marca quebram a rastreabilidade | M | B | Atualizar no mesmo commit (DoD do `01`); D-15 marca os IDs; conferir links e diagramas antes do release | Divergência encontrada na revisão de documentos |

Riscos que se materializaram ou mudaram em 30/11/2026:

| Risco | O que aconteceu |
| --- | --- |
| RISK-01 | A referência mostra intervalo estreito: as três repetições de cada modo, todas válidas, deram redução de 96,1% (mínimo 96,1%, máximo 96,1%). A variação entre máquinas segue não medida (uma máquina só) |
| RISK-05, RISK-11 | Seguem como limitações declaradas; o `kind` `resync` (ADR 0012) ajuda a ver releituras de recuperação no HTTP |
| RISK-07 | O escopo cresceu em 30/11/2026 (US-006 a US-009, ADRs 0007 a 0012); o plano de 3 dias original foi excedido pelas extensões, não pelo núcleo |
| RISK-13 | **Materializado**: o CI não iniciou por falha de pagamento ou limite de gastos da conta (AD-18) |
| RISK-14 | Mitigado no texto e nos rótulos; quatro rodadas de fumaça do k6 deram redução entre 69,7% e 73,9% contra a expectativa de 83,3% (20 clientes, 2 escritas/s, janela de 10 s), o que ilustra por que o número é indicativo |

## 4. Dívida técnica prevista

Dívidas conscientes, aceitas na v0.1, com gatilho de pagamento.

| ID | Dívida | Por que aceitar agora | Gatilho para pagar | Marco |
| --- | --- | --- | --- | --- |
| D-01 | `ReplayBuffer.since` filtra a lista inteira (O(n)) | n ≤ 10.000, clareza vence; custo só na reconexão | Perfil mostrando `since` relevante em reconexões em massa | v0.2 |
| D-02 | REST e gateway no mesmo processo | Instância única; o experimento isola o banco, não a API | Perfis de escala diferentes ou lag causado por REST | v1.0 |
| D-03 | Escrita dupla sem outbox; `POST` sem `Idempotency-Key` | Foco do laboratório é a leitura | Perda de evento observada (RISK-05) ou pedido de retry seguro | v0.2 |
| D-04 | Buffer de replay só em memória | Simplicidade (ADR 0002 e 0004) | Necessidade de replay após reinício | v1.0 |
| D-05 | Sem Alertmanager e sem traces | Um serviço; alertas demonstrativos | Multi-instância (v0.2) | v0.2 |
| D-06 | Senhas de papéis fixas no `01-init.sql` | Valores de desenvolvimento públicos | Qualquer uso fora do laboratório | v0.2 |
| D-07 | Sem limite de taxa por cliente | Laboratório local | Exposição fora de `127.0.0.1` | v0.2 |
| D-08 | Lacuna de commit no cursor por `change_seq` (ADR 0003) | Janela de microssegundos; escrita em instrução única | Evidência de mudança perdida no polling | v1.0 |
| D-09 | Harness no mesmo host do sistema medido | Requisito de rodar só com Docker | RISK-03 recorrente | v1.0 |
| D-10 | Actions por tag, imagens por tag | Simplicidade da v0.1 | v0.2 (endurecimento) | v0.2 |
| D-11 | Sem sinalização quando o banco regride (`since` à frente do estado) | Cenário de laboratório (`down -v`) | Restauração de backup em uso real | v1.0 |
| D-12 | Parâmetros de CI (`BENCH_MIN_REDUCTION_PCT=85`, `BENCH_MAX_P95_MS=500`) não calibrados | Sem medição ainda | Primeiras 10 execuções do CI | v0.1.0 (pós-calibração) |
| D-13 | Os 14 testes do k6 (`node --test k6/test`) não estão em nenhum job de CI | Rodam em `make test-k6`; a lógica é pura e rápida | Primeira execução do CI no GitHub | v0.2 |
| D-14 | Sem job que suba a stack a partir da raiz, sem `make` e sem `.env` (CI-COMPOSE); o job `e2e` usa `make up` | Verificação manual (`docker compose config`) | Primeira execução do CI no GitHub | v0.2 |
| D-15 | IDs de catálogo (UT-070 a UT-080, UT-084, UT-085, UT-099, GATE-BUNDLE, K6-001 a K6-014) sem marca no nome dos testes | O arquivo de cada grupo está mapeado em `04`, seção 6 | Revisão de rastreabilidade | v0.2 |
| D-16 | Entrega por evento não medida no k6 (sem `xk6-sse`) | Compilar código de terceiros não foi autorizado (AD-02); a tabela diz `n/d` | Autorização do dono | v0.2 |
| D-17 | Trivy e SBOM previstos em `05` e ausentes dos workflows | Foco da v0.1 em lint, testes e bench | Antes de publicar como projeto de referência | v0.2 |
| D-18 | O escopo `k6` (usado no commit `cf75ffd`) não consta em `scope-enum` do `commitlint.config.js`, então o commitlint em PR o recusaria | Os commits locais não passaram por PR | Primeiro PR com commit de escopo `k6` | v0.1.0 (antes da publicação) |

## 5. Governança do roadmap

- Cada mudança de escopo atualiza este documento, `CHANGELOG.md` e `docs/governance/HISTORICO-E-DECISOES.md` no mesmo PR.
- Itens da v0.2 e da v1.0 viram issues com critérios de aceite (modelo em `07`, seção 9) antes de serem iniciados.
- O encerramento de cada marco registra no histórico as decisões tomadas e as dívidas pagas.
- Decisão cancelada antes de ser implementada (caso do `loadlab`, ADR 0009) também é registrada: o motivo e as alternativas ficam no ADR e no histórico, para ninguém reabrir o assunto sem saber por que foi descartado.
