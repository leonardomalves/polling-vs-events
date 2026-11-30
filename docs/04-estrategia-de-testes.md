# 04. Estratégia de testes

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Critérios de aceite em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md); contratos em
[`03-design-detalhado.md`](03-design-detalhado.md).

## 1. Princípios

1. **Todo critério de aceite tem pelo menos um teste automatizado** (ou, quando impossível, um procedimento manual registrado), e a tabela da seção 5 prova isso.
2. **O domínio é testado sem I/O.** Relógio, gerador de IDs e fontes de aleatoriedade são injetados; é daí que sai a cobertura ≥ 70% (RNF-006) e os testes de propriedade.
3. **Adaptadores são testados contra serviços reais** (Postgres 16 e Redis 7 em Testcontainers), nunca contra mocks do `pg` ou do `ioredis`: o que importa (SQL, `pg_stat_statements`, Pub/Sub) só existe no serviço real.
4. **O benchmark é um teste.** O bench reduzido roda no CI e falha o pipeline quando o veredito piora além dos limiares (RNF-003).
5. **Falhas conhecidas têm teste de caos.** As lacunas declaradas (RISK-02, escrita dupla, reinício) viram testes que provam o comportamento prometido: `reset` e convergência.

## 2. Pirâmide

| Nível | Prefixo | Ferramenta | Escopo | Proporção alvo | Onde roda |
| --- | --- | --- | --- | --- | --- |
| Unitário | `UT-` | Vitest | Domínio puro: `ReplayBuffer`, frames SSE, cursor, validação, transições, store do front, percentis, redução, relatório | ~55% dos testes | Job `unit` |
| Propriedade | `PT-` | Vitest + fast-check | Invariantes do `ReplayBuffer` e idempotência do store | ~5% | Job `unit` |
| Integração | `IT-` | Vitest + Testcontainers | API + Postgres + Redis reais, incluindo SSE | ~25% | Job `integration` |
| Contrato | `CT-` | `@redocly/cli`, Ajv, Vitest | OpenAPI e formato dos frames SSE | ~5% | Job `contract` |
| Ponta a ponta | `E2E-` | Playwright (Chromium) | Painel real contra a stack em compose | ~5% | Job `e2e` |
| Carga | `LT-` | Orquestrador do bench, k6 | Benchmark reduzido (CI) e completo (manual/noturno) | poucos, longos | Job `bench-ci`; workflow noturno |
| Caos | `CH-` | Scripts do bench + Docker | Redis, API e Postgres caindo sob carga | 3 cenários | Workflow noturno e `make chaos` |
| Segurança | `ST-` | Vitest, Trivy, gitleaks, pnpm audit | Entradas hostis, CORS, limites, segredos, imagens | misto | Jobs `integration` e `security` |
| Observabilidade | `OT-` | Compose + `promtool` | Dashboard e alertas provisionados, alvos do Prometheus | 3 verificações | Job `e2e` |

## 3. Dados e fixtures

| Item | Local | Descrição |
| --- | --- | --- |
| Fábricas | `apps/api/test/fixtures/factories.ts` | `makeTicket(overrides)`, `makeEvent(id, overrides)`; valores determinísticos |
| Relógio falso | `apps/api/test/fixtures/clock.ts` | `FakeClock` com `now()` e `advance(ms)`; injeta em `ReplayBuffer` |
| Semente de dados | `apps/api/src/db/seed.ts` | 200 tickets com PRNG semeado (`mulberry32`, semente 42) e transições válidas; `make seed` |
| Banco de integração | Testcontainers | Um contêiner Postgres por suíte; `TRUNCATE tickets` entre testes; migrações aplicadas pelo próprio migrador (IT-012) |
| Redis de integração | Testcontainers | Um contêiner Redis por suíte; canal exclusivo por teste via `EVENTS_CHANNEL` |
| Cliente SSE de teste | `apps/api/test/helpers/sseClient.ts` | Parser de frames em fluxo sobre `undici`; expõe `next(timeoutMs)`, `close()`, `lastEventId` |
| Fixtures de carga | `bench/src/seed.ts` | Mesma semente do `make seed`, quantidade por `BENCH_SEED_TICKETS` |
| Contrato | `apps/api/openapi.yaml` | Fonte única para lint e validação de resposta com Ajv |

## 4. Técnicas por tipo

### 4.1 Propriedade (fast-check)

PT-001, idempotência e comutatividade do store do front (RN-002):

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

PT-002, invariantes do `ReplayBuffer` (3 em 03, seção 7.4):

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

### 4.2 Contrato

- CT-001: `redocly lint apps/api/openapi.yaml` sem erros.
- CT-002: para cada operação, a resposta real é validada com Ajv contra o schema do `openapi.yaml` (cobre `Ticket`, `TicketPage`, `Readiness`).
- CT-003: todo erro (400, 404, 409, 413, 415, 500 provocado) responde `application/problem+json` com `code` do enum e `requestId`.
- CT-004: frames SSE (`ready`, `ticket`, `reset`) validados contra os schemas `TicketEvent` e dos payloads de `ready` e `reset`; `reset` não carrega `id:`.

### 4.3 Integração (resumo do comportamento verificado)

As asserções de tempo usam folga explícita e relógio real; testes de tempo ficam isolados em `integration/timing` para facilitar a reexecução controlada (política de flaky na seção 8).

### 4.4 Ponta a ponta

Playwright com Chromium contra a stack do Compose (`make up`). Para simular a queda de rede (E2E-002), `context.setOffline(true)` **não serve**: validado na implementação, o Chromium não derruba a conexão SSE já aberta nesse modo, e o ticket criado durante a "queda" chegou ao navegador (o teste não provava nada). A técnica adotada é o proxy TCP de teste (`e2e/support/flakyProxy.ts`): o navegador sobe com esse proxy (`--proxy-bypass-list=<-loopback>`), e o teste corta todos os sockets e recusa novas conexões por 10 s. Resultado esperado e verificado: nada chega durante a queda, tudo chega uma vez ao voltar, e sem recarregar o snapshot (replay, não `reset`). E2E-003 publica o mesmo evento duas vezes direto no
Redis (`redis-cli PUBLISH`), com o JSON de um ticket real, e verifica uma única linha na tabela.

### 4.5 Carga e benchmark

- LT-001 (CI): `make bench-ci` com o perfil `ci` (8.4 de `03`); o job falha se `report.md` não existir, se faltar algum modo ou se `BENCH_ENFORCE` reprovar.
- LT-002: com `DOCKER_HOST=unix:///nonexistent` (ou Docker parado), `make bench` imprime o pré-requisito ausente e sai com código 2.
- LT-003 (noturno ou manual): `CLIENTS=5000 make bench`; verifica que o `report.md` registra `CLIENTS = 5000` na seção de parâmetros e que o processo conclui sem *timeout*. Não exige PASS dos vereditos.
- LT-004: veredito de RNF-001 (redução ≥ 90%) na execução completa.
- LT-005: veredito de RNF-002 (P95 < 200 ms) na execução completa.
- LT-006: discrepância entre `pg_stat_statements` e `db_queries_total` ≤ 5% em todas as repetições válidas (parte da validade, RN-008).

### 4.6 Caos

Cenários executados com `CLIENTS=200` e `WRITES_PER_SECOND=10` por 60 s, com a falha injetada em t=20 s por `docker compose stop|restart`. O invariante comum é a **convergência**:
ao final, após `settle` de 15 s, o conjunto `(id, version)` de cada cliente é igual ao do banco.

| ID | Falha | Resultado esperado |
| --- | --- | --- |
| CH-001 | `stop redis` por 5 s | `redis_subscriber_connected` vai a 0 e volta a 1; clientes recebem `reset`; `POST /tickets` segue respondendo 201 (com `events_published_total{result="error"}` > 0); convergência verdadeira; nenhum 5xx em `GET /tickets` |
| CH-002 | `restart api` | Clientes reconectam; os com cursor abaixo do novo piso recebem `reset`; convergência verdadeira; nenhuma duplicata na UI |
| CH-003 | `stop postgres` por 10 s | `/readyz` 503; `POST` e `GET /tickets` 503 `dependency_unavailable`; stream existente permanece aberto (heartbeat continua); recuperação em < 30 s (alvo); convergência verdadeira |

Fora do invariante, por ser limitação declarada: processo da API morrendo entre o commit e o `PUBLISH` (dual write). O teste IT-015 (opcional, v0.2) o prova e documenta a divergência até o resync.

## 5. Catálogo de testes e rastreio aos critérios

### 5.1 Unitários e de propriedade

| ID | Verifica | Critério ou requisito |
| --- | --- | --- |
| UT-001 | `push` mantém ordem por `id` e ignora duplicata | RF-003, RN-001 |
| UT-002 | Evicção por janela eleva o piso até o `id` evictado | RF-003 (US-002-CA-04) |
| UT-003 | Evicção por `maxEvents` eleva o piso | RF-003 |
| UT-004 | `since(lastId)` com `lastId >= piso` devolve `id > lastId − overlap` em ordem | US-002-CA-02 |
| UT-005 | `since(lastId)` com `lastId < piso` devolve `reset` | US-002-CA-04 |
| UT-006 | `raiseFloor` remove eventos ≤ piso e nunca reduz o piso | RF-003, ADR 0004 |
| UT-010 | Frame `ticket`: `id`, `event`, `data` em uma linha, linha em branco final | RF-002, CT-004 |
| UT-011 | Frames `retry`, `ready` e `reset` (este sem `id:`) | RF-003 |
| UT-012 | Heartbeat `: hb` e terminação correta | RF-009 |
| UT-020 | Config: padrões, faixas e falha de partida em valor inválido | RNF-005 |
| UT-030 | Parse de `since`, `limit`, `lastEventId` (inteiro ≥ 0, limites 1 a 500) | RF-006 (RF-006-CA-01) |
| UT-040 | Schemas de criação e atualização (limites 1, 120, 2000; campo desconhecido) | RF-005 (RF-005-CA-02) |
| UT-041 | Todas as transições da RN-007 (válidas e inválidas) | RF-005 (RF-005-CA-03) |
| UT-050 | `applyTicket` ignora evento repetido | US-002-CA-03, RF-011 |
| UT-051 | `applyTicket` ignora versão menor | RF-011 |
| UT-052 | Ordenação da lista exibida | US-002-CA-01 |
| UT-053 | Parse do intervalo de polling (padrão 2000; inválido volta ao padrão; limites 250 e 60000) | US-004-CA-01, CA-03, RF-001 |
| UT-070 | Parser do formato de exposição Prometheus (HELP/TYPE, rótulos com escape, `+Inf`, `NaN`, histogramas) com `/metrics` real como fixture | US-006-CA-01 |
| UT-071 | Taxa por diferença de contadores, sem valor negativo após reinício | US-006-CA-05 |
| UT-072 | Quantil de histograma por interpolação sobre a diferença entre duas coletas (bordas: poucos dados, `+Inf`) | US-006-CA-01 |
| UT-073 | Buffer circular de séries com teto de 15 minutos | US-006-CA-05 |
| UT-074 | Limiares de estado iguais aos de `alerts.yml` e saúde geral | US-006-CA-04 |
| UT-075 | Coleta: erro, estado "sem dados" e recuperação; pausa em aba oculta | US-006-CA-03 |
| UT-076 | Componentes: placar com texto e ícone, gráfico com N pontos, tooltip por teclado, tabela alternativa, "sem dados" nunca 0 | US-006-CA-04, CA-06 |
| UT-077 | Latência de entrega medida no cliente (p50, p95) e eventos/s | US-006-CA-09 |
| UT-078 | A coleta de `/metrics` não entra no contador de requisições do painel | US-006-CA-08 |
| UT-079 | Formatação pt-BR de valores e unidades | US-006-CA-01 |
| UT-080 | View-model da telemetria: KPIs, estados, textos e limiares sem renderizar a página | US-007-CA-04, CA-05 |
| UT-081 | KPI: altura fixa, estados ok/atenção/crítico, sem chip em ok, "sem dados" | US-007-CA-04 |
| UT-082 | DataTable: cabeçalho fixo, limite de linhas, rolagem interna por teclado | US-007-CA-01 |
| UT-083 | Abas: ARIA, teclado, painel oculto não focável | US-007-CA-07 |
| UT-084 | Referência do benchmark lida de `example-report.json` com data e hardware | US-007-CA-03 |
| UT-085 | Taxa por tipo (`kind`) e fluxo do evento | US-007-CA-09 |
| UT-090 | Rótulo `kind` derivado da rota e do método | US-007-CA-09 |
| UT-060 | Percentil por rank mais próximo | RNF-002 |
| UT-061 | Redução, mediana e intervalo; validade RN-008; vereditos | US-001-CA-01, CA-04, RF-004 |
| UT-062 | `report.md` traz parâmetros, hardware, ambos os modos e execuções inválidas | US-001-CA-01, CA-03, RF-008 |
| UT-063 | Preflight: mensagem de pré-requisito e código de saída 2 | US-001-CA-02, RF-008 |
| PT-001 | Idempotência e comutatividade do store | US-002-CA-03, RF-011 |
| PT-002 | Invariantes do `ReplayBuffer` | RF-003 |

### 5.2 Integração

| ID | Verifica | Critério ou requisito |
| --- | --- | --- |
| IT-001 | `POST /tickets` grava, responde 201 e publica `ticket.created` em `tickets.changed` | RF-002, RF-005-CA-01 |
| IT-002 | `PATCH` incrementa `version` e renova `changeSeq`; 404 inexistente; 409 transição inválida | RF-005, RF-005-CA-03 |
| IT-003 | `GET /tickets?since` só devolve mudanças após o cursor, em ordem, com `hasMore` correto | RF-006, RF-006-CA-01 |
| IT-004 | `GET /tickets` sem `since` devolve o snapshot e o cursor | RF-006 |
| IT-005 | Evento chega ao cliente SSE em < 1 s após `POST` | US-002-CA-01, RF-002 |
| IT-006 | Reconexão com `Last-Event-ID` reenvia os eventos perdidos | US-002-CA-02, RF-003 |
| IT-007 | Cursor fora da janela produz `reset` | US-002-CA-04, RF-003 |
| IT-008 | Queda e volta do subscriber sobe o piso e envia `reset` | RF-003, RISK-02 |
| IT-009 | Acima de `SSE_MAX_CONNECTIONS`: 503 com `Retry-After`; as demais seguem | US-005-CA-01, RF-009 |
| IT-010 | Cliente lento é derrubado e `sse_clients_dropped_total{reason="slow"}` incrementa | US-005-CA-02, RF-009 |
| IT-011 | `/readyz` reflete Postgres e Redis; `/metrics` expõe todas as métricas do catálogo | RF-010, RNF-005 |
| IT-012 | Migrações são idempotentes e o gatilho `tickets_touch` garante o invariante mesmo com `UPDATE` direto | RF-005, RNF-005 |
| IT-013 | Mensagem malformada no canal é descartada e contada, sem derrubar o subscriber | RNF-005 |
| IT-014 | `expectedVersion` divergente devolve 409 `version_conflict` | RF-005 |

### 5.3 Contrato, E2E, observabilidade

| ID | Verifica | Critério ou requisito |
| --- | --- | --- |
| CT-001 | Lint do OpenAPI | RF-005, RF-006 |
| CT-002 | Respostas conformes ao schema | RF-005, RF-006, RF-010 |
| CT-003 | Erros em `problem+json` com `code` e `requestId` | RF-005 |
| CT-004 | Contrato dos frames SSE | RF-002, RF-003 |
| E2E-001 | `/events`: ticket criado aparece em < 1 s | US-002-CA-01, RNF-002 |
| E2E-002 | Rede cai por 10 s e volta: tickets do intervalo aparecem sem duplicar | US-002-CA-02 |
| E2E-003 | Evento duplicado: a lista não duplica | US-002-CA-03 |
| E2E-004 | `/polling`: o contador de requisições cresce no ritmo do intervalo | US-004-CA-01 |
| E2E-005 | `VITE_POLLING_INTERVAL_MS=5000` reflete-se no intervalo observado | US-004-CA-02 |
| E2E-007 | Comparação lado a lado: criar ticket nos dois, linha em eventos em menos de 1 s e em polling em até o intervalo + 1 s, contadores, cartão de referência e teclado | US-007-CA-02, CA-03 |
| E2E-LAYOUT | Sem rolagem em 1440x900 e 1920x1080, nos dois temas, em `/comparacao`, `/polling`, `/events` e em cada aba de `/telemetry`, com 100 tickets; rola sem cortar em 1100x700 e 720x450 | US-007-CA-01, CA-06 |
| E2E-A11Y | axe sem violação séria ou crítica em cada rota e aba, nos dois temas; sem violação de CSP; nenhuma origem além da API | US-007-CA-07 |
| E2E-006 | `/telemetry`: placares com valor, gráficos, escrita refletida, tabela alternativa e troca de janela | US-006-CA-01, CA-02, CA-05, CA-06 |
| OT-001 | Grafana sobe com datasource e dashboard "Polling vs Events" provisionados (consulta à API do Grafana) | US-003-CA-01, RF-007 |
| OT-002 | Alvos do Prometheus (`api`, `postgres-exporter`, `redis-exporter`, `cadvisor`) em `up`; painéis sem erro | US-003-CA-02, CA-03, RF-007 |
| OT-003 | `promtool check rules infra/prometheus/alerts.yml` sem erros | RNF-005 |

### 5.4 Carga, caos, segurança

| ID | Verifica | Critério ou requisito |
| --- | --- | --- |
| LT-001 | `make bench-ci` gera `results/report.md` com queries/s, CPU do banco e P95 dos dois modos | US-001-CA-01, RNF-003 |
| LT-002 | Docker parado: mensagem de pré-requisito e saída ≠ 0 | US-001-CA-02 |
| LT-003 | `CLIENTS=5000`: relatório registra o parâmetro e o bench conclui | US-001-CA-03 |
| LT-004 | Redução ≥ 90% (execução completa) | RNF-001 |
| LT-005 | P95 de entrega < 200 ms no modo eventos (execução completa) | RNF-002 |
| LT-006 | Contagens de queries concordam em ≤ 5% | RNF-001, RN-008 |
| LT-007 | Execução com menos de 99% de clientes conectados é marcada INVÁLIDA e não recebe PASS | US-001-CA-04, RN-008 |
| CH-001 | Redis cai sob carga | RF-003, RISK-02 |
| CH-002 | API reinicia sob carga | RF-003 |
| CH-003 | Postgres cai sob carga | RF-010 |
| ST-001 | Corpo acima de `BODY_LIMIT_BYTES` devolve 413 | RNF-004 |
| ST-002 | Título com HTML e script é armazenado e renderizado escapado no front | RNF-004 |
| ST-003 | Origem fora de `CORS_ORIGINS` não recebe cabeçalhos CORS | RNF-004 |
| ST-004 | Cabeçalhos de segurança da resposta (ver `05`) | RNF-004 |
| ST-005 | `since=1;DROP TABLE tickets` devolve 400 e a tabela permanece | RNF-004 |
| ST-006 | Esgotar conexões SSE não impede `GET /healthz` | RF-009, RNF-004 |
| ST-007 | gitleaks sem achados | RNF-004 |
| ST-008 | Trivy sem vulnerabilidade crítica sem correção disponível nas imagens do projeto | RNF-004 |
| ST-009 | `Last-Event-ID: abc` e `lastEventId=-1` devolvem 400 `invalid_cursor` | RNF-004 |
| ST-010 | Conectado como `pve_app`, `DELETE`, `DROP TABLE` e `CREATE TABLE` são negados | RNF-004 (T-14) |

## 6. Metas de cobertura

| Escopo | Meta | Medição |
| --- | --- | --- |
| `apps/api/src/domain/**` | ≥ 70% de linhas, ramos, funções e instruções (alvo interno: 90% no `ReplayBuffer`) | Vitest, provider v8, `coverage.include` restrito ao domínio |
| `apps/web/src/domain/**` | ≥ 70% | idem |
| `bench/src/stats/**` e `bench/src/report/**` | ≥ 70% | idem |
| Adaptadores (`db`, `events`, `http`) | Sem meta numérica; coberto por IT-001 a IT-014 | Relatório informativo |

Configuração (por pacote, `vitest.config.ts`):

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

## 7. Portões de CI

Cada portão é um job do workflow `ci.yml` (definição completa em `07`). Um PR só é mesclado com todos verdes.

| Job | Conteúdo | Falha quando | Testes |
| --- | --- | --- | --- |
| `lint` | ESLint, Prettier (`--check`), commitlint (somente PR) | Qualquer violação | Qualidade |
| `typecheck` | `tsc --noEmit` em cada pacote | Qualquer erro | Qualidade |
| `unit` | Vitest unitário e de propriedade com cobertura | Teste falho ou cobertura < 70% no domínio | UT, PT |
| `integration` | Vitest com Testcontainers | Teste falho | IT, ST-001 a ST-006, ST-009, ST-010 |
| `contract` | `redocly lint` e Ajv | Lint ou conformidade falha | CT |
| `build` | Build de `apps/api`, `apps/web`, imagens Docker | Build falha | Compilação |
| `e2e` | `make up`, Playwright, verificações OT | Teste falho | E2E, OT |
| `bench-ci` | `make bench-ci` com `BENCH_ENFORCE=true`; artefato `results/` | Veredito FAIL ou INCONCLUSIVO, ou ausência do relatório | LT-001, LT-006, LT-007 |
| `security` | `pnpm audit`, gitleaks, Trivy, SBOM | Achado acima do limiar | ST-007, ST-008 |

Workflow noturno (`nightly.yml`, v0.2): `CLIENTS=5000` (LT-003), execução completa (LT-004 e LT-005 como informação, sem bloquear) e caos (CH-001 a CH-003).

## 8. Política contra testes instáveis

- Nenhum `sleep` fixo para sincronizar: esperar por condição com timeout (`waitFor`, `next(timeoutMs)`).
- Teste de tempo (IT-005, E2E-001) usa limite com folga sobre o critério e registra a duração medida no relatório de teste.
- Um teste instável é quarentenado em até 2 dias com issue aberta e rótulo `flaky`; não se desliga sem issue.
- O bench do CI mede razões; limiares de CI são mais frouxos que os de laboratório (8.4 de `03`) por causa de runners compartilhados.
- Falha de teste de caos reexecuta uma vez; segunda falha reprova.

## 9. Evidência de entrega

No fechamento de cada marco, a descrição do release lista, por critério de aceite, o ID do teste e o link da execução do CI (DoD do `01`). Os relatórios `results/report.md`
e `results/report.json` do release ficam anexados à tag. O `results/example-report.md` versionado é regenerado e commitado junto da `v0.1.0`.
