# Relatório do benchmark: polling vs eventos

Gerado em 2026-11-30T13:55:34.003Z · commit `b21e3113b954d91c103a6f2d5d184b5d6ad13c5d`

> **Aviso:** Os valores deste relatório só valem para o hardware e os parâmetros declarados abaixo. Compare as razões entre os modos, não os valores absolutos entre máquinas diferentes.

## 1. Parâmetros efetivos

| Parâmetro | Valor |
| --- | --- |
| `BENCH_API_URL` | http://api:3000 |
| `BENCH_CONTAINER_API` | pve-api |
| `BENCH_CONTAINER_POSTGRES` | pve-postgres |
| `BENCH_CONTAINER_REDIS` | pve-redis |
| `BENCH_DATABASE` | postgres:5432/pve |
| `BENCH_ENFORCE` | false |
| `BENCH_MAX_P95_MS` | 200 |
| `BENCH_MIN_REDUCTION_PCT` | 90 |
| `BENCH_MODES` | polling,events |
| `BENCH_PROFILE` | full |
| `BENCH_REPEATS` | 3 |
| `BENCH_SCENARIO` | bench |
| `BENCH_SEED_TICKETS` | 200 |
| `CLIENTS` | 1000 |
| `DURATION_SECONDS` | 60 |
| `POLL_INTERVAL_MS` | 2000 |
| `RAMP_SECONDS` | 10 |
| `RAMP_SECONDS_EFFECTIVE` | 10 |
| `RESET_JITTER_MS` | 2000 |
| `SSE_HARNESS_WORKERS` | 4 |
| `WARMUP_SECONDS` | 15 |
| `WARMUP_SECONDS_EFFECTIVE` | 15 |
| `WRITE_MIX_CREATE_PCT` | 70 |
| `WRITES_PER_SECOND` | 20 |

## 2. Hardware e ambiente

| Item | Valor |
| --- | --- |
| CPU | Intel(R) Core(TM) i7-10700F CPU @ 2.90GHz |
| Núcleos lógicos | 16 |
| Memória (GiB) | 3.8 |
| Sistema operacional | Docker Desktop; Linux 6.18.58.1-microsoft-standard-WSL2 (x64) |
| Docker | 29.9.2 |
| CPUs do Docker | 16 |

## 3. Comparação entre os modos

Mediana e intervalo (mínimo a máximo) das repetições **válidas** de cada modo. CPU em percentual de um núcleo (100% = um núcleo).

| Métrica | Polling | Eventos (Redis Pub/Sub + SSE) |
| --- | --- | --- |
| Repetições válidas / executadas | 3 / 3 | 3 / 3 |
| Queries/s no banco (total) | 520.5 (520.5 a 520.6) | 20.5 (20.5 a 20.5) |
| Queries/s no banco (leitura) | 500.6 (500.5 a 500.6) | 0.5 (0.5 a 0.5) |
| Queries/s no banco (escrita) | 20.0 (20.0 a 20.0) | 20.0 (20.0 a 20.0) |
| CPU do banco, média (%) | 17.6 (17.0 a 17.8) | 2.4 (2.4 a 2.7) |
| CPU do banco, P95 (%) | 19.9 (19.9 a 21.2) | 4.7 (4.1 a 4.9) |
| Conexões no banco, média | 7.7 (5.1 a 9.7) | 3.5 (3.1 a 3.9) |
| Conexões no banco, máximo | 14 (8 a 14) | 6 (5 a 8) |
| CPU da API, média (%) | 42.4 (41.6 a 43.4) | 90.5 (89.5 a 93.3) |
| Memória da API, máximo (MiB) | 131 (104 a 136) | 122 (119 a 138) |
| CPU do Redis, média (%) | 1.1 (1.0 a 1.2) | 1.1 (1.0 a 1.2) |
| Latência de entrega P50 (ms) | 999.0 (998.0 a 999.0) | 24.0 (23.0 a 29.0) |
| Latência de entrega P95 (ms) | 1902.0 (1901.0 a 1902.0) | 45.0 (42.0 a 92.0) |
| Latência de entrega P99 (ms) | 1983.0 (1983.0 a 1983.0) | 79.0 (52.0 a 108.0) |
| Amostras de latência | 1194825 (1190660 a 1196328) | 1204000 (1203000 a 1204000) |
| Latência de escrita P95 no k6 (ms) | 4.0 (3.6 a 4.3) | 40.6 (32.6 a 86.0) |

### Redução de queries/s no banco

Redução medida (mediana): **96.1%** (mínimo 96.1%, máximo 96.1%).

Expectativa teórica C/T ÷ (C/T + W) = 96.2%. Impressa apenas como contexto; o veredito usa somente o valor medido.

Razão por repetição (repetições em que os dois modos são válidos):

| Repetição | Queries/s polling | Queries/s eventos | Redução (%) |
| --- | --- | --- | --- |
| 1 | 520.6 | 20.5 | 96.1 |
| 2 | 520.5 | 20.5 | 96.1 |
| 3 | 520.5 | 20.5 | 96.1 |

## 4. Veredito dos requisitos

| Requisito | Critério | Veredito | Evidência |
| --- | --- | --- | --- |
| RNF-001 | Redução de queries/s no banco ≥ 90% | **PASS** | redução medida 96.1% |
| RNF-002 | P95 de entrega < 200 ms no modo eventos | **PASS** | P95 de entrega no modo eventos (mediana): 45.0 ms |
| RNF-003 | Relatório gerado com todos os modos executados | **PASS** | 6 execuções registradas |

INCONCLUSIVE significa que não há execução válida suficiente para decidir; nunca é tratado como PASS.

## 5. Execuções inválidas

Nenhuma execução foi marcada como inválida.

## 6. Custo do carregamento inicial

Queries de leitura do papel `pve_app` entre o início da rampa e o fim da rampa de conexão. Reportado à parte: não entra nas queries/s da janela de medição.

| Modo | Repetição | Queries na rampa |
| --- | --- | --- |
| Eventos (Redis Pub/Sub + SSE) | 1 | 1008 |
| Polling | 1 | 3574 |
| Eventos (Redis Pub/Sub + SSE) | 2 | 1009 |
| Polling | 2 | 3571 |
| Eventos (Redis Pub/Sub + SSE) | 3 | 1008 |
| Polling | 3 | 3568 |

## 7. Custo deslocado para a API

Menos queries no banco não significa menos trabalho no sistema: o modo eventos mantém conexões abertas na API. A CPU e a memória da API ficam ao lado da CPU do banco para mostrar para onde o custo vai.

| Modo | CPU do banco (%) | CPU da API (%) | CPU do Redis (%) | Memória da API máx. (MiB) | Queries/s vistas pela API |
| --- | --- | --- | --- | --- | --- |
| Polling | 17.6 (17.0 a 17.8) | 42.4 (41.6 a 43.4) | 1.1 (1.0 a 1.2) | 131 (104 a 136) | 520.5 (520.5 a 520.6) |
| Eventos (Redis Pub/Sub + SSE) | 2.4 (2.4 a 2.7) | 90.5 (89.5 a 93.3) | 1.1 (1.0 a 1.2) | 122 (119 a 138) | 20.5 (20.5 a 20.5) |

## 8. Como reproduzir

Só Docker e `make` são necessários (RNF-003). Na raiz do repositório:

```bash
make bench
# com os mesmos parâmetros deste relatório:
CLIENTS=1000 WRITES_PER_SECOND=20 POLL_INTERVAL_MS=2000 DURATION_SECONDS=60 WARMUP_SECONDS=15 BENCH_REPEATS=3 make bench
```

O relatório é gerado a partir de `results/report.json`; nenhum número é editado à mão (ADR 0005).
