# 08. Roadmap e riscos

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Esforço de referência do dossiê: **2 a 3 dias**, prioridade Must, primeiro dos três repositórios fixados no perfil.

## 1. Marcos

### v0.1.0: laboratório completo e medido

Conteúdo: os dois modos, API de tickets, gateway SSE com replay e `reset`, gerador de carga e harness, `make bench` com relatório, Grafana provisionado, CI com bench reduzido,
README, ADRs 0001 a 0006.

**Critérios de saída** (todos verificáveis):

| # | Critério | Evidência |
| --- | --- | --- |
| 1 | Clona e sobe com um comando em máquina limpa em menos de 5 minutos | Medição manual registrada (RNF-007) |
| 2 | US-001 e US-002 validadas contra todos os critérios de aceite | Tabela de `04`, seção 5, com testes verdes |
| 3 | `make bench` gera `results/report.md` com parâmetros, hardware e vereditos de RNF-001 e RNF-002 | `results/example-report.md` versionado |
| 4 | CI verde na `main` com os nove jobs; cobertura do domínio ≥ 70% | Execução do CI |
| 5 | README com diagrama e GIF ou print do resultado; seção "a medir" substituída por números do relatório | README |
| 6 | ≥ 2 ADRs (entregues 6) e `HISTORICO-E-DECISOES.md` atualizado | `docs/adr/`, `docs/governance/` |
| 7 | Frase do caso real de produção confirmada (AD-01) ou removida | README |
| 8 | Tag `v0.1.0` publicada e repositório fixado no perfil | GitHub |

Se RNF-001 ou RNF-002 reprovarem, a `v0.1.0` **ainda sai** com o relatório honesto, e a investigação vira issue; o objetivo é evidência, não aprovação.

### v0.2: confiabilidade e escala horizontal

| Item | Tamanho | Motivo |
| --- | --- | --- |
| Duas instâncias da API atrás de proxy (compose com `deploy.replicas` ou serviços nomeados) e teste de reconexão entre instâncias | G | Provar que IDs globais de evento mantêm o replay correto; item de roadmap do dossiê |
| Outbox transacional para publicação (fecha D-03) | M | Elimina a perda por escrita dupla; reaproveita o padrão do projeto irmão de mensageria |
| `Idempotency-Key` em `POST /tickets` | P | Retry seguro do escritor |
| `nightly.yml`: `CLIENTS=5000`, bench completo informativo e caos | M | LT-003 e CH-001 a CH-003 automáticos |
| Traces OpenTelemetry (spans de escrita, publicação, difusão) | M | Caminho passa a cruzar processos |
| Alertmanager local para demonstrar roteamento | P | Fecha D-05 |
| Atestado de proveniência, Actions fixadas por SHA, imagens por digest | P | Endurecimento da cadeia (T-13) |
| Limite de taxa por cliente (`@fastify/rate-limit`) | P | T-11 |
| Init de papéis por script lendo variáveis | P | D-06 |

**Critérios de saída**: dois gateways sob carga com replay correto após trocar de instância (teste novo); CH-001 a CH-003 verdes no noturno por 7 dias seguidos; perda por escrita dupla provada zero em teste (IT-015).

### v1.0: contrato estável e replay durável opcional

| Item | Tamanho |
| --- | --- |
| Backend de replay opcional com Redis Streams (`REPLAY_BACKEND=memory\|streams`) via interface `ReplayStore`; ADR novo que complementa o 0002 e relativiza o 0004 | G |
| Contrato de API (`openapi.yaml`) e catálogo de métricas congelados (SemVer 1.0) | P |
| Histórico e tendência de relatórios (JSON por release, gráfico no README) | M |
| Modo C (long polling) como terceiro ponto de comparação, se ainda for pedido | M |
| Revisão de segurança completa (STRIDE de `05` revisitado) | P |
| Documentação de adoção: guia "quando trocar polling por eventos" com os limites medidos | P |

**Critérios de saída**: nenhuma dívida D-01 a D-05 aberta; relatórios publicados para pelo menos três máquinas distintas; guia de adoção revisado.

## 2. Plano de entrega por dia (v0.1.0)

O dossiê estima **2 a 3 dias**. Este plano usa 3 dias de cerca de 8 horas e define **ordem de corte** para caber em 2 se necessário. O checklist "plano para amanhã" do dossiê está mapeado item a item.

Data de início: `[A DEFINIR: Léo]` (AD-04). Dia 1 = primeiro dia de implementação.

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
| 3 (1 h) | CI completo: `integration`, `contract`, `e2e`, `bench-ci`, `security` | "CI ... lint, typecheck, testes, build" | Nove jobs verdes |
| 4 (1,5 h) | `make bench` completo; `results/example-report.md`; README com diagrama, tabela de resultados e contexto do caso real; ADRs 0003 a 0006; histórico de decisões | "README com diagrama, tabela de resultados e o contexto real..." | Revisão do README |
| 5 (1 h) | Validar US-001 e US-002 contra todos os critérios; CHANGELOG; tag `v0.1.0`; fixar o repositório | "Validar US-001 e US-002... publicar v0.1.0" | Critérios de saída 1 a 8 |

### Ordem de corte (se o tempo apertar para 2 dias)

Remover nesta ordem, sem comprometer OBJ-01: (1) cAdvisor e painéis de CPU do Grafana (o relatório já usa o Docker Engine); (2) `bench/k6/polling-clients.js` e `make bench-crosscheck`;
(3) `make chaos` (CH-001 a CH-003 viram verificação manual documentada); (4) E2E-002 (rede cai) e `flakyProxy`; (5) SBOM e CodeQL (ficam para v0.2); (6) `BENCH_REPEATS` > 1 no perfil completo.
**Não cortar**: relatório com hardware e parâmetros, validação RN-008, ReplayBuffer com piso, testes de integração do SSE, ADRs.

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

## 5. Governança do roadmap

- Cada mudança de escopo atualiza este documento, `CHANGELOG.md` e `docs/governance/HISTORICO-E-DECISOES.md` no mesmo PR.
- Itens da v0.2 e da v1.0 viram issues com critérios de aceite (modelo em `07`, seção 9) antes de serem iniciados.
- O encerramento de cada marco registra no histórico as decisões tomadas e as dívidas pagas.
