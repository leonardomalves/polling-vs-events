# 04. Estratégia de testes

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Critérios de aceite em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md); contratos e parâmetros em
[`03-design-detalhado.md`](03-design-detalhado.md).

## 1. Princípios

1. **Todo critério de aceite tem pelo menos um teste automatizado** (ou, quando impossível, um procedimento manual registrado), e a tabela da seção 6.5 prova isso, com as lacunas declaradas.
2. **O domínio é testado sem I/O.** Relógio, gerador de IDs e fontes de aleatoriedade são injetados; é daí que sai a cobertura ≥ 70% (RNF-006) e os testes de propriedade.
3. **Adaptadores são testados contra serviços reais** (Postgres 16 e Redis 7 em Testcontainers), nunca contra mocks do `pg` ou do `ioredis`: o que importa (SQL, `pg_stat_statements`, Pub/Sub) só existe no serviço real.
4. **O benchmark é um teste.** O bench reduzido roda no CI e falha o pipeline quando o veredito piora além dos limiares (RNF-003).
5. **Falhas conhecidas têm teste de caos.** As lacunas declaradas (RISK-02, escrita dupla, reinício) viram testes que provam o comportamento prometido: `reset` e convergência.
6. **Número sem fonte não entra.** As contagens deste documento vêm dos comandos da seção 2; o que não foi executado nesta revisão está marcado como tal (RN-009).
7. **Um teste julga o que o sistema sob teste faz, não o que o ambiente faz em volta.** Origem da política da seção 8 (caso E2E-008a e E2E-008b).

## 2. Inventário e contagens reais

Contagens obtidas em 30/11/2026 na máquina do autor (Windows, Docker Desktop), sobre o código do commit `531a948` mais a documentação em revisão.

| Camada | Comando | Resultado |
| --- | --- | --- |
| Unitários e de propriedade | `pnpm -r run test:unit` (com cobertura) | **690 testes** em 54 arquivos: API 111 (8 arquivos), web 482 (39), bench 97 (7); todos passam |
| Integração da API | `pnpm --filter @pve/api run test:integration` (Testcontainers) | **76 testes** em 6 arquivos; passam |
| Integração do bench | `pnpm --filter @pve/bench run test:integration` (API e Docker simulados) | **28 testes** em 4 arquivos; 27 passam e 1 é ignorado (no arquivo `docker.test.ts`) |
| Contrato | `pnpm --filter @pve/api run test:contract` e `pnpm exec redocly lint apps/api/openapi.yaml` | **10 testes** passam; o lint declara o OpenAPI válido, com 4 avisos |
| k6 (lógica pura) | `node --test k6/test` (ou `make test-k6`) | **14 testes**, 14 passam |
| E2E e operacionais | `pnpm --filter @pve/e2e exec playwright test --list` | **136 testes** em 12 arquivos: 130 no script `test`, 2 no `test:ops` e 4 do `screenshots.spec.ts`, que não faz parte do script `test` (ver a seção 5.4) |
| Lint | `pnpm run lint` (ESLint e Prettier `--check`) | Sem violações |
| Typecheck | `pnpm -r run typecheck` | Sem erros nos quatro pacotes |
| Build e portão de bundle | `pnpm --filter @pve/web run build` | JavaScript inicial 114,75 kB gzip (orçamento 130 kB), CSS inicial 5,61 kB gzip (orçamento 8 kB) |
| Compose | `docker compose --env-file <arquivo vazio> config --quiet` na raiz | Configuração válida sem nenhuma variável definida; serviços do perfil `tools`: `k6` e `k6-compare` |

Total declarado: 950 testes automatizados (690 + 76 + 28 + 10 + 14 + 132), sem contar os 4 do `screenshots.spec.ts`, que só geram as capturas de `docs/img/`. Os E2E foram executados em 30/11/2026 contra a stack real: os 130 do script `test` passaram duas vezes seguidas e os 2 de `test:ops` também. A reexecução no CI do GitHub e a final antes da `v0.1.0` ficam em `[A DEFINIR: Léo]` (AD-18).

Contagem por arquivo de E2E (`--list`): `a11y.spec.ts` 19, `layout.spec.ts` 35, `telemetry.spec.ts` 9, `persistence.spec.ts` 6, `compare.spec.ts` 5, `demoLoad.spec.ts` 11, `events.spec.ts` 2, `polling.spec.ts` 1, `reconnect.spec.ts` 1, `textFit.spec.ts` 41, `ops.spec.ts` 2 e `screenshots.spec.ts` 4. O arquivo `screenshots.spec.ts` gera as capturas de `docs/img/` e não faz parte do script `test` nem dos portões.

Não executados nesta revisão (registrar quando forem): `make bench` completo (a referência é `results/example-report.md`), `make chaos` contra a stack real, `CLIENTS=5000 make bench` (LT-003), execução do CI no GitHub (AD-18).

## 3. Pirâmide

| Nível | Prefixo | Ferramenta | Escopo | Contagem real (parcela do total) | Onde roda |
| --- | --- | --- | --- | --- | --- |
| Unitário | `UT-` | Vitest | Domínio puro e componentes: `ReplayBuffer`, frames SSE, cursor, validação, transições, store do front, telemetria, KPIs, carga de demonstração, percentis, redução, relatório | 690 (72,6%) | Job `unit` |
| Propriedade | `PT-` | Vitest + fast-check | Invariantes do `ReplayBuffer`, idempotência do store, tetos da carga de demonstração | dentro dos 690 | Job `unit` |
| Integração | `IT-` | Vitest + Testcontainers | API + Postgres + Redis reais, incluindo SSE; harness e orquestrador do bench contra API simulada | 104 (10,9%) | Job `integration` |
| Contrato | `CT-` | `@redocly/cli`, Ajv, Vitest | OpenAPI e formato dos frames SSE | 10 (1,1%) | Job `contract` |
| k6 | `K6-` | `node --test` | Lógica pura do teste de carga: parâmetros, parser do Prometheus, deltas, validade, tabela | 14 (1,5%) | Local (`make test-k6`); não está em job de CI (D-13, `08`) |
| Ponta a ponta | `E2E-`, `OT-` | Playwright (Chromium) | Painel real contra a stack em compose; layout, acessibilidade, CSP, Grafana e Prometheus | 132 (13,9%) | Job `e2e` |
| Carga | `LT-` | Orquestrador do bench | Benchmark reduzido (CI) e completo (manual) | execuções, não testes unitários | Job `bench-ci`; `make bench` |
| Caos | `CH-` | Bench com Docker | Redis, API e Postgres caindo sob carga | 3 cenários (lógica testada contra API simulada em `chaos.test.ts`) | `make chaos` (manual) |
| Segurança | `ST-` | Vitest, gitleaks, `pnpm audit` | Entradas hostis, CORS, limites, segredos | misto, dentro dos IT, UT e E2E | Jobs `integration` e `security` |
| Observabilidade | `OT-` | Playwright e `promtool` | Dashboard e alertas provisionados, alvos do Prometheus | 3 verificações (2 em Playwright) | Job `e2e` |

```mermaid
flowchart TB
  subgraph rapido["Rápido, sem Docker (a cada commit)"]
    UT["Unitários e propriedade<br/>690"]
    K6["k6 (node --test)<br/>14"]
    CT["Contrato<br/>10"]
  end
  subgraph medio["Com Docker, minutos"]
    IT["Integração API (Testcontainers)<br/>76"]
    ITB["Integração bench (simulada)<br/>28"]
  end
  subgraph lento["Stack inteira"]
    E2E["E2E e OT (Playwright)<br/>132"]
    BENCH["bench-ci e make bench"]
    CHAOS["make chaos (manual)"]
  end
  UT --> IT --> E2E --> BENCH --> CHAOS
```

## 4. Dados e fixtures

| Item | Local | Descrição |
| --- | --- | --- |
| Fábricas | `apps/api/test/fixtures/factories.ts` | `makeTicket(overrides)`, `makeEvent(id, overrides)`; valores determinísticos |
| Relógio falso | `apps/api/test/fixtures/clock.ts` | `FakeClock` com `now()` e `advance(ms)`; injeta em `ReplayBuffer` |
| Semente de dados | `apps/api/src/db/seed.ts` | 200 tickets com PRNG semeado (`mulberry32`, semente 42) e transições válidas; `make seed` |
| Banco de integração | Testcontainers | Um contêiner Postgres por suíte; `TRUNCATE tickets` entre testes; migrações aplicadas pelo próprio migrador (IT-012) |
| Redis de integração | Testcontainers | Um contêiner Redis por suíte; canal exclusivo por teste via `EVENTS_CHANNEL` |
| Cliente SSE de teste | `apps/api/test/helpers/sseClient.ts` | Parser de frames em fluxo sobre `undici`; expõe `next(timeoutMs)`, `close()`, `lastEventId` |
| Fixture de `/metrics` | `apps/web/src/test/fixtures` e `k6/test/lib.test.mjs` | Texto de exposição real do Prometheus usado pelos parsers do web e do k6 |
| Fixtures de carga | `bench/src/seed.ts` | Mesma semente do `make seed`, quantidade por `BENCH_SEED_TICKETS` |
| API e Docker simulados | `bench/test/integration/fakeApi.ts` | Servidor em memória do contrato REST e SSE, com contadores de queries, para harness, orquestrador e caos |
| Contrato | `apps/api/openapi.yaml` | Fonte única para lint e validação de resposta com Ajv |
| Referência do benchmark | `apps/web/src/features/compare/benchmark-reference.json` | Cópia do `results/example-report.json` gerada por `scripts/sync-benchmark-reference.mjs`; lida pelo cartão de referência |

## 5. Técnicas por tipo

### 5.1 Propriedade (fast-check)

PT-001, idempotência e comutatividade do store do front (RN-002). O trecho é ilustrativo; o teste real está em `apps/web/src/domain/ticketStore.test.ts`:

```ts
import fc from 'fast-check';
import { applyTicket, emptyStore } from '../src/domain/ticketStore';

// Um par (id, version) identifica um único estado: o conteúdo é derivado dele.
const arbTicket = fc
  .record({ id: fc.constantFrom('a', 'b', 'c'), version: fc.integer({ min: 1, max: 20 }) })
  .map(({ id, version }) => makeTicket({ id, version, changeSeq: version, title: `${id}@${version}` }));

// Permutação determinística a partir de chaves geradas pelo fast-check.
const permute = <T>(items: T[], keys: number[]): T[] =>
  items
    .map((item, i) => ({ item, k: keys[i % Math.max(keys.length, 1)] ?? 0, i }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.item);

it('PT-001: o estado final não depende de ordem nem de duplicatas', () => {
  fc.assert(
    fc.property(fc.array(arbTicket, { maxLength: 60 }), fc.array(fc.nat(), { maxLength: 60 }), (updates, keys) => {
      const apply = (list: typeof updates) => list.reduce(applyTicket, emptyStore());
      expect(apply(permute(updates, keys))).toEqual(apply(updates));
      expect(apply([...updates, ...updates])).toEqual(apply(updates));
    }),
  );
});
```

Como um `(id, version)` corresponde a um único estado, a regra "só aplica se `version` maior" é comutativa: o estado final de cada ticket é o de maior `version` recebida.

PT-002, invariantes do `ReplayBuffer` (3 em `03`, seção 7.4), em `apps/api/test/unit/replayBuffer.test.ts`:

```ts
it('PT-002: replay contém tudo que veio depois do cursor dentro da cobertura, ordenado e sem repetição', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 500 }), { maxLength: 200 }), // ids na ordem de chegada
      fc.integer({ min: 0, max: 500 }),                              // cursor do cliente
      (ids, lastId) => {
        const clock = new FakeClock(0);
        const buf = new ReplayBuffer({ windowMs: 60_000, maxEvents: 50, overlap: 5 }, () => clock.now(), 0);
        ids.forEach((id) => buf.push(makeEvent(id)));
        const r = buf.since(lastId);
        if (r.kind === 'reset') return lastId < buf.coverageFloorId;
        const got = r.events.map((e) => e.id);
        const sorted = [...got].sort((a, b) => a - b);
        const unique = new Set(got).size === got.length;
        const expected = [...new Set(ids)].filter((id) => id > Math.max(buf.coverageFloorId, lastId)).every((id) => got.includes(id));
        return JSON.stringify(got) === JSON.stringify(sorted) && unique && expected;
      },
    ),
  );
});
```

Há ainda duas propriedades na carga de demonstração (`demoLoad.test.ts`): o número de escritas emitidas em um tique nunca passa da folga sob o teto de 64 requisições em voo, e qualquer texto digitado no campo personalizado só é aceito se for inteiro de 1 a 2.500.

### 5.2 Contrato

- CT-001: `redocly lint apps/api/openapi.yaml` sem erros (declara o documento válido; 4 avisos em 30/11/2026).
- CT-002: para cada operação, a resposta real é validada com Ajv contra o schema do `openapi.yaml` (cobre `Ticket`, `TicketPage`, `Readiness`).
- CT-003: todo erro (400, 404, 409, 413, 415, 500 provocado) responde `application/problem+json` com `code` do enum e `requestId`.
- CT-004: frames SSE (`ready`, `ticket`, `reset`) validados contra os schemas `TicketEvent` e dos payloads de `ready` e `reset`; `reset` não carrega `id:`.

### 5.3 Integração

As asserções de tempo usam folga explícita e relógio real; o teste de tempo fica isolado em `apps/api/test/integration/timing/delivery.test.ts` (IT-005, imprime as latências observadas) para facilitar a reexecução controlada (política da seção 9).

### 5.4 Ponta a ponta

Playwright com Chromium, um *worker*, sem repetição automática (`retries: 0`), contra a stack do Compose. Os arquivos:

| Arquivo | Testes | IDs |
| --- | --- | --- |
| `events.spec.ts` | 2 | E2E-001, E2E-003 |
| `reconnect.spec.ts` | 1 | E2E-002 |
| `polling.spec.ts` | 1 | E2E-004/005 (um teste só: intervalo de 2000 ms) |
| `telemetry.spec.ts` | 9 | E2E-TEL-001 a E2E-TEL-009 |
| `persistence.spec.ts` | 6 | E2E-009a a E2E-009f (histórico, carga e preferências sobrevivem à troca de rota e à aba oculta) |
| `compare.spec.ts` | 5 | E2E-007a a E2E-007e |
| `demoLoad.spec.ts` | 11 | E2E-008a a E2E-008f (6), E2E-008g (4, duas rotas por duas resoluções) e E2E-008h (1, taxa alta) |
| `textFit.spec.ts` | 41 | E2E-TEXT (nenhum texto cortado nas quatro rotas e abas, dois temas e duas resoluções; KPIs com valores reais; aviso de honestidade; controle de carga inteiro com taxa alta; indicador de carga do cabeçalho em todas as rotas) |
| `screenshots.spec.ts` | 4 | Gera as capturas de `docs/img/`; fora do script `test` |
| `a11y.spec.ts` | 19 | E2E-A11Y (8 rotas e temas, 8 abas e temas, troca de tema, CSP, origem das fontes e scripts) |
| `layout.spec.ts` | 35 | E2E-LAYOUT (28 combinações de rota, aba, resolução e tema; tabelas com 100 tickets; 1100x700; zoom de 200%; sem rolagem e cabeçalho de 48 px com uma carga em andamento, duas resoluções por dois temas) |
| `ops.spec.ts` | 2 | OT-001, OT-002 (script `test:ops`) |

Para simular a queda de rede (E2E-002), `context.setOffline(true)` **não serve**: validado na implementação, o Chromium não derruba a conexão SSE já aberta nesse modo, e o ticket criado durante a "queda" chegou ao navegador (o teste não provava nada; DEC-021). A técnica adotada é o proxy TCP de teste (`e2e/support/flakyProxy.ts`): o navegador sobe com esse proxy (`--proxy-bypass-list=<-loopback>`), e o teste corta todos os sockets e recusa novas conexões por 10 s. Resultado esperado e verificado: nada chega durante a queda, tudo chega uma vez ao voltar, e sem recarregar o snapshot (replay, não `reset`). E2E-003 publica o mesmo evento duas vezes direto no Redis (`redis-cli PUBLISH`), com o JSON de um ticket real, e verifica uma única linha na tabela.

Rede de proteção do front, também em E2E: sem rolagem em 1440x900 e 1920x1080 nos dois temas (E2E-LAYOUT), axe sem violação séria ou crítica em cada rota e aba (E2E-A11Y), nenhuma violação de CSP e nenhuma origem além da API (E2E-A11Y).

### 5.5 Carga e benchmark

- LT-001 (CI): `make bench-ci` com o perfil `ci` (8.4 de `03`); o job falha se `report.md` não existir, se faltar algum modo ou se `BENCH_ENFORCE` reprovar.
- LT-002: com `DOCKER_HOST=unix:///nonexistent` (ou Docker parado), `make bench` imprime o pré-requisito ausente e sai com código 2 (coberto por UT-063 no nível de unidade).
- LT-003 (manual): `CLIENTS=5000 make bench`; verifica que o `report.md` registra `CLIENTS = 5000` e que o processo conclui sem *timeout*. Não exige PASS dos vereditos. **Não executado nem registrado até 30/11/2026.**
- LT-004: veredito de RNF-001 (redução ≥ 90%) na execução completa. Referência: 96,1% (PASS), em `results/example-report.md`.
- LT-005: veredito de RNF-002 (P95 < 200 ms) na execução completa. Referência: 45 ms (PASS).
- LT-006: discrepância entre `pg_stat_statements` e `db_queries_total` ≤ 5% em todas as repetições válidas (parte da validade, RN-008).
- LT-007: execução inválida (menos de 99% dos clientes) não recebe PASS.

### 5.6 k6 (teste de carga indicativo)

A lógica do teste de carga fica em `k6/lib/` sem importar nada do k6, para ser testada em Node (`node --test k6/test`, 14 testes). O que depende do runtime do k6 e do Docker é coberto por rodadas reais de fumaça, não por teste automatizado.

| ID | Verifica | Critério |
| --- | --- | --- |
| K6-001 | Parâmetros: padrões, faixas e valores desconhecidos recusados, listando todos os problemas de uma vez | US-009-CA-02, CA-03 |
| K6-002 | Parâmetros: texto vazio volta ao padrão; rampa e aquecimento efetivos (`max(RAMP, CLIENTS/200)`; `max(WARMUP, rampa+5)`) | US-009-CA-03 |
| K6-003 | Parser do Prometheus: fixture real de `/metrics`, por `op`, `kind` e `status` | US-009-CA-01 |
| K6-004 | Deltas da janela por `kind`, sem negativos após reinício de contador | US-009-CA-01, CA-05 |
| K6-005 | Quantil de histograma por interpolação (vazio e `+Inf`) | US-009-CA-01 |
| K6-006 | Achatar e restaurar o delta pelos nomes de `Gauge` | US-009-CA-01 |
| K6-007 | Validade (RN-010): ok, escritas abaixo do planejado, clientes ausentes, 5xx e reinício | US-009-CA-05 |
| K6-008 | Rodada: polling mede entrega; eventos nunca inventa entrega | US-009-CA-05 |
| K6-009 | Comparação: redução, expectativa teórica e tabela que diz "n/d" para a entrega no modo eventos | US-009-CA-01, CA-05 |
| K6-010 | Valores do resumo do k6: limiares, tendências e métricas ausentes | US-009-CA-08 |
| K6-011 | Plano dos escritores: dimensionamento pela lei de Little, lotes (`http.batch`) que mantêm a média e VUs limitados | US-009-CA-03, CA-09 |
| K6-012 | Estimativa de memória: recusa antes de qualquer requisição e sugere quantos clientes cabem | US-009-CA-03, CA-09 |
| K6-013 | Validade: pedido × emitido × efetivo da taxa de escrita nunca é mascarado | US-009-CA-05 |
| K6-014 | Iterações descartadas convertidas em escritas pelo tamanho do lote | US-009-CA-05 |
| K6-SMOKE | Rodada de fumaça (antes do aumento do teto) em Docker: `docker compose run --rm k6-compare` com `CLIENTS=20`, `WRITES_PER_SECOND=2`, `DURATION_SECONDS=10`. Quatro rodadas em 30/11/2026 (`results/k6/`, não versionado): todas completaram; uma marcou o modo eventos como INVÁLIDO (18 de 20 clientes conectados, abaixo de 99%); redução entre 69,7% e 73,9% contra expectativa teórica de 83,3%. Indicativo, não é resultado | US-009-CA-01, CA-05 |
| K6-CARGA | Medição real do k6, modo polling, 20 clientes, janela de 12 s, API real (30/11/2026, indicativa): **100/s** pedidos resultaram em 99,99/s efetivos, p95 de escrita 2,8 ms, 120 queries/s, CPU da API 12%, válida; **500/s** em 500/s, 4,2 ms, 600 queries/s, 50%, válida; **1.000/s** em 1.000/s, 5,2 ms (lote de 5), 1.180 queries/s, 71%, válida; **2.500/s** em 2.442/s (1.053 escritas descartadas), p95 de 450 ms, 2.522 queries/s, CPU da API 113%, **INVÁLIDA** (emitidas 98,1% e efetiva 97,7% do pedido). Degraus de 5.000 a 20.000/s foram rodados só como evidência de saturação (5.000 pedidos: 2.503/s efetivos e 215 erros; 10.000: 2.194/s e 1.568 erros; 20.000: 2.251/s e 5.221 erros; todos inválidos). Em eventos a 2.500/s: efetivo 2.272/s, p95 de 570 ms, CPU da API 111%, inválida. Fumaça pelo Compose (`k6-compare`, 20 clientes, 500/s, 10 s): válida nos dois modos. **Teto prático nesta máquina: cerca de 2.450 escritas/s**, saturado pela CPU da API (o Node da API satura um núcleo perto de 2.200 a 2.500 escritas/s; o banco, cerca de 2.500 queries/s, e o k6, abaixo de 1 GiB, não saturaram); 2.500/s não é atingido de forma válida. Memória total do Docker: no máximo 1,7 GiB | US-009-CA-03, CA-05, CA-09 |
| CI-COMPOSE | Subir do zero, na raiz, sem `make` e sem `.env`. Hoje só verificação manual: o comando único dos dois modos foi executado a partir da raiz e sem `.env` (corpo do commit `cf75ffd`; cargas grandes e hosts Linux não foram verificados), e `docker compose config --quiet` com arquivo de ambiente vazio passa e lista `k6` e `k6-compare` no perfil `tools`. **Não há job de CI** para isso | US-009-CA-06 |

### 5.7 Caos

Cenários executados com `CLIENTS=200` e `WRITES_PER_SECOND=10` por 60 s, com a falha injetada em t=20 s por `docker compose stop|restart` (`make chaos`). O invariante comum é a **convergência**:
ao final, após `settle` de 15 s, o conjunto `(id, version)` de cada cliente é igual ao do banco.

| ID | Falha | Resultado esperado |
| --- | --- | --- |
| CH-001 | `stop redis` por 5 s | `redis_subscriber_connected` vai a 0 e volta a 1; clientes recebem `reset`; `POST /tickets` segue respondendo 201 (com `events_published_total{result="error"}` > 0); convergência verdadeira; nenhum 5xx em `GET /tickets` |
| CH-002 | `restart api` | Clientes reconectam; os com cursor abaixo do novo piso recebem `reset`; convergência verdadeira; nenhuma duplicata na UI |
| CH-003 | `stop postgres` por 10 s | `/readyz` 503; `POST` e `GET /tickets` 503 `dependency_unavailable`; stream existente permanece aberto (heartbeat continua); recuperação em < 30 s (alvo); convergência verdadeira |

A lógica de observação e avaliação dos três cenários é testada em `bench/test/integration/chaos.test.ts` (8 testes, contra a API simulada). A execução contra a stack real é manual e não foi registrada em 30/11/2026.

Fora do invariante, por ser limitação declarada: processo da API morrendo entre o commit e o `PUBLISH` (dual write). O teste IT-016 (opcional, v0.2) o prova e documenta a divergência até o resync. O ID IT-015 pertence ao teste do rótulo `kind`.

## 6. Catálogo de testes e rastreio aos critérios

Convenção: um ID "marcado" aparece no nome do teste ou no cabeçalho do arquivo e é localizável com `grep`. Um ID "de catálogo" (coluna **Marca** = não) nomeia um grupo de testes que ainda não carrega o ID no código; ele é identificado pelo arquivo. Marcar os testes que faltam é a dívida D-15 (`08`).

### 6.1 Unitários e de propriedade

| ID | Verifica | Critério ou requisito | Arquivo | Marca |
| --- | --- | --- | --- | --- |
| UT-001 | `push` mantém ordem por `id` e ignora duplicata | RF-003, RN-001 | `apps/api/test/unit/replayBuffer.test.ts` | sim |
| UT-002 | Evicção por janela eleva o piso até o `id` evictado | RF-003 (US-002-CA-04) | idem | sim |
| UT-003 | Evicção por `maxEvents` eleva o piso | RF-003 | idem | sim |
| UT-004 | `since(lastId)` com `lastId >= piso` devolve `id > lastId − overlap` em ordem | US-002-CA-02 | idem | sim |
| UT-005 | `since(lastId)` com `lastId < piso` devolve `reset` | US-002-CA-04 | idem | sim |
| UT-006 | `raiseFloor` remove eventos ≤ piso e nunca reduz o piso | RF-003, ADR 0004 | idem | sim |
| UT-010 | Frame `ticket`: `id`, `event`, `data` em uma linha, linha em branco final | RF-002, CT-004 | `apps/api/test/unit/sseFrame.test.ts` | sim |
| UT-011 | Frames `retry`, `ready` e `reset` (este sem `id:`) | RF-003 | idem | sim |
| UT-012 | Heartbeat `: hb` e terminação correta | RF-009 | idem | sim |
| UT-020 | Config da API: padrões, faixas e falha de partida em valor inválido | RNF-005 | `apps/api/test/unit/config.test.ts` | sim |
| UT-030 | Parse de `since`, `limit`, `lastEventId` (inteiro ≥ 0, limites 1 a 500) | RF-006 (RF-006-CA-01) | `apps/api/test/unit/cursor.test.ts` | sim |
| UT-040 | Schemas de criação e atualização (limites 1, 120, 2000; campo desconhecido) | RF-005 (RF-005-CA-02) | `apps/api/test/unit/ticket.test.ts` | sim |
| UT-041 | Todas as transições da RN-007 (válidas e inválidas) | RF-005 (RF-005-CA-03) | idem | sim |
| UT-050 | `applyTicket` ignora evento repetido | US-002-CA-03, RF-011 | `apps/web/src/domain/ticketStore.test.ts` | sim |
| UT-051 | `applyTicket` ignora versão menor | RF-011 | idem | sim |
| UT-052 | Ordenação da lista exibida | US-002-CA-01 | idem | sim |
| UT-053 | Parse do intervalo de polling (padrão 2000; inválido volta ao padrão; limites 250 e 60000) | US-004-CA-01, CA-03, RF-001 | `apps/web/src/domain/pollingInterval.test.ts` | sim |
| UT-060 | Percentil por rank mais próximo | RNF-002 | `bench/test/unit/percentile.test.ts` | sim |
| UT-061 | Redução, mediana e intervalo; validade RN-008; vereditos | US-001-CA-01, CA-04, RF-004 | `bench/test/unit/reduction.test.ts`, `validity.test.ts`, `report.test.ts` | sim |
| UT-062 | `report.md` traz parâmetros, hardware, ambos os modos e execuções inválidas | US-001-CA-01, CA-03, RF-008 | `bench/test/unit/report.test.ts` | sim |
| UT-063 | Preflight: mensagem de pré-requisito e código de saída 2 | US-001-CA-02, RF-008 | `bench/test/unit/preflight.test.ts` | sim |
| UT-070 | Parser do formato de exposição Prometheus (HELP/TYPE, rótulos com escape, `+Inf`, `NaN`) com `/metrics` real como fixture | US-006-CA-01 | `apps/web/src/domain/prometheus.test.ts` | não |
| UT-071 | Taxa por diferença de contadores, sem valor negativo após reinício | US-006-CA-05 | `apps/web/src/domain/telemetry.test.ts` | não |
| UT-072 | Quantil de histograma por interpolação sobre a diferença entre duas coletas (poucos dados, `+Inf`) | US-006-CA-01 | `apps/web/src/domain/histogram.test.ts` | não |
| UT-073 | Buffer circular de séries com teto de 15 minutos | US-006-CA-05 | `apps/web/src/domain/ringBuffer.test.ts` | não |
| UT-074 | Limiares iguais aos de `alerts.yml` e saúde geral | US-006-CA-04 | `apps/web/src/domain/thresholds.test.ts`, `apps/web/src/test/alerts.test.ts` | não |
| UT-075 | Coleta: erro, estado "sem dados", recuperação, pausa e retomada sem perder o histórico, coleta contínua com a aba oculta (mesmo com temporizador estrangulado) e coleta imediata ao voltar, limpeza ao desmontar | US-006-CA-03 | `apps/web/src/lib/useTelemetry.test.tsx` | não |
| UT-076 | Componentes de gráfico: N pontos, tooltip por teclado, tabela alternativa, "sem dados" nunca 0 | US-006-CA-04, CA-06 | `apps/web/src/charts/charts.test.tsx`, `apps/web/src/features/telemetry/telemetry.test.tsx` | não |
| UT-077 | Latência de entrega medida no cliente (p50, p95) e eventos/s | US-006-CA-09 | `apps/web/src/domain/delivery.test.ts`, `apps/web/src/lib/useDeliveryStats.test.tsx` | não |
| UT-078 | A coleta de `/metrics` não entra no contador de requisições do painel | US-006-CA-08 | `apps/web/src/lib/requestCounter.test.tsx` | não |
| UT-079 | Formatação pt-BR de valores e unidades; eixos sem rótulo repetido | US-006-CA-01 | `apps/web/src/domain/format.test.ts`, `chartMath.test.ts` | não |
| UT-080 | View-model da telemetria: sete KPIs, estados, textos, janelas e limiares sem renderizar a página | US-007-CA-04, CA-05 | `apps/web/src/features/telemetry/telemetryView.test.ts`, `TelemetryPage.test.tsx` | não |
| UT-081 | KPI: altura fixa, estados ok, atenção e crítico, sem chip em ok, "sem dados" | US-007-CA-04 | `apps/web/src/ui/patterns/kpiCard.test.tsx` | sim |
| UT-082 | DataTable: cabeçalho fixo, limite de linhas, rolagem interna por teclado | US-007-CA-01 | `apps/web/src/ui/patterns/dataTable.test.tsx` | sim |
| UT-083 | Abas: ARIA, teclado, painel oculto não focável | US-007-CA-07 | `apps/web/src/ui/tabs.test.tsx` | sim |
| UT-084 | Referência do benchmark lida de `benchmark-reference.json` com data e hardware, sem inventar número | US-007-CA-03 | `apps/web/src/features/compare/compareView.test.ts`, `compare.test.tsx` | não |
| UT-085 | KPIs por tipo (`kind`) e fluxo do evento | US-007-CA-09 | `apps/web/src/features/telemetry/telemetryView.test.ts`, `apps/web/src/features/tickets/ticketsPage.test.tsx` | não |
| GATE-BUNDLE | Orçamento de JavaScript e CSS, ordem das camadas CSS e ausência de `.map` | US-007-CA-08, RNF-009 | `apps/web/src/test/bundleCheck.test.ts` e `apps/web/scripts/check-bundle-size.mjs` | não |
| UT-090 | `kind` derivado da rota, do método, de `since` e do cabeçalho; consultas nomeadas mapeadas | US-007-CA-09, RF-014 | `apps/api/test/unit/kind.test.ts` | sim |
| UT-091 | Carga de demonstração: taxa (até 2.500/s) e duração nunca passam dos tetos, ritmo pelo relógio, término sozinho | US-008-CA-03 | `apps/web/src/domain/demoLoad.test.ts` | sim |
| UT-092 | Mistura de cerca de 70% POST e 30% PATCH, com semente fixa; PATCH só em ids da execução | US-008-CA-02 | idem | sim |
| UT-093 | Sem ticket da execução, a escrita cai para POST; título com acentuação | US-008-CA-02 | idem | sim |
| UT-094 a UT-096 | Três erros consecutivos param a carga; no máximo 64 em voo, excedente descartado e contado, nunca enfileirado (propriedade incluída); parar, aba oculta e desmontar encerram uma vez, guardando o primeiro motivo | US-008-CA-03, CA-05 | idem | sim |
| UT-097 | Textos do resumo em pt-BR (pedido, efetivo, enviadas, descartadas e com erro; "limite de 100.000 escritas"); taxas e tempo restante formatados | US-008-CA-01 | idem | sim |
| UT-098 | Campo personalizado: inteiro de 1 a 2.500, nada mais (propriedade incluída) | US-008-CA-03 | idem | sim |
| UT-099 | Taxa efetiva e descartes: o que o navegador não envia é contado como descartado e entra na taxa efetiva; média de cerca de 2 s; fim ao atingir 100.000 escritas por execução (motivo `limit`); dica de faixa depois de 3 s abaixo de 80% do pedido; relógio parado perdoa a dívida, sem rajada | US-008-CA-03, CA-08 | `apps/web/src/domain/demoLoad.test.ts` | sim |
| UT-101 | Sessão do shell: uma coleta e uma execução acima das rotas, preferências (janela, eixo, pausa, aba, intensidade e último valor válido do campo), execução compartilhada entre rotas, aba oculta sem parar nada, resumo que sai do cabeçalho, anúncio só em primeiro plano; pacing que recupera o atraso de um temporizador estrangulado com a aba oculta (`HIDDEN_CATCH_UP_MS`) sem passar dos tetos | US-008-CA-09 a CA-15 | `apps/web/src/app/session.test.tsx` (16), `lib/useDemoLoad.test.tsx` (5), `domain/telemetryPrefs.test.ts` (3) e `domain/demoLoad.test.ts` | não |
| UT-102 | Estados por janela: `droppedDelta` e `rejectedDelta` (aumento por coleta, reinício vira "sem dado", `shutdown` fora), `sumRecent(60 s)` nos limiares `sseDroppedLastMinute` e `sseRejectedLastMinute`, estado que volta a ok depois de um minuto | US-006-CA-10 | `apps/web/src/domain/telemetry.test.ts`, `thresholds.test.ts` | não |
| UT-100 | Componente `DemoLoadControl`: nunca inicia sozinho, escritas reais em UTF-8, parada com resumo, aba oculta, desmontar, desabilitado com a API doente, anúncio educado (início, fim, erro e dica de limite uma vez), campo personalizado e mensagem de faixa, sem `style` em linha | US-008-CA-01, CA-04, CA-05, CA-06, CA-07, CA-08 | `apps/web/src/features/demo-load/demoLoad.test.tsx` (17 testes) | não |

Arquivos de unitários do web sem ID próprio no catálogo, que sustentam o restante: `app/app.test.tsx` (rotas e tema), `lib/api.test.ts` (cliente HTTP e cabeçalho `x-pve-kind`), `lib/useTicketsEvents.test.tsx` e `lib/useTicketsPolling.test.tsx` (modos A e B), `domain/resetPolicy.test.ts` (jitter e limite de resets, T-15), `domain/types.test.ts` (validação de payloads), `domain/config.test.ts` (variáveis `VITE_*`), `ui/ui.test.tsx` (primitivas), `features/tickets/tickets.test.tsx` (tabela, escape de HTML, ST-002), `features/compare/compare.test.tsx` e `compareView.test.ts`. Unitários do bench sem ID: `config.test.ts` e `harness-parts.test.ts`. API sem ID: `errors.test.ts` e `seed.test.ts`.

### 6.2 Integração

| ID | Verifica | Critério ou requisito | Arquivo |
| --- | --- | --- | --- |
| IT-001 | `POST /tickets` grava, responde 201 e publica `ticket.created` em `tickets.changed` | RF-002, RF-005-CA-01 | `apps/api/test/integration/tickets.test.ts` |
| IT-002 | `PATCH` incrementa `version` e renova `changeSeq`; 404 inexistente; 409 transição inválida | RF-005, RF-005-CA-03 | idem |
| IT-003 | `GET /tickets?since` só devolve mudanças após o cursor, em ordem, com `hasMore` correto | RF-006, RF-006-CA-01 | idem |
| IT-004 | `GET /tickets` sem `since` devolve o snapshot e o cursor | RF-006 | idem |
| IT-005 | Evento chega ao cliente SSE em < 1 s após `POST` | US-002-CA-01, RF-002 | `apps/api/test/integration/timing/delivery.test.ts` |
| IT-006 | Reconexão com `Last-Event-ID` reenvia os eventos perdidos | US-002-CA-02, RF-003 | `sse.test.ts` |
| IT-007 | Cursor fora da janela produz `reset` | US-002-CA-04, RF-003 | idem |
| IT-008 | Queda e volta do subscriber sobe o piso e envia `reset` | RF-003, RISK-02 | idem |
| IT-009 | Acima de `SSE_MAX_CONNECTIONS`: 503 com `Retry-After`; as demais seguem | US-005-CA-01, RF-009 | idem |
| IT-010 | Cliente lento é derrubado e `sse_clients_dropped_total{reason="slow"}` incrementa | US-005-CA-02, RF-009 | idem |
| IT-011 | `/readyz` reflete Postgres e Redis; `/metrics` expõe todas as métricas do catálogo | RF-010, RNF-005 | `apps/api/test/integration/health.test.ts` |
| IT-012 | Migrações são idempotentes e o gatilho `tickets_touch` garante o invariante mesmo com `UPDATE` direto | RF-005, RNF-005 | `apps/api/test/integration/db.test.ts` |
| IT-013 | Mensagem malformada no canal é descartada e contada, sem derrubar o subscriber | RNF-005 | `sse.test.ts` |
| IT-014 | `expectedVersion` divergente devolve 409 `version_conflict` | RF-005 | `tickets.test.ts` |
| IT-015 | Rótulo `kind` em `http_requests_total` e `db_queries_total`; `/tickets/:id`, health e métricas são `other`; cardinalidade limitada à lista fechada; preflight CORS libera `x-pve-kind` só para origens permitidas | RF-014, US-007-CA-09 | `apps/api/test/integration/metricsKind.test.ts` (4 testes) |
| IT-016 | **Planejado (v0.2):** escrita dupla (queda entre commit e `PUBLISH`) e a divergência até o resync | RISK-05, D-03 | (não existe) |

### 6.3 Contrato, E2E, observabilidade

| ID | Verifica | Critério ou requisito | Arquivo |
| --- | --- | --- | --- |
| CT-001 | Lint do OpenAPI | RF-005, RF-006, RF-014 | comando `redocly lint` |
| CT-002 | Respostas conformes ao schema | RF-005, RF-006, RF-010 | `apps/api/test/contract/contract.test.ts` (10 testes) |
| CT-003 | Erros em `problem+json` com `code` e `requestId` | RF-005 | idem |
| CT-004 | Contrato dos frames SSE | RF-002, RF-003 | idem |
| E2E-001 | `/events`: ticket criado aparece em < 1 s | US-002-CA-01, RNF-002 | `e2e/tests/events.spec.ts` |
| E2E-002 | Rede cai por 10 s e volta: tickets do intervalo aparecem sem duplicar, por replay | US-002-CA-02 | `reconnect.spec.ts` |
| E2E-003 | Evento duplicado: a lista não duplica | US-002-CA-03 | `events.spec.ts` |
| E2E-004/005 | `/polling` emite uma requisição por intervalo (2000 ms por padrão; `E2E_POLL_INTERVAL_MS` ajusta) | US-004-CA-01, CA-02 | `polling.spec.ts` |
| E2E-TEL-001 | `/` abre `/comparacao`, a navegação leva a `/telemetry` com a pílula de saúde; rota desconhecida cai na inicial | US-006-CA-01, US-007-CA-05 | `telemetry.spec.ts` |
| E2E-TEL-002 | Sete KPIs em ordem de leitura, fluxo do evento, quatro gráficos e os gráficos das abas desenham SVG; placares removidos ficam ausentes | US-006-CA-01, US-007-CA-05 | idem |
| E2E-TEL-003 | Criar tickets pela API eleva as escritas do fluxo do evento | US-006-CA-02 | idem |
| E2E-TEL-004 | Todo gráfico tem tabela alternativa com a mesma série | US-006-CA-06 | idem |
| E2E-TEL-005 | Troca da janela de tempo e pausa da coleta | US-006-CA-05 | idem |
| E2E-TEL-006 | Tooltip do gráfico abre pelo teclado | US-006-CA-06 | idem |
| E2E-TEL-007 | `/polling` e `/events` seguem funcionando e mostram os KPIs de entrega | US-006-CA-09 | idem |
| E2E-TEL-008 | Abas de detalhe trocam por clique e por teclado | US-007-CA-05, CA-07 | idem |
| E2E-TEL-009 | Derrubadas acumuladas desde o início da API nunca degradam a saúde; só uma derrubada no último minuto o faz, e as linhas "desde o início da API" não têm estado | US-006-CA-10 | idem |
| E2E-009a | O histórico (número de pontos) e a carga sobrevivem à troca de rota, e o indicador do cabeçalho aparece em todas as rotas | US-008-CA-09, CA-10 | `persistence.spec.ts` |
| E2E-009b | Uma execução compartilhada entre `/comparacao` e `/telemetry`, com Parar no cabeçalho de qualquer rota | US-008-CA-15, CA-10 | idem |
| E2E-009c | Com a aba do navegador oculta a carga continua, a coleta continua e há coleta imediata ao voltar | US-008-CA-11 | idem |
| E2E-009d | Janela, eixo, pausa e aba de Detalhes sobrevivem à troca de rota; trocar de aba não perde dados | US-008-CA-12 | idem |
| E2E-009e | Recarregar a página limpa o histórico (só memória, por desenho) | US-008-CA-13 | idem |
| E2E-009f | O controle de carga guarda a escolha do usuário: uma execução personalizada de 20/s aparece como tal no outro controle e depois do Parar | US-008-CA-12, CA-15 | idem |
| E2E-007a | `/comparacao` mostra os dois transportes lado a lado, cada um conectado e carregado | US-007-CA-02 | `compare.spec.ts` |
| E2E-007b | Um ticket criado para os dois acende em eventos em menos de 1 s e em polling em até um intervalo mais 1 s | US-007-CA-02 | idem |
| E2E-007c | O contador do polling sobe sozinho enquanto o de eventos não | US-007-CA-02 | idem |
| E2E-007d | O cartão de referência mostra os números do relatório e não se move com os dados ao vivo | US-007-CA-03 | idem |
| E2E-007e | A página de comparação é operável por teclado | US-007-CA-07 | idem |
| E2E-008a | A carga nunca começa sozinha: nenhuma escrita enviada pela página; Normal vem marcada; a ajuda diz "tickets reais" e cita `make bench` | US-008-CA-07 | `demoLoad.spec.ts` |
| E2E-008b | Em `/telemetry` a carga enche o fluxo e para de vez: sem novas escritas depois do resumo | US-008-CA-01, CA-05 | idem |
| E2E-008c | Em `/comparacao` as linhas novas acendem nos dois painéis e os contadores dos painéis não são distorcidos | US-008-CA-04 | idem |
| E2E-008d | O controle funciona por teclado (Enter inicia, Espaço para) | US-008-CA-06 | idem |
| E2E-008e | A região viva é educada e só muda no início e no fim | US-008-CA-06 | idem |
| E2E-008f | Taxa personalizada de 20/s escreve perto do pedido e nunca acima do teto | US-008-CA-03 | idem |
| E2E-008g | `/telemetry` e `/comparacao` cabem em uma tela com o campo personalizado aberto, em 1440x900 e 1920x1080 | US-008-CA-06 | idem (4 testes) |
| E2E-008h | Taxa personalizada alta (1.000/s): a tela mostra "pedido" e "efetivo", o resumo conta enviadas, descartadas e com erro, e Parar encerra | US-008-CA-03, CA-08 | idem |
| E2E-LAYOUT | Sem rolagem em 1440x900 e 1920x1080, nos dois temas, em `/comparacao`, `/polling`, `/events` e em cada aba de `/telemetry`; tabelas com 100 tickets rolam por dentro; abaixo de 1280x760 e com zoom de 200% a página rola sem cortar | US-007-CA-01, CA-06, RNF-009 | `layout.spec.ts` (35 testes) |
| E2E-TEXT | Nenhum texto cortado (`scrollWidth <= clientWidth + 1`) em KPIs, cabeçalhos, cartões de gráfico e colunas, nas quatro rotas e abas, em 1440x900 e 1920x1080, nos dois temas; truncamento só com `data-truncate`, reticências e texto completo em `title` ou aria; o aviso de honestidade de `/comparacao` aparece inteiro, sem hover | US-007-CA-01, CA-07 |
| E2E-A11Y | axe sem violação séria ou crítica em cada rota e aba, nos dois temas; troca de tema; sem violação de CSP; fontes e scripts só da mesma origem | US-007-CA-07, RNF-009 | `a11y.spec.ts` (19 testes) |
| OT-001 | Grafana sobe com datasource e dashboard "Polling vs Events" provisionados (consulta à API do Grafana) | US-003-CA-01, RF-007 | `ops.spec.ts` |
| OT-002 | Alvos do Prometheus (`api`, `postgres-exporter`, `redis-exporter`, `cadvisor`) em `up`; consultas do dashboard devolvem dados | US-003-CA-02, CA-03, RF-007 | idem |
| OT-003 | `promtool check rules infra/prometheus/alerts.yml` sem erros | RNF-005 | passo do job `e2e` (não é teste Playwright) |

### 6.4 Carga, caos, segurança

| ID | Verifica | Critério ou requisito |
| --- | --- | --- |
| LT-001 | `make bench-ci` gera `results/report.md` com queries/s, CPU do banco e P95 dos dois modos (testado contra API simulada em `bench/test/integration/orchestrator.test.ts`; a execução real é o job `bench-ci`) | US-001-CA-01, RNF-003 |
| LT-002 | Docker parado: mensagem de pré-requisito e saída ≠ 0 | US-001-CA-02 |
| LT-003 | `CLIENTS=5000`: relatório registra o parâmetro e o bench conclui (manual, não executado) | US-001-CA-03 |
| LT-004 | Redução ≥ 90% (execução completa): 96,1% em `results/example-report.md` | RNF-001 |
| LT-005 | P95 de entrega < 200 ms no modo eventos (execução completa): 45 ms | RNF-002 |
| LT-006 | Contagens de queries concordam em ≤ 5% | RNF-001, RN-008 |
| LT-007 | Execução com menos de 99% de clientes conectados é marcada INVÁLIDA e não recebe PASS | US-001-CA-04, RN-008 |
| CH-001 | Redis cai sob carga | RF-003, RISK-02 |
| CH-002 | API reinicia sob carga | RF-003 |
| CH-003 | Postgres cai sob carga | RF-010 |
| ST-001 | Corpo acima de `BODY_LIMIT_BYTES` devolve 413 | RNF-004 |
| ST-002 | Título com HTML e script é armazenado e renderizado escapado no front | RNF-004 |
| ST-003 | Origem fora de `CORS_ORIGINS` não recebe cabeçalhos CORS | RNF-004 |
| ST-004 | Cabeçalhos de segurança da resposta (ver `05`) | RNF-004 (coberto por E2E-A11Y no CSP; cabeçalhos do nginx sem teste dedicado) |
| ST-005 | `since=1;DROP TABLE tickets` devolve 400 e a tabela permanece | RNF-004 |
| ST-006 | Esgotar conexões SSE não impede `GET /healthz` | RF-009, RNF-004 |
| ST-007 | gitleaks sem achados (job `security`) | RNF-004 |
| ST-008 | Trivy sem vulnerabilidade crítica nas imagens. **Não implementado no CI em 30/11/2026** (v0.2) | RNF-004 |
| ST-009 | `Last-Event-ID: abc` e `lastEventId=-1` devolvem 400 `invalid_cursor` | RNF-004 |
| ST-010 | Conectado como `pve_app`, `DELETE`, `DROP TABLE` e `CREATE TABLE` são negados | RNF-004 (T-14) |

### 6.5 Critério → teste, por história

Esta é a prova da cobertura inversa citada em `01`. "Lacuna" significa critério sem teste automatizado hoje.

| Critério | Testes | Lacuna |
| --- | --- | --- |
| US-001-CA-01 | LT-001, UT-061, UT-062; `results/example-report.md` | |
| US-001-CA-02 | UT-063, LT-002 | |
| US-001-CA-03 | LT-003 | Não executado |
| US-001-CA-04 | UT-061, LT-007 | |
| US-002-CA-01 a CA-04 | IT-005; IT-006, E2E-002; UT-050, E2E-003; IT-007, UT-005 | |
| US-003-CA-01, CA-03 | OT-001, OT-002 | |
| US-003-CA-02 | OT-002 (parcial) | Carga de 200 clientes sem teste dedicado |
| US-004-CA-01 a CA-03 | E2E-004/005, UT-053 | |
| US-005-CA-01, CA-02 | IT-009, IT-010, ST-006 | |
| US-006-CA-01 | E2E-TEL-001, E2E-TEL-002, UT-070, UT-072 | |
| US-006-CA-02 | E2E-TEL-003 | |
| US-006-CA-03 | UT-075 | Sem E2E com a API derrubada |
| US-006-CA-10 | UT-102, E2E-TEL-009 | |
| US-006-CA-04 | UT-074, UT-076 | |
| US-006-CA-05 | UT-071, UT-073, E2E-TEL-005 | |
| US-006-CA-06 | UT-076, E2E-TEL-004, E2E-TEL-006, E2E-A11Y | |
| US-006-CA-07 | E2E-LAYOUT (1100x700 e 720x450) | 375 e 768 px só verificados manualmente em 30/11/2026 |
| US-006-CA-08 | UT-078, E2E-007c | |
| US-006-CA-09 | UT-077, E2E-TEL-007 | |
| US-007-CA-01 | E2E-LAYOUT, UT-082 | |
| US-007-CA-02 | E2E-007a, E2E-007b, E2E-007c | |
| US-007-CA-03 | E2E-007d, UT-084 | |
| US-007-CA-04 | UT-081, UT-080 | |
| US-007-CA-05 | UT-080, E2E-TEL-002, E2E-TEL-008 | |
| US-007-CA-06 | E2E-LAYOUT | |
| US-007-CA-07 | E2E-A11Y, E2E-007e, UT-083 | |
| US-007-CA-08 | GATE-BUNDLE; verificação `.map` no `Dockerfile` do web | |
| US-007-CA-09 | UT-090, IT-015, UT-085 | |
| US-008-CA-01 | E2E-008b, UT-100 | |
| US-008-CA-02 | UT-092, UT-093 | |
| US-008-CA-03 | UT-091, UT-094 a UT-096, UT-098, E2E-008f | |
| US-008-CA-08 | UT-099, UT-100, E2E-008h, E2E-TEXT | |
| US-008-CA-09 a CA-15 | UT-101, E2E-009a a E2E-009f, E2E-TEXT, E2E-LAYOUT | CA-13 (F5 limpa) e CA-14 (limites) também por UT-091 a UT-099 e E2E-009e |
| US-008-CA-04 | E2E-008c, UT-100 | |
| US-008-CA-05 | UT-094 a UT-096, E2E-008b, E2E-009b | |
| US-008-CA-06 | UT-100, E2E-008d, E2E-008e, E2E-008g, E2E-A11Y | |
| US-008-CA-07 | E2E-008a, UT-100 | |
| US-009-CA-01 | K6-003 a K6-006, K6-009, K6-SMOKE | Sem teste automatizado do fluxo ponta a ponta no CI |
| US-009-CA-02 | K6-001; revisão do `compose` (somente leitura, `cap_drop`, `no-new-privileges`, `user`) | Propriedades do contêiner sem teste automatizado |
| US-009-CA-03 | K6-001, K6-002 | |
| US-009-CA-04 | (comportamento de `setup()` e de `compare.sh`) | Sem teste automatizado |
| US-009-CA-05 | K6-007, K6-008, K6-009 | |
| US-009-CA-06 | CI-COMPOSE | Manual; sem job de CI |
| US-009-CA-07 | K6-SMOKE (modo único) | Sem teste automatizado |
| US-009-CA-08 | K6-010 | |
| RF-005-CA-01 a CA-03, RF-006-CA-01 | IT-001, IT-002, IT-003, UT-040, UT-041, CT-002, CT-003 | |

## 7. Metas de cobertura

| Escopo | Meta | Medição em 30/11/2026 (linha "All files" do `test:unit`) |
| --- | --- | --- |
| `apps/api/src/domain/**` | ≥ 70% de linhas, ramos, funções e instruções (alvo interno: 90% no `ReplayBuffer`) | instruções 93,67%, ramos 91,92%, funções 100%, linhas 95,31% |
| `apps/web/src/domain/**` e `apps/web/src/features/**/*View.ts` | ≥ 70% | instruções 99,03%, ramos 95,50%, funções 99,19%, linhas 99,68% |
| `bench/src/stats/**` e `bench/src/report/**` | ≥ 70% | instruções 100%, ramos 99,27%, funções 100%, linhas 100% |
| `k6/lib/**` | Sem meta numérica (lógica coberta por K6-001 a K6-014) | Cobertura não medida |
| Adaptadores (`db`, `events`, `http`) | Sem meta numérica; coberto por IT-001 a IT-015 | Relatório informativo |

Configuração (por pacote, `vitest.config.ts`; no web o `include` também lista os view-models `src/features/**/*View.ts`):

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 70, branches: 70, functions: 70, statements: 70 },
    },
  },
});
```

Cobertura de linha não é critério de qualidade suficiente: os invariantes do `ReplayBuffer` são protegidos pelos testes de propriedade (PT-002) e o
contrato SSE pelo CT-004, que independem da métrica.

## 8. Portões de CI

Cada portão é um job do workflow `.github/workflows/ci.yml` (definição completa em `07`). Um PR só é mesclado com todos verdes. **Nenhum destes jobs rodou no GitHub até 30/11/2026**: o CI foi bloqueado por falha de pagamento ou limite de gastos da conta (AD-18). Tudo abaixo foi executado localmente com os mesmos comandos.

| Job | Conteúdo | Falha quando | Testes |
| --- | --- | --- | --- |
| `lint` | ESLint, Prettier (`--check`), commitlint (somente PR) | Qualquer violação | Qualidade |
| `typecheck` | `tsc --noEmit` em cada pacote | Qualquer erro | Qualidade |
| `unit` | `pnpm -r run test:unit` com cobertura; envia `lcov.info` como artefato | Teste falho ou cobertura < 70% no domínio | UT, PT |
| `integration` | `pnpm -r run test:integration` (API com Testcontainers; bench com API simulada) | Teste falho | IT, ST-001, ST-003, ST-005, ST-006, ST-009, ST-010, CH (lógica) |
| `contract` | `redocly lint` e `test:contract` (Ajv) | Lint ou conformidade falha | CT |
| `build` | `pnpm -r run build` (inclui o **portão de bundle** do web: JS inicial ≤ 130 kB gzip, CSS ≤ 8 kB gzip, camadas CSS na ordem, sem `.map`) e build das imagens Docker (o `Dockerfile` do web falha se houver `.map` na imagem) | Build falha ou orçamento estoura | GATE-BUNDLE, compilação |
| `e2e` | Depende de `build`. `make up`, instala o Chromium, roda o script `test` (130 testes, **incluindo axe, CSP, layout e ajuste de texto**), `test:ops` (OT-001 e OT-002) e `promtool` (OT-003); anexa `e2e/test-results/` | Teste falho | E2E, E2E-A11Y, E2E-LAYOUT, OT |
| `bench-ci` | Depende de `build`. `make bench-ci` com `BENCH_ENFORCE=true`; artefato `results/` | Veredito FAIL ou INCONCLUSIVO, ou ausência do relatório | LT-001, LT-006, LT-007 |
| `security` | `pnpm audit --prod --audit-level=high` e gitleaks | Achado acima do limiar | ST-007 |

Outros workflows: `codeql.yml` (CodeQL em PR, `main` e semanal) e `release.yml` (em tag `v*.*.*`: lint, typecheck, unitários, build, notas do `CHANGELOG.md` e GitHub Release).

Lacunas dos portões, declaradas para não parecerem cobertura: o **k6** (`node --test k6/test`) não está em nenhum job (D-13); o **Trivy** e o **SBOM** previstos em `05` não estão no CI (ST-008, v0.2); o **CI-COMPOSE** (subir sem `make` e sem `.env`) não tem job; o `e2e` usa `make up` e, portanto, o `.env` copiado de `.env.example`.

Workflow noturno (`nightly.yml`, v0.2): `CLIENTS=5000` (LT-003), execução completa (LT-004 e LT-005 como informação, sem bloquear) e caos (CH-001 a CH-003).

## 9. Política contra testes instáveis

- Nenhum `sleep` fixo para sincronizar: esperar por condição com timeout (`waitFor`, `next(timeoutMs)`, `expect.poll`).
- Teste de tempo (IT-005, E2E-001) usa limite com folga sobre o critério e registra a duração medida no relatório de teste.
- Um teste instável é quarentenado em até 2 dias com issue aberta e rótulo `flaky`; não se desliga sem issue.
- O bench do CI mede razões; limiares de CI são mais frouxos que os de laboratório (8.4 de `03`) por causa de runners compartilhados.
- Falha de teste de caos reexecuta uma vez; segunda falha reprova.
- **Primeiro, ache a causa.** Instabilidade geralmente é um teste que julga o ambiente, não o sistema. Só depois se discute folga de tempo.

### Caso real: E2E-008a e E2E-008b (30/11/2026, commit `6caaace`)

O que aconteceu: a primeira versão dos testes da carga de demonstração decidiam "a carga não começou sozinha" (008a) e "a carga parou de vez" (008b) comparando o **cursor global da API** (o maior `changeSeq` do banco) antes e depois. Esse cursor anda sempre que qualquer outro escritor grava: outra execução da suíte ou outra aba aberta na mesma API local. O resultado era um teste que falhava (ou passava por sorte) sem que a página tivesse feito algo.

O que foi feito: os testes passaram a contar **só o que a própria página envia**. `countWrites(page)` conta as requisições `POST` e `PATCH` que a página dispara para a API; `trackCreated(page)` guarda os ids dos tickets criados por ela e calcula o cursor apenas entre eles. A parada "de vez" é provada por duas medidas depois do resumo: a contagem da página não muda e o cursor dos tickets dela não avança.

Por que foi a correção certa e não uma folga maior: aumentar o tempo de espera só esconderia a dependência de um estado compartilhado. A correção removeu a dependência. A regra geral ficou no princípio 7 e vale para novos E2E: asserções sobre estado global compartilhado (cursor, contadores globais da API, totais de tabela) ficam proibidas quando a página sob teste tem como medir o seu próprio efeito.

Resultado: o commit registra 77 E2E passando localmente depois da mudança (hoje são 130 no script `test`, que passaram duas vezes seguidas em 30/11/2026). Como o CI nunca rodou (AD-18), a reincidência em runner compartilhado ainda não foi observada.

### Caso real: "mudo de aba e perco os dados" (30/11/2026)

O que aconteceu (relato do dono do projeto): ao iniciar o "Gerar carga" em `/telemetry` e navegar para outra rota, o histórico da telemetria zerava e a carga era cancelada; com a aba **do navegador** oculta, a carga parava e a coleta pausava. O estado vivia dentro da página: desmontar a página encerrava tudo.

Por que os testes não pegaram: cada E2E ficava em uma rota só. Os testes verificavam a página, não a **sessão**; nenhum navegava entre rotas com uma carga em andamento, e a aba oculta era, por desenho, um motivo de parada documentado e testado (o que provava um comportamento que o usuário não queria).

O que foi feito: o estado passou para o `SessionProvider`, acima das rotas (ADR 0013), e foram escritos os critérios US-008-CA-09 a CA-15 (CA-A a CA-G do relato) com `persistence.spec.ts` (E2E-009a a E2E-009f) e UT-101. O motivo de parada `hidden` foi removido.

O segundo caso, o **falso alarme permanente**: os estados "conexões derrubadas" e "recusadas (503)" eram calculados sobre o total acumulado desde o início da API, e uma única derrubada deixava o painel "Degradado" para sempre. A correção (UT-102, E2E-TEL-009) usa o aumento nos últimos 60 s. Uma varredura confirmou que nenhum outro estado usava contador acumulado.

Lições (valem para novos testes): (1) toda funcionalidade que o usuário espera manter ao trocar de tela tem um teste que **navega**; (2) estado de sessão e estado de página são decisões explícitas e testadas, não acidentes de onde o `useState` mora; (3) contador acumulado vira estado por janela, gauge por valor instantâneo (RN-012), e o teste cria o evento antigo, espera e verifica que o estado volta a ok.

## 10. Evidência de entrega

No fechamento de cada marco, a descrição do release lista, por critério de aceite, o ID do teste e o link da execução do CI (DoD do `01`). Os relatórios `results/report.md`
e `results/report.json` do release ficam anexados à tag. O `results/example-report.md` versionado é a referência (6 de 6 execuções válidas, redução de 96,1%, gerado em 30/11/2026) e não é editado à mão.
