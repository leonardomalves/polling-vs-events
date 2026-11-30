# ADR 0005: Metodologia do benchmark (contagem no banco, mesmo harness para os dois modos)

- **Status:** Aceita (decisão tomada na documentação de 29/11/2026; implementa a mitigação do RISK-01 do dossiê: "publicar o hardware no relatório e comparar razões, não valores absolutos")
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** OBJ-01, OBJ-02, RF-004, RF-008, RNF-001, RNF-002, RNF-003, RN-003, RN-004, RN-008, RISK-01, RISK-03

## Contexto

O valor do projeto está nos **números gerados pelo próprio repositório** (OBJ-01). Um benchmark local sofre de variabilidade entre máquinas (RISK-01), de viés de instrumentação (medir só pela aplicação), de assimetria
entre os modos (ferramentas ou relógios diferentes) e de contaminação (o monitoramento também consulta o banco). O dossiê cita k6, Prometheus e Grafana e define as metas de RNF-001 (≥ 90% de redução de queries/s) e RNF-002 (P95 < 200 ms).

É preciso decidir **o que contar, onde contar, com que ferramentas e como declarar validade**, de modo que a conclusão resista a um avaliador desconfiado.

## Decisão

1. **A carga no banco é contada no banco**: `pg_stat_statements`, filtrado por `userid = pve_app`, com reset no início da janela. A métrica `db_queries_total` da API é a **validação cruzada** (≤ 5% de discrepância; senão a execução é inválida).
2. **Mesmo harness para os dois modos**: clientes simulados em Node (`undici`, `worker_threads`) que carregam o snapshot e depois fazem polling ou abrem o SSE. Mesma fórmula de latência (`recebimento − ticket.updatedAt`, relógio único) e mesmo código de coleta.
3. **k6 gera as escritas** (`constant-arrival-rate`) e fornece a validação de latência de escrita; `bench/k6/polling-clients.js` serve de validação cruzada opcional do harness de polling (até 1.000 VUs).
4. **Janela de medição em regime estável**: rampa e aquecimento descartados; o custo do carregamento inicial é reportado **à parte**.
5. **Repetições alternadas** (A,B,A,B,A,B; padrão 3 por modo) com **mediana e intervalo mín-máx**; reporta-se a **razão** (redução %) e não só valores absolutos.
6. **Recursos**: CPU de banco, API e Redis pelo Docker Engine (taxa de `cpu_usage.total_usage`), amostrada a 1 Hz; conexões por `pg_stat_activity`. A CPU da API é publicada ao lado da do banco, para mostrar para onde o custo se desloca.
7. **Validade (RN-008)**: execução marcada INVÁLIDA, com motivo, se < 99% dos clientes estiverem conectados, se > 1% das escritas planejadas faltarem, se as contagens divergirem > 5%, se houver > 0,5% de 5xx ou se o `pve-bench` passar de 85% de CPU. Inválidas não entram nas medianas.
8. **Relatório auto-descritivo**: parâmetros efetivos, hardware, hash do commit, e a **expectativa teórica** `C/T ÷ (C/T + W)` impressa apenas como contexto. O veredito é PASS, FAIL ou INCONCLUSIVO.
9. **Sem ajuste manual**: `results/report.md` é gerado a partir de `results/report.json`; números no README só vêm do relatório.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| Contar só pelas métricas da aplicação | A API pode não ver toda query (migração, outras rotas, futuros jobs) e a instrumentação pode ter erro; o banco é a testemunha independente. Mantida apenas como validação cruzada. |
| Usar só `pg_stat_database` (`xact_commit`, TPS) | Mistura o tráfego do monitoramento e conta transações, não queries; útil para dashboard (painel "Transações/s"), insuficiente como evidência. |
| k6 para tudo (polling e SSE) | Cada VU do k6 tem custo de memória relevante, e 5.000 clientes por modo seriam proibitivos; o k6 padrão não traz cliente SSE (suporte nativo ou por extensão: `[A DEFINIR: Léo]`, AD-02, a reavaliar). Misturar k6 num modo e Node em outro criaria **assimetria** entre os modos. |
| Clientes reais de navegador (Playwright) | Fidelidade máxima, custo proibitivo para milhares de clientes e variabilidade do próprio navegador. Usado só em E2E. |
| Latência medida por eco no cliente (ida e volta) | Mede outra coisa (rede de ida e volta) e exigiria um canal de resposta; só considerado se a premissa de relógio único falhar (PRE-02). |
| CPU por cAdvisor no relatório | Depende de ambiente (Docker Desktop, rótulos); mantido só para dashboards (RISK-09). |
| Uma única execução por modo | Vulnerável a deriva térmica e a ruído; descarta o intervalo de variação que sustenta RISK-01. |
| Comparar apenas valores absolutos | Não generalizam entre máquinas; a razão generaliza melhor (RN-004). |
| Tracing distribuído para latência | Não há processo duplo na v0.1; o `updatedAt` do banco dá o instante de origem sem instrumentação extra. |

## Consequências

### Positivas

- Evidência com duas fontes independentes que se checam; viés de instrumentação detectável (LT-006).
- Comparação **simétrica** entre os modos: um único harness, uma única fórmula, um único relógio.
- Resultado honesto sobre custo deslocado: a CPU da API é parte do veredito narrativo.
- Variabilidade declarada (mediana, intervalo) e execuções inválidas explícitas, em vez de números bonitos e frágeis.
- Reprodutível só com Docker (RNF-003); o mesmo orquestrador roda no CI em perfil reduzido.

### Negativas

- Harness próprio é código a manter e a validar (UT-060 a UT-062; validação cruzada opcional com k6).
- O harness compartilha o host com o sistema medido (RISK-03); a validade por CPU mitiga, não elimina.
- `pg_stat_statements` exige `shared_preload_libraries` e papel administrativo no orquestrador (`pve_admin`); o `pve-bench` monta o socket do Docker para ler estatísticas (T-12).
- A latência por `updatedAt` pressupõe o mesmo relógio (PRE-02) e tem resolução de 1 ms.
- Repetições alternadas aumentam o tempo (cerca de 10 minutos na execução completa, estimativa a confirmar).
- Os limiares do CI (85% de redução e 500 ms de P95) precisam de calibração com execuções reais (D-12).

## Referências

- Documentação do PostgreSQL sobre `pg_stat_statements` e `pg_stat_activity`.
- Documentação do Docker Engine API para estatísticas de contêiner e documentação do k6 sobre o executor `constant-arrival-rate`.
- `docs/03-design-detalhado.md`, seção 9 (metodologia completa, fórmulas, esquema do relatório).
- `docs/02-arquitetura.md`, seção 6.6 (orquestração).
- `docs/04-estrategia-de-testes.md`, LT-001 a LT-007.
- Dossiê "Projetos open source", Projeto 1, RISK-01 e RNF-001 a RNF-003.
