# 03. Design detalhado

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Complementa [`02-arquitetura.md`](02-arquitetura.md). O contrato HTTP desta página espelha
`apps/api/openapi.yaml` (a fonte única, validada no CI); os trechos de algoritmo são ilustrativos e o código de produção tem o mesmo comportamento.
A versão 0.2 acrescenta o rótulo `kind` e o cabeçalho `x-pve-kind` (seções 2.2 e 7.9), os parâmetros do k6 (8.5) e a carga de demonstração do navegador (8.6).

## 1. Convenções

- JSON em `camelCase`; colunas SQL em `snake_case`; o repositório faz o mapeamento.
- Datas em ISO 8601 UTC (`2026-11-29T12:00:00.000Z`). O Postgres guarda `timestamptz` com microssegundos; a API serializa com milissegundos.
- `changeSeq` é inteiro positivo; o `pg` devolve `bigint` como string, e o repositório converte para `number` (seguro até 2^53; muito acima do necessário).
- Erros HTTP seguem `application/problem+json` (RFC 9457) com o campo extra `code` (seção 3).
- Todo request recebe `x-request-id` (gerado se ausente) e o devolve na resposta e nos logs.

## 2. Contrato HTTP (OpenAPI 3.1)

Arquivo-fonte: `apps/api/openapi.yaml`. É validado por `@redocly/cli lint` no CI (CT-001) e usado nos testes de contrato (CT-002).

```yaml
openapi: 3.1.0
info:
  title: polling-vs-events API
  version: 0.1.0
  description: >
    API do laboratório polling-vs-events. Tickets em REST e atualizações em tempo real via SSE.
  license:
    name: MIT
    identifier: MIT
servers:
  - url: http://localhost:3000
tags:
  - name: tickets
  - name: stream
  - name: ops
paths:
  /tickets:
    get:
      tags: [tickets]
      operationId: listTickets
      summary: Lista mudanças por cursor ou devolve o snapshot inicial
      description: >
        Sem `since`, devolve os `limit` tickets de maior `changeSeq` em ordem crescente (snapshot) e `cursor`
        igual ao maior `changeSeq` devolvido (0 se vazio). Com `since`, devolve tickets com `changeSeq > since`
        em ordem crescente, no máximo `limit`; `hasMore` indica que há mais mudanças após o último item.
      parameters:
        - name: since
          in: query
          required: false
          schema: { type: integer, minimum: 0 }
        - name: limit
          in: query
          required: false
          schema: { type: integer, minimum: 1, maximum: 500, default: 100 }
        - name: x-pve-kind
          in: header
          required: false
          description: >
            Declara que a leitura com `since` é uma ressincronização (RF-014). Só o valor `resync` é
            reconhecido, e apenas junto com `since`; qualquer outro valor é ignorado e o `kind` da métrica
            `http_requests_total` segue a regra derivada (`snapshot` sem `since`, `poll` com `since`).
            Não altera a resposta.
          schema: { type: string, enum: [resync] }
      responses:
        "200":
          description: Página de tickets
          content:
            application/json:
              schema: { $ref: "#/components/schemas/TicketPage" }
        "400": { $ref: "#/components/responses/ValidationError" }
        "503": { $ref: "#/components/responses/DependencyUnavailable" }
    post:
      tags: [tickets]
      operationId: createTicket
      summary: Cria um ticket e publica o evento ticket.created
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: "#/components/schemas/TicketCreate" }
      responses:
        "201":
          description: Ticket criado
          headers:
            Location:
              schema: { type: string }
              description: Caminho do ticket, por exemplo /tickets/{id}
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Ticket" }
        "400": { $ref: "#/components/responses/ValidationError" }
        "413": { $ref: "#/components/responses/PayloadTooLarge" }
        "415": { $ref: "#/components/responses/UnsupportedMediaType" }
        "503": { $ref: "#/components/responses/DependencyUnavailable" }
  /tickets/{id}:
    parameters:
      - name: id
        in: path
        required: true
        schema: { type: string, format: uuid }
    get:
      tags: [tickets]
      operationId: getTicket
      summary: Consulta um ticket
      responses:
        "200":
          description: Ticket
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Ticket" }
        "400": { $ref: "#/components/responses/ValidationError" }
        "404": { $ref: "#/components/responses/NotFound" }
    patch:
      tags: [tickets]
      operationId: updateTicket
      summary: Altera um ticket e publica o evento ticket.updated
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: "#/components/schemas/TicketUpdate" }
      responses:
        "200":
          description: Ticket alterado (version incrementada)
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Ticket" }
        "400": { $ref: "#/components/responses/ValidationError" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409":
          description: Conflito de versão ou transição de status inválida
          content:
            application/problem+json:
              schema: { $ref: "#/components/schemas/Problem" }
        "413": { $ref: "#/components/responses/PayloadTooLarge" }
        "503": { $ref: "#/components/responses/DependencyUnavailable" }
  /stream:
    get:
      tags: [stream]
      operationId: streamEvents
      summary: Fluxo SSE de eventos de tickets
      description: >
        Resposta `text/event-stream` de longa duração. O cliente informa de onde continuar pelo cabeçalho
        `Last-Event-ID` (reconexão nativa do EventSource) ou pelo parâmetro `lastEventId` (primeira conexão
        após o snapshot). O cabeçalho tem precedência. Eventos nomeados: `ready`, `ticket`, `reset`.
        Ver seção 4 de docs/03 para o formato dos frames.
      parameters:
        - name: lastEventId
          in: query
          required: false
          schema: { type: integer, minimum: 0 }
        - name: Last-Event-ID
          in: header
          required: false
          schema: { type: integer, minimum: 0 }
      responses:
        "200":
          description: Fluxo aberto
          content:
            text/event-stream:
              schema: { type: string }
        "400": { $ref: "#/components/responses/ValidationError" }
        "503":
          description: Capacidade de conexões esgotada
          headers:
            Retry-After:
              schema: { type: integer }
          content:
            application/problem+json:
              schema: { $ref: "#/components/schemas/Problem" }
  /healthz:
    get:
      tags: [ops]
      operationId: healthz
      summary: Liveness; não toca dependências
      responses:
        "200":
          description: Processo vivo
          content:
            application/json:
              schema:
                type: object
                required: [status]
                properties:
                  status: { type: string, const: ok }
  /readyz:
    get:
      tags: [ops]
      operationId: readyz
      summary: Readiness; verifica Postgres e Redis (assinante e publicador)
      responses:
        "200":
          description: Pronto
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Readiness" }
        "503":
          description: Alguma dependência indisponível
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Readiness" }
  /metrics:
    get:
      tags: [ops]
      operationId: metrics
      summary: Métricas no formato de exposição do Prometheus
      responses:
        "200":
          description: Texto de métricas
          content:
            text/plain:
              schema: { type: string }
components:
  responses:
    ValidationError:
      description: Entrada inválida
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
    NotFound:
      description: Recurso inexistente
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
    PayloadTooLarge:
      description: Corpo acima de BODY_LIMIT_BYTES
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
    UnsupportedMediaType:
      description: Content-Type diferente de application/json
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
    DependencyUnavailable:
      description: Postgres indisponível ou com timeout
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
  schemas:
    Status:
      type: string
      enum: [open, in_progress, resolved, closed]
    Priority:
      type: string
      enum: [low, normal, high]
    Ticket:
      type: object
      required: [id, title, description, status, priority, version, changeSeq, createdAt, updatedAt]
      properties:
        id: { type: string, format: uuid }
        title: { type: string, minLength: 1, maxLength: 120 }
        description: { type: string, maxLength: 2000 }
        status: { $ref: "#/components/schemas/Status" }
        priority: { $ref: "#/components/schemas/Priority" }
        version: { type: integer, minimum: 1 }
        changeSeq: { type: integer, minimum: 1 }
        createdAt: { type: string, format: date-time }
        updatedAt: { type: string, format: date-time }
    TicketCreate:
      type: object
      additionalProperties: false
      required: [title]
      properties:
        title: { type: string, minLength: 1, maxLength: 120 }
        description: { type: string, maxLength: 2000, default: "" }
        status: { $ref: "#/components/schemas/Status" }
        priority: { $ref: "#/components/schemas/Priority" }
    TicketUpdate:
      type: object
      additionalProperties: false
      minProperties: 1
      properties:
        title: { type: string, minLength: 1, maxLength: 120 }
        description: { type: string, maxLength: 2000 }
        status: { $ref: "#/components/schemas/Status" }
        priority: { $ref: "#/components/schemas/Priority" }
        expectedVersion:
          type: integer
          minimum: 1
          description: Se informado e diferente da versão atual, a resposta é 409 version_conflict.
    TicketPage:
      type: object
      required: [items, cursor, hasMore]
      properties:
        items:
          type: array
          items: { $ref: "#/components/schemas/Ticket" }
        cursor:
          type: integer
          minimum: 0
          description: Maior changeSeq devolvido, ou o próprio since se não houve mudança.
        hasMore: { type: boolean }
    TicketEvent:
      type: object
      required: [id, type, ticket, emittedAt]
      properties:
        id: { type: integer, minimum: 1, description: Igual a ticket.changeSeq }
        type: { type: string, enum: [ticket.created, ticket.updated] }
        ticket: { $ref: "#/components/schemas/Ticket" }
        emittedAt: { type: integer, description: Milissegundos desde a época, relógio da API após o commit }
    Readiness:
      type: object
      required: [status, checks]
      properties:
        status: { type: string, enum: [ok, degraded] }
        checks:
          type: object
          required: [postgres, redisPublisher, redisSubscriber]
          properties:
            postgres: { type: string, enum: [up, down] }
            redisPublisher: { type: string, enum: [up, down] }
            redisSubscriber: { type: string, enum: [up, down] }
    Problem:
      type: object
      required: [type, title, status, code]
      properties:
        type: { type: string, description: "urn:pve:error:<code>" }
        title: { type: string }
        status: { type: integer }
        detail: { type: string }
        code:
          type: string
          enum:
            - validation_error
            - invalid_cursor
            - not_found
            - version_conflict
            - invalid_transition
            - payload_too_large
            - unsupported_media_type
            - sse_capacity_exceeded
            - dependency_unavailable
            - internal_error
        requestId: { type: string }
        errors:
          type: array
          items:
            type: object
            required: [path, message]
            properties:
              path: { type: string }
              message: { type: string }
```

### 2.1 Exemplos

`POST /tickets`

```http
POST /tickets HTTP/1.1
Content-Type: application/json

{"title":"Falha no login","priority":"high"}
```

```http
HTTP/1.1 201 Created
Location: /tickets/0b6c3c1e-1f8e-4b0e-9e53-5f7c1c3b2a10
Content-Type: application/json; charset=utf-8

{"id":"0b6c3c1e-1f8e-4b0e-9e53-5f7c1c3b2a10","title":"Falha no login","description":"","status":"open",
 "priority":"high","version":1,"changeSeq":901,
 "createdAt":"2026-11-29T12:00:00.123Z","updatedAt":"2026-11-29T12:00:00.123Z"}
```

`PATCH /tickets/{id}` com transição inválida

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{"type":"urn:pve:error:invalid_transition","title":"Transição de status inválida","status":409,
 "detail":"closed não pode ir para open","code":"invalid_transition","requestId":"7f3c..."}
```

### 2.2 Cabeçalho `x-pve-kind` e CORS

`GET /tickets?since=<cursor>` aceita o cabeçalho opcional `x-pve-kind: resync`. Ele existe para que o servidor conte à parte as releituras de recuperação (o cliente de eventos
as faz de forma rara, ver 7.8) sem confundi-las com polling. Regras (ADR 0012, RN-011):

- Só o valor `resync` é reconhecido, e só em `GET /tickets` **com** `since`. Qualquer outro valor, ou o cabeçalho em outra rota, é ignorado: a resposta não muda e o `kind` segue a regra derivada.
- O cabeçalho não é obrigatório e nenhum cliente depende dele; o k6 e o harness do bench não o enviam.
- Como é um cabeçalho personalizado, o navegador faz preflight: o CORS da API lista `X-Pve-Kind` em `allowedHeaders` (junto de `Content-Type`, `Last-Event-ID` e `X-Request-Id`). Origens fora de `CORS_ORIGINS` continuam sem cabeçalhos CORS (IT-015).

```http
GET /tickets?since=951 HTTP/1.1
x-pve-kind: resync
```

## 3. Códigos de erro

| HTTP | `code` | Quando | Teste |
| --- | --- | --- | --- |
| 400 | `validation_error` | Corpo ou query fora do schema (título vazio, `limit` 0 ou 501, campo desconhecido, `id` que não é UUID) | UT-040, IT-003, CT-003 |
| 400 | `invalid_cursor` | `since`, `lastEventId` ou `Last-Event-ID` não inteiro ou negativo | UT-030, ST-005, ST-009 |
| 404 | `not_found` | Ticket inexistente ou rota desconhecida | IT-002 |
| 409 | `version_conflict` | `expectedVersion` diferente da versão atual | IT-014 |
| 409 | `invalid_transition` | Transição fora de RN-007 | UT-041, IT-002 |
| 413 | `payload_too_large` | Corpo maior que `BODY_LIMIT_BYTES` | ST-001 |
| 415 | `unsupported_media_type` | `Content-Type` diferente de `application/json` em POST e PATCH | CT-003 |
| 503 | `sse_capacity_exceeded` | `SSE_MAX_CONNECTIONS` atingido (com `Retry-After: 5`) | IT-009 |
| 503 | `dependency_unavailable` | Pool sem conexão, timeout de statement ou Postgres fora | CH-003 |
| 500 | `internal_error` | Qualquer exceção não mapeada; sem vazar stack | CT-003 |

A mensagem `detail` nunca inclui SQL, caminho de arquivo ou valor de variável de ambiente (T-07 em `05`).

## 4. Protocolo SSE

### 4.1 Cabeçalhos de resposta

```
HTTP/1.1 200 OK
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no
```

Como o gateway usa `reply.hijack()` para escrever direto no socket, os cabeçalhos CORS e `x-request-id` são copiados de
`reply.getHeaders()` para o `writeHead` (hijack ignora os hooks de resposta do Fastify).

### 4.2 Frames

Todos os frames terminam com linha em branco. Comentários (linha iniciada por `:`) são ignorados pelo EventSource.

| Frame | Formato | Quando |
| --- | --- | --- |
| Retry | `retry: 2000` | Primeiro frame; valor de `SSE_RETRY_MS` |
| Pronto | `event: ready` + `data: {"replay":"none\|replayed","replayed":<n>,"floor":<id>}` | Logo após o retry e o replay computado |
| Ticket | `id: <changeSeq>` + `event: ticket` + `data: <TicketEvent JSON em uma linha>` | Replay e ao vivo |
| Reset | `event: reset` + `data: {"reason":"below_coverage_floor\|subscriber_gap","cursor":<n>}` | Replay impossível ou lacuna de assinatura. **Sem `id:`**, para não avançar o `lastEventId` do navegador |
| Heartbeat | `: hb` | A cada `SSE_HEARTBEAT_SECONDS`, para manter proxies e detectar sockets mortos |

Exemplo:

```
retry: 2000

event: ready
data: {"replay":"replayed","replayed":2,"floor":850}

id: 951
event: ticket
data: {"id":951,"type":"ticket.updated","ticket":{"id":"0b6c...","title":"Falha no login","description":"","status":"in_progress","priority":"high","version":2,"changeSeq":951,"createdAt":"2026-11-29T12:00:00.123Z","updatedAt":"2026-11-29T12:00:09.870Z"},"emittedAt":1795953609875}

: hb

```

`data:` é sempre JSON compacto em uma linha (`JSON.stringify` não emite quebras de linha), o que dispensa o múltiplo `data:`.

### 4.3 Seleção do ponto de continuação

```
lastId = header "Last-Event-ID" se presente senão query "lastEventId" senão ausente
se presente e não for inteiro >= 0: 400 invalid_cursor
se ausente: replay = none (apenas eventos ao vivo)
se presente: resultado = buffer.since(lastId)
```

O cliente de eventos sempre carrega o snapshot antes e envia `lastEventId = cursor`. A ausência de cursor existe para
`curl` e depuração.

## 5. Esquemas de dados

### 5.1 Tipos (TypeScript, pacote interno `apps/api/src/domain`)

```ts
export type Status = 'open' | 'in_progress' | 'resolved' | 'closed';
export type Priority = 'low' | 'normal' | 'high';

export interface Ticket {
  id: string;            // uuid
  title: string;         // 1..120
  description: string;   // 0..2000
  status: Status;
  priority: Priority;
  version: number;       // >= 1
  changeSeq: number;     // >= 1, único
  createdAt: string;     // ISO 8601
  updatedAt: string;     // ISO 8601, clock_timestamp() do banco
}

export interface TicketEvent {
  id: number;            // === ticket.changeSeq
  type: 'ticket.created' | 'ticket.updated';
  ticket: Ticket;
  emittedAt: number;     // epoch ms, após o commit
}

export type ReplayResult =
  | { kind: 'replay'; events: TicketEvent[] }
  | { kind: 'reset'; reason: 'below_coverage_floor'; cursor: number };

export interface ReplayStore {
  push(event: TicketEvent): void;
  since(lastId: number): ReplayResult;
  raiseFloor(id: number): void;
  readonly coverageFloorId: number;
  readonly size: number;
}

export interface EventPublisher {
  publish(event: TicketEvent): Promise<void>;
}
```

### 5.2 Mensagem no canal `tickets.changed`

Exatamente o JSON de `TicketEvent`. O subscriber valida o formato com o mesmo schema do contrato; mensagem malformada é descartada e
contada em `events_received_total{result="invalid"}`.

## 6. Máquinas de estado

### 6.1 Status do ticket (RN-007)

```mermaid
stateDiagram-v2
  [*] --> open
  open --> in_progress
  open --> closed
  in_progress --> resolved
  in_progress --> open
  in_progress --> closed
  resolved --> closed
  resolved --> open
  closed --> [*]
```

Alterar campos sem mudar o status é sempre permitido. `PATCH` com o mesmo status atual não é transição e é aceito.

### 6.2 Cliente de eventos (front)

```mermaid
stateDiagram-v2
  [*] --> loading_snapshot
  loading_snapshot --> connecting: snapshot ok, cursor definido
  loading_snapshot --> retry_wait: falha de rede ou 5xx
  connecting --> open: evento ready
  connecting --> retry_wait: erro de conexão
  open --> reconnecting: conexão caiu
  reconnecting --> open: ready com replay
  reconnecting --> loading_snapshot: evento reset
  open --> loading_snapshot: evento reset
  retry_wait --> loading_snapshot: backoff vencido
```

`reconnecting` é o ciclo nativo do EventSource (cabeçalho `Last-Event-ID` automático). Ao receber `reset`, o cliente fecha o EventSource,
recarrega o snapshot e abre outro com `lastEventId=cursor`. Para evitar laço de resets, após 3 resets consecutivos em menos de 10 s o
cliente espera 1 s antes de recarregar.

### 6.3 Conexão no gateway

```mermaid
stateDiagram-v2
  [*] --> admitting
  admitting --> rejected: limite de conexões atingido, resposta 503
  admitting --> replaying: admitida
  replaying --> live: replay escrito
  live --> dropped: buffer pendente acima de SSE_MAX_BUFFERED_BYTES
  live --> closed: cliente fechou ou erro de socket
  live --> closed: shutdown gracioso
  dropped --> [*]
  closed --> [*]
  rejected --> [*]
```

### 6.4 Execução do benchmark

```mermaid
stateDiagram-v2
  [*] --> preflight
  preflight --> failed: pré-requisito ausente (exit 2)
  preflight --> seeding
  seeding --> ramping: dados prontos
  ramping --> warmup: clientes conectados
  warmup --> measuring: aquecimento vencido
  measuring --> collecting: duração vencida
  collecting --> validating
  validating --> seeding: próxima repetição
  validating --> reporting: repetições concluídas
  reporting --> [*]
  failed --> [*]
```

## 7. Algoritmos

### 7.1 Consultas SQL nomeadas (`apps/api/src/db/ticketsRepo.ts`)

Cada consulta é uma instrução única executada em autocommit pelo pool (sem `BEGIN`/`COMMIT`), o que torna o número de queries por
operação igual ao número de round-trips e fácil de contar.

| Nome | `op` na métrica | SQL | Chamada por |
| --- | --- | --- | --- |
| `tickets.insert` | `write` | `INSERT INTO tickets (title, description, status, priority) VALUES ($1,$2,$3,$4) RETURNING *` | `POST /tickets` |
| `tickets.update` | `write` | `UPDATE tickets SET title = COALESCE($2, title), description = COALESCE($3, description), status = COALESCE($4, status), priority = COALESCE($5, priority) WHERE id = $1 AND ($6::int IS NULL OR version = $6) RETURNING *` | `PATCH /tickets/{id}` |
| `tickets.update_probe` | `read` | `SELECT status, version FROM tickets WHERE id = $1` | Só quando o `UPDATE` não afeta linha (distinguir 404 de 409), e antes do `UPDATE` para validar RN-007 (ver 7.2) |
| `tickets.get_by_id` | `read` | `SELECT * FROM tickets WHERE id = $1` | `GET /tickets/{id}` |
| `tickets.list_since` | `read` | `SELECT * FROM tickets WHERE change_seq > $1 ORDER BY change_seq ASC LIMIT $2` com `$2 = limit + 1` | `GET /tickets?since=` |
| `tickets.snapshot` | `read` | `SELECT * FROM tickets ORDER BY change_seq DESC LIMIT $1` | `GET /tickets` sem `since` |
| `cursor.current` | `read` | `SELECT COALESCE(MAX(change_seq), 0) AS cursor FROM tickets` | Inicialização do gateway e após lacuna do subscriber |

`tickets.list_since` usa o índice `tickets_change_seq_key` (varredura de faixa). `cursor.current` usa o mesmo índice (varredura
reversa de um elemento).

### 7.2 Atualização com validação de transição

Para aplicar RN-007 sem transação explícita, a API faz **um `SELECT` de sonda e um `UPDATE` condicionado à versão lida**:

1. Se o `PATCH` não altera `status`, vai direto ao `UPDATE` (sem sonda).
2. Se altera, executa `tickets.update_probe`; valida a transição em memória (`domain/ticket.ts`); executa `tickets.update` com
   `expectedVersion = versão da sonda` (combinada com o `expectedVersion` do cliente, se houver: se divergirem, 409 `version_conflict`).
3. Se o `UPDATE` não afetar linha, a versão mudou entre a sonda e o update: responde 409 `version_conflict`.

Assim a transição é validada contra o estado que o `UPDATE` de fato altera (controle otimista), sem `SELECT ... FOR UPDATE`.

### 7.3 Publicação após o commit

```ts
async function afterCommit(type: TicketEvent['type'], ticket: Ticket): Promise<void> {
  const event: TicketEvent = { id: ticket.changeSeq, type, ticket, emittedAt: Date.now() };
  try {
    await publisher.publish(event);            // PUBLISH tickets.changed <json>
    metrics.eventsPublished.inc({ result: 'ok' });
  } catch (err) {
    metrics.eventsPublished.inc({ result: 'error' });
    log.error({ err, ticketId: ticket.id }, 'publish_failed'); // não desfaz o commit
  }
}
```

A rota responde ao cliente **depois** de tentar publicar com um limite de `PUBLISH_TIMEOUT_MS` (padrão 200), para não prender o escritor se o
Redis travar; ao estourar, conta como `error` e responde normalmente.

### 7.4 `ReplayBuffer` (ADR 0004)

```ts
export class ReplayBuffer implements ReplayStore {
  private events: TicketEvent[] = [];   // ordenado por id crescente, sem ids repetidos
  private floor: number;

  constructor(
    private readonly cfg: { windowMs: number; maxEvents: number; overlap: number },
    private readonly now: () => number,
    initialFloor: number,
  ) { this.floor = initialFloor; }

  get coverageFloorId(): number { return this.floor; }
  get size(): number { return this.events.length; }

  push(e: TicketEvent): void {
    if (e.id <= this.floor) return;                       // abaixo do piso: já não garantimos nada ali
    // inserção ordenada: quase sempre no fim; recua poucos passos se chegou fora de ordem
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].id > e.id) i--;
    if (i > 0 && this.events[i - 1].id === e.id) return;  // duplicata
    this.events.splice(i, 0, e);
    this.evict();
  }

  raiseFloor(id: number): void {
    if (id > this.floor) this.floor = id;
    while (this.events.length && this.events[0].id <= this.floor) this.events.shift();
  }

  since(lastId: number): ReplayResult {
    this.evict();
    if (lastId < this.floor) {
      return { kind: 'reset', reason: 'below_coverage_floor', cursor: this.floor };
    }
    const from = lastId - this.cfg.overlap;
    return { kind: 'replay', events: this.events.filter((e) => e.id > from) };
  }

  private evict(): void {
    const cutoff = this.now() - this.cfg.windowMs;
    while (
      this.events.length > 0 &&
      (this.events.length > this.cfg.maxEvents || this.events[0].emittedAt < cutoff)
    ) {
      const dropped = this.events.shift()!;
      if (dropped.id > this.floor) this.floor = dropped.id;
    }
  }
}
```

Invariantes (testados em UT-001 a UT-006 e PT-002):

1. `events` está ordenado por `id` e não tem repetidos.
2. Todo evento com `id > floor` que o subscriber recebeu está em `events`, exceto os já evictados (que elevaram o `floor` até o seu `id`).
3. `since(lastId)` com `lastId >= floor` devolve todos os eventos recebidos com `id > lastId - overlap`, em ordem crescente.
4. `floor` nunca diminui.

Custos: `push` O(1) amortizado no caso comum; `since` O(n) no tamanho do buffer (≤ `SSE_REPLAY_MAX_EVENTS`); a filtragem poderia ser
binária, mas a clareza vence enquanto n ≤ 10.000. O `evict` por janela usa o `emittedAt` do evento (relógio da API), então a janela
mede tempo desde a emissão.

### 7.5 Inicialização e lacunas do subscriber

```ts
// boot
await subscriber.subscribe(channel);               // 1. assina primeiro
const cursor = await repo.currentCursor();         // 2. depois lê o piso
buffer = new ReplayBuffer(cfg, Date.now, cursor);  // eventos com id > cursor virão pela assinatura

// em cada reconexão do ioredis (evento 'ready' após queda)
const cursor2 = await repo.currentCursor();
buffer.raiseFloor(cursor2);
gateway.broadcastReset('subscriber_gap', cursor2); // todos os clientes recarregam o snapshot
```

Assinar antes de ler o piso garante que nenhum evento com `id > cursor` escape; eventos com `id <= cursor` podem faltar, mas isso é
justamente o que o piso declara.

### 7.6 Difusão e proteção do cliente lento

```ts
function broadcast(event: TicketEvent): void {
  const frame = Buffer.from(encodeTicketFrame(event));      // serializa uma vez
  for (const conn of connections) {
    if (conn.res.writableLength > cfg.maxBufferedBytes) {   // cliente lento
      drop(conn, 'slow');
      continue;
    }
    conn.res.write(frame);
  }
  metrics.sseEventsSent.inc(connections.size);
}
```

Replay e registro na lista ao vivo acontecem **no mesmo tick** (sem `await` entre escrever o replay e `connections.add(conn)`), o que
elimina a janela em que um evento ao vivo chegaria antes do replay terminar.

### 7.7 Cliente de polling (front e harness)

```
cursor ← snapshot.cursor
a cada POLL_INTERVAL_MS (com atraso inicial uniforme em [0, POLL_INTERVAL_MS) no harness):
    page ← GET /tickets?since=cursor
    para cada item em page.items: aplicar(item)            // por version (RN-002)
    cursor ← page.cursor
    se page.hasMore: repetir imediatamente
```

### 7.8 Cliente de eventos (front)

```
snapshot ← GET /tickets ; aplicar todos ; cursor ← snapshot.cursor
es ← new EventSource(API + "/stream?lastEventId=" + cursor)
em "ticket": aplicar(evento.ticket)                         // por version
em "reset":  es.close() ; esperar aleatório em [0, VITE_RESET_JITTER_MS) ; recomeçar do snapshot
em "error":  deixar o EventSource reconectar sozinho (Last-Event-ID automático)
se VITE_EVENTS_RESYNC_SECONDS > 0: a cada N s, GET /tickets?since=ultimoCursor e aplicar  // mitigação da escrita dupla
```

`aplicar(ticket)`: se não há ticket local com o `id`, ou `ticket.version` > local, grava; senão ignora. É a única regra que
torna duplicata, reordenação e sobreposição inofensivas.

### 7.9 Rótulo `kind` (RF-014, ADR 0012)

`kind` classifica cada requisição HTTP e cada query numa **lista fechada** (`apps/api/src/observability/kind.ts`), o que mantém a cardinalidade das métricas limitada (RN-011):

| Valor | Significado |
| --- | --- |
| `snapshot` | Leitura inicial: `GET /tickets` sem `since` |
| `poll` | Leitura periódica: `GET /tickets?since=` sem o cabeçalho `resync` |
| `resync` | Releitura de recuperação: `GET /tickets?since=` com `x-pve-kind: resync`. **Só existe em HTTP** |
| `write` | `POST /tickets` e `PATCH /tickets/{id}`; no banco, também a sonda do `PATCH` |
| `other` | Todo o resto (`GET /tickets/{id}`, `/stream`, `/healthz`, `/readyz`, `/metrics`, `cursor.current`) |

Regra HTTP (`deriveHttpKind`): `POST` e `PATCH` em `/tickets` ou `/tickets/:id` são `write`; `GET /tickets` é `snapshot` sem `since` e, com `since`, é `resync` se o cabeçalho for exatamente `resync`, senão `poll`; o resto é `other`. O `kind` usa o padrão da rota (`/tickets/:id`), não o caminho real.

Regra no banco (`dbKindFor`, por nome da consulta da 7.1): `tickets.snapshot` é `snapshot`; `tickets.list_since` é `poll`; `tickets.insert`, `tickets.update` e `tickets.update_probe` são `write`; qualquer outro nome é `other`. No banco **não há `resync`**: a query de uma releitura é a mesma do polling, só o HTTP distingue. A sonda do `PATCH` (`tickets.update_probe`) é um `SELECT` (`op="read"`) emitido em nome de uma escrita, por isso a série `{op="read", kind="write"}` existe; as combinações de `op` e `kind` são semeadas com zero na partida.

Métricas que carregam o rótulo: `db_queries_total{op,kind}`, `http_requests_total{method,route,status,kind}` e `http_request_duration_seconds{method,route,status,kind}`. A soma sem `kind` é igual à de antes do rótulo (IT-015 verifica que os totais por `op` não mudaram).

### 7.10 Estados por janela, não por total acumulado (ADR 0007, RN-012)

Um contador da API só cresce; usá-lo como estado faz **um** evento deixar o painel "Degradado" para sempre. Por isso:

- **Contador acumulado → aumento em janela recente.** `domain/telemetry.ts` deriva por coleta `droppedDelta` (conexões derrubadas por `slow` e `error`; `shutdown` fica de fora, é encerramento esperado) e `rejectedDelta` (recusadas com 503) como o aumento entre duas coletas, seguro contra reinício do contador (um reinício vira "sem dado", nunca um aumento negativo). `domain/thresholds.ts` calcula o estado por `sumRecent(60 s) > 0` (limiares `sseDroppedLastMinute` e `sseRejectedLastMinute`, origem `presentation`: **não há alerta correspondente em `alerts.yml`**; segue o padrão de `PublishErrors`, `increase(...[1m]) > 0`).
- **Gauge → valor instantâneo.** `sse_clients_connected`, preenchimento do buffer de replay e espera no pool.
- Na aba "Erros", as linhas "Conexões derrubadas · 1 min" e "Conexões recusadas (503) · 1 min" decidem o estado; as linhas `dropped-total` e `rejected-total` ("desde o início da API") são informativas e não têm estado. "Replay sem reset" é cumulativo, sem estado, e o tooltip diz isso. Taxa de 5xx, fan-out e lag p95 já usam janela.

## 8. Configuração por variáveis de ambiente

Todas têm padrão; valores inválidos fazem o processo falhar na partida com mensagem objetiva (UT-020). O arquivo `.env.example` replica esta tabela.

### 8.1 API (`apps/api`)

| Variável | Padrão | Faixa ou formato | Descrição |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | `development`, `test`, `production` | Modo de execução |
| `HOST` | `0.0.0.0` | endereço | Interface de escuta |
| `PORT` | `3000` | 1 a 65535 | Porta HTTP |
| `LOG_LEVEL` | `info` | `fatal` a `trace` | Nível do logger |
| `DATABASE_URL` | `postgres://pve_app:pve_app_dev@postgres:5432/pve` | URL | Conexão com o papel `pve_app` (valor de desenvolvimento, não é segredo) |
| `REDIS_URL` | `redis://redis:6379` | URL | Conexão com o Redis |
| `DB_POOL_MAX` | `20` | 1 a 200 | Tamanho máximo do pool |
| `DB_STATEMENT_TIMEOUT_MS` | `5000` | 100 a 60000 | `statement_timeout` por conexão |
| `MIGRATE_ON_START` | `true` | `true`/`false` | Aplica `migrations/*.sql` na partida |
| `MIGRATE_DATABASE_URL` | (vazio: usa `DATABASE_URL`) | URL | Papel `pve_admin`, lido só durante a migração na partida e descartado depois; o pool de execução usa apenas `DATABASE_URL` (T-14) |
| `BODY_LIMIT_BYTES` | `16384` | 1024 a 1048576 | Limite do corpo de requisição |
| `CORS_ORIGINS` | `http://localhost:8090,http://localhost:5173` | lista separada por vírgula | Origens permitidas |
| `TICKETS_PAGE_DEFAULT` | `100` | 1 a `TICKETS_PAGE_MAX` | `limit` padrão |
| `TICKETS_PAGE_MAX` | `500` | 1 a 1000 | `limit` máximo |
| `EVENTS_CHANNEL` | `tickets.changed` | texto | Canal do Pub/Sub |
| `PUBLISH_TIMEOUT_MS` | `200` | 10 a 5000 | Tempo máximo de espera pelo `PUBLISH` |
| `SSE_RETRY_MS` | `2000` | 250 a 60000 | Valor do campo `retry:` |
| `SSE_HEARTBEAT_SECONDS` | `15` | 1 a 120 | Intervalo do comentário `: hb` |
| `SSE_REPLAY_WINDOW_SECONDS` | `120` | 10 a 3600 | Janela de retenção do buffer |
| `SSE_REPLAY_MAX_EVENTS` | `10000` | 100 a 1000000 | Teto de eventos no buffer |
| `SSE_REPLAY_OVERLAP` | `50` | 0 a 1000 | Sobreposição do replay (tolera reordenação) |
| `SSE_MAX_CONNECTIONS` | `10000` | 1 a 100000 | Limite de conexões SSE |
| `SSE_MAX_BUFFERED_BYTES` | `1048576` | 16384 a 67108864 | Teto de bytes pendentes por conexão |
| `SHUTDOWN_GRACE_SECONDS` | `10` | 0 a 120 | Tempo para encerrar conexões no SIGTERM |
| `METRICS_ENABLED` | `true` | `true`/`false` | Expõe `/metrics` |

Dimensionamento do buffer: com 20 escritas/s e janela de 120 s o buffer guarda cerca de 2.400 eventos; o teto de 10.000 cobre até
~83 escritas/s na janela cheia. Acima disso o piso sobe por tamanho, e a janela efetiva encurta (ver alerta em `06`).

### 8.2 Front (`apps/web`, variáveis de build do Vite)

| Variável | Padrão | Faixa | Descrição |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:3000` | URL | Base da API |
| `VITE_POLLING_INTERVAL_MS` | `2000` | 250 a 60000 | Intervalo do modo polling (RF-001); inválido volta a 2000 com aviso no console |
| `VITE_EVENTS_RESYNC_SECONDS` | `0` | 0 ou 5 a 3600 | Ressincronização opcional do modo eventos; 0 desliga |
| `VITE_RESET_JITTER_MS` | `2000` | 0 a 30000 | Atraso aleatório em `[0, valor)` antes de recarregar o snapshot após `reset` (evita tempestade de snapshots, T-15) |
| `VITE_SNAPSHOT_LIMIT` | `100` | 1 a 500 | `limit` do snapshot inicial |
| `VITE_TELEMETRY_INTERVAL_MS` | `2000` | 500 a 60000 | Intervalo de coleta de `/metrics` do dashboard `/telemetry`; inválido volta a 2000 com aviso no console |

Origem e leitura: as variáveis são lidas em tempo de **build** do Vite (`apps/web/src/lib/config.ts` e `apps/web/src/domain/config.ts`, com os avisos no console) e entram na imagem como `ARG` e `ENV` do `apps/web/Dockerfile`, com os padrões da tabela. O `infra/docker-compose.yml` repassa `VITE_POLLING_INTERVAL_MS`, `VITE_EVENTS_RESYNC_SECONDS`, `VITE_RESET_JITTER_MS` e `VITE_TELEMETRY_INTERVAL_MS` (com `:-` e os mesmos padrões, então não é preciso `.env`) e fixa `VITE_API_BASE_URL=http://localhost:3000`; `VITE_SNAPSHOT_LIMIT` só tem o padrão do `Dockerfile`. Mudar uma delas exige reconstruir a imagem do `web` (`docker compose up -d --build --wait`). Se `VITE_API_BASE_URL` mudar, o `connect-src` do CSP no `nginx.conf` precisa acompanhar (`05`).

### 8.3 Benchmark (`bench`)

| Variável | Padrão | Faixa | Descrição |
| --- | --- | --- | --- |
| `CLIENTS` | `1000` | 1 a 20000 | Clientes simulados abertos por modo |
| `WRITES_PER_SECOND` | `20` | 1 a 1000 | Taxa de escrita do k6 |
| `POLL_INTERVAL_MS` | `2000` | 250 a 60000 | Intervalo dos clientes de polling |
| `RAMP_SECONDS` | `10` | 1 a 600 | Duração mínima da rampa de conexão; efetiva = `max(RAMP_SECONDS, CLIENTS / 200)` |
| `WARMUP_SECONDS` | `15` | 5 a 600 | Aquecimento descartado; efetivo = `max(WARMUP_SECONDS, rampa efetiva + 5)` |
| `DURATION_SECONDS` | `60` | 10 a 3600 | Janela de medição |
| `BENCH_REPEATS` | `3` | 1 a 20 | Repetições por modo, alternadas (A,B,A,B,...) |
| `BENCH_MODES` | `polling,events` | subconjunto | Modos executados |
| `BENCH_SEED_TICKETS` | `200` | 0 a 100000 | Tickets semeados antes de cada execução |
| `WRITE_MIX_CREATE_PCT` | `70` | 0 a 100 | Percentual de `POST` entre as escritas; o resto é `PATCH` de `priority`/`description` |
| `SSE_HARNESS_WORKERS` | `4` | 1 a número de CPUs | `worker_threads` do harness de eventos |
| `RESET_JITTER_MS` | `2000` | 0 a 30000 | Mesmo jitter do front, aplicado pelo harness de eventos após `reset` |
| `BENCH_PROFILE` | `full` | `full`, `ci` | `ci` aplica os padrões reduzidos da 8.4 |
| `BENCH_SCENARIO` | `bench` | `bench`, `chaos` | `chaos` executa CH-001 a CH-003 em vez do benchmark (`make chaos`) |
| `BENCH_ENFORCE` | `false` | `true`/`false` | Se `true`, sai com código 3 quando um veredito falhar |
| `BENCH_MIN_REDUCTION_PCT` | `90` | 0 a 100 | Limiar de redução para o veredito de RNF-001 |
| `BENCH_MAX_P95_MS` | `200` | 1 a 60000 | Limiar de P95 para o veredito de RNF-002 |
| `BENCH_API_URL` | `http://api:3000` | URL | API vista da rede do compose |
| `BENCH_DATABASE_URL` | `postgres://pve_admin:pve_admin_dev@postgres:5432/pve` | URL | Papel administrativo (reset, `pg_stat_statements`) |
| `BENCH_CONTAINER_POSTGRES` | `pve-postgres` | nome | Contêiner a amostrar |
| `BENCH_CONTAINER_API` | `pve-api` | nome | Contêiner a amostrar |
| `BENCH_CONTAINER_REDIS` | `pve-redis` | nome | Contêiner a amostrar |
| `BENCH_DOCKER_SOCKET` | `/var/run/docker.sock` | caminho | Socket do Docker Engine (somente leitura de stats) |
| `BENCH_OUTPUT_DIR` | `/results` | caminho | Saída (montada em `./results`) |

### 8.4 Perfil `ci`

| Variável | Valor no perfil `ci` |
| --- | --- |
| `CLIENTS` | `100` |
| `WRITES_PER_SECOND` | `5` |
| `WARMUP_SECONDS` | `5` |
| `DURATION_SECONDS` | `20` |
| `BENCH_REPEATS` | `1` |
| `BENCH_SEED_TICKETS` | `50` |
| `BENCH_ENFORCE` | `true` |
| `BENCH_MIN_REDUCTION_PCT` | `85` (alvo de CI, a calibrar; a fórmula prevê cerca de 91%) |
| `BENCH_MAX_P95_MS` | `500` (alvo de CI com runner compartilhado, a calibrar) |

### 8.5 Teste de carga k6 (`k6/`, ADR 0009)

O teste de carga indicativo é **um único script fixo**, `k6/scenarios/compare.js`, executado nos dois modos; só `MODE` e os parâmetros numéricos mudam. É a ferramenta de "qualquer pessoa executa com Docker"; a referência continua sendo o `make bench` (seção 9, ADR 0005), que usa harness próprio, `pg_stat_statements` e relatório com repetições alternadas.

Os parâmetros são lidos de variáveis de ambiente por `k6/lib/params.js` (função pura, testada em K6-001 e K6-002). Valores fora da faixa **abortam o teste antes de qualquer requisição**, listando todos os problemas de uma vez.

| Variável | Padrão | Faixa | Descrição |
| --- | --- | --- | --- |
| `MODE` | (sem padrão) | `polling`, `events` | Obrigatória no `compare.js`; o `compare.sh` a define em cada rodada |
| `CLIENTS` | `100` | 1 a 2000 | VUs de polling, ou conexões SSE mantidas abertas |
| `WRITES_PER_SECOND` | `10` | 1 a 2500 | Taxa constante de chegada de escritas (`constant-arrival-rate`). É o teto de **pedido**: nesta máquina o teto prático válido foi de cerca de 2.450/s (ver 8.5, "Limites medidos") |
| `WRITE_BATCH` | `0` (automático) | 0 a 50 | Escritas por iteração (`http.batch`). Automático: 1 até 200/s e `min(25, ⌈taxa ÷ 200⌉)` acima; a média continua exatamente `WRITES_PER_SECOND` |
| `K6_MAX_VUS` | `3000` | 10 a 20000 | Teto de VUs do processo (clientes mais escritores); se não couber, o script recusa antes de qualquer requisição |
| `K6_MEM_BUDGET_MB` | `1200` | 128 a 16384 | Orçamento de memória (80% do `mem_limit` de 1536m): a estimativa acima dele **recusa** o teste |
| `DURATION_SECONDS` | `30` | 10 a 300 | Janela de medição |
| `POLL_INTERVAL_MS` | `2000` | 500 a 10000 | Intervalo de polling, com atraso inicial uniforme por cliente |
| `RAMP_SECONDS` | `10` | 1 a 600 | Rampa mínima; efetiva = `max(RAMP_SECONDS, CLIENTS ÷ 200)`, arredondada para cima |
| `WARMUP_SECONDS` | `15` | 5 a 600 | Aquecimento descartado; efetivo = `max(WARMUP_SECONDS, rampa efetiva + 5)` |
| `SEED_TICKETS` | `50` | 1 a 500 | Tickets que devem existir para os `PATCH` (o `setup` cria o que faltar) |
| `WRITE_MIX_CREATE_PCT` | `70` | 0 a 100 | Percentual de `POST`; o resto é `PATCH` de `priority` ou `description` (sem transição de status, logo sem 409) |
| `API_URL` | `http://api:3000` | `http(s)://host[:porta]` | API vista da rede do Compose |
| `OUT_FILE` | `/results/k6/<modo>-<carimbo>.json` | `/results/k6/<nome>.json` ou `/tmp/<nome>.json` | Onde gravar o registro da rodada |

Duração total de uma rodada = aquecimento efetivo + `DURATION_SECONDS`; a janela medida começa depois do aquecimento. Todos os valores numéricos são inteiros decimais de até 9 dígitos, o que recusa decimais, sinais e notação científica.

Variáveis do Compose (`infra/docker-compose.yml`, perfil `tools`):

| Serviço | Entrypoint | Variáveis e padrões |
| --- | --- | --- |
| `k6` | `k6` (use `run /scripts/scenarios/compare.js -e MODE=...`) | `API_URL=http://api:3000`, `K6_NO_USAGE_REPORT=true`, `HOME=/tmp`, `GOMEMLIMIT` (`K6_GOMEMLIMIT`, padrão 1400MiB), `GOMAXPROCS` (`K6_CPUS`), `K6_MEM_BUDGET_MB` e `K6_MAX_VUS`; os parâmetros vão por `-e` |
| `k6-compare` | `/bin/sh /scripts/compare.sh` | As mesmas, mais `CLIENTS`, `WRITES_PER_SECOND`, `DURATION_SECONDS`, `POLL_INTERVAL_MS`, `RAMP_SECONDS`, `WARMUP_SECONDS`, `SEED_TICKETS` e `WRITE_MIX_CREATE_PCT`, com `${VAR:-padrão}` e os padrões da tabela acima |

Ambos usam a imagem `grafana/k6:${K6_VERSION:-0.54.0}`, montam `../k6` em `/scripts` **somente leitura** e `../results` em `/results`, rodam como `${K6_UID:-1000}:${K6_GID:-1000}` com `read_only: true`, `tmpfs` em `/tmp`, `cap_drop: [ALL]` e `no-new-privileges`, limitados por `mem_limit` (`K6_MEM_LIMIT`, padrão 1536m), `cpus` (`K6_CPUS`, padrão 3) e `pids_limit` 1024, e dependem da API saudável. O `compare.sh` explica o código de saída 137 como falta de memória. `K6_UID` e `K6_GID` devem ser o dono de `./results` no host (em Linux); em Docker Desktop o padrão basta.

Atenção a um acoplamento: `CLIENTS`, `WRITES_PER_SECOND`, `POLL_INTERVAL_MS`, `DURATION_SECONDS`, `WARMUP_SECONDS` e `RAMP_SECONDS` têm os mesmos nomes das variáveis do benchmark (8.3). O `.env.example` as deixa vazias (valem os padrões acima, que são menores que os do bench); quem definir `CLIENTS=1000` no `.env` para o `make bench` também muda o `k6-compare`, e as faixas de segurança do k6 (por exemplo, `CLIENTS` até 2000) continuam valendo.

#### Fluxo do `k6-compare`

```mermaid
flowchart TD
  A["docker compose run --rm k6-compare"] --> B["compare.sh: para cada modo, polling e depois events"]
  B --> C{"parâmetros válidos?"}
  C -- não --> X1["aborta antes de qualquer requisição<br/>cada parâmetro com a faixa permitida"]
  C -- sim --> D["setup: lê /metrics e a lista de tickets<br/>cria os que faltam até SEED_TICKETS"]
  D -- "/metrics não respondeu 200" --> X2["a API está no ar?<br/>a rodada falha, sem comparação"]
  D --> E["três cenários em paralelo:<br/>escritores, clientes e observador"]
  E --> F["o observador mede deltas de /metrics<br/>do fim do aquecimento até o fim"]
  F --> G["grava results/k6/modo-carimbo.json"]
  G --> H{"código de saída do k6"}
  H -- "0, ou 99 (limiar violado)" --> I{"era a rodada de polling?"}
  H -- "qualquer outro" --> X3["a rodada falhou<br/>nenhuma comparação é gerada"]
  I -- sim --> J["pausa de 3 s e rodada events"]
  J --> B
  I -- não --> K["table.js lê os dois registros<br/>imprime a tabela e grava compare-carimbo.json"]
```

#### Cenários de uma rodada

| Cenário | Executor | O que faz |
| --- | --- | --- |
| `writers` | `constant-arrival-rate` a `WRITES_PER_SECOND` por segundo, por toda a rodada | `POST /tickets` com probabilidade `WRITE_MIX_CREATE_PCT`%; senão `PATCH` de `priority` ou `description` num ticket sorteado do conjunto semeado. Acima de 200/s as escritas saem em lote (`http.batch`, até 25 por iteração, a média não muda). VUs pré-alocados `max(10, ⌈(taxa ÷ lote) × 0,05 s⌉)`; máximo `max(pré-alocados, 50, 10 × pré-alocados)`, limitado a `K6_MAX_VUS − CLIENTS` |
| `clients` (polling) | `ramping-vus`, sobe até `CLIENTS` na rampa efetiva e mantém | Carrega o snapshot, espera um atraso inicial uniforme em `[0, POLL_INTERVAL_MS)` e chama `GET /tickets?since=` a cada intervalo (sem rajada de recuperação se atrasar); repete enquanto `hasMore` |
| `clients` (eventos) | idem | Carrega o snapshot e mantém `GET /stream?lastEventId=<cursor>` aberto até o fim, com `timeout` igual ao tempo restante e `responseType: 'none'`; o timeout esperado não conta como falha |
| `observer` | 1 VU, 1 iteração | Espera o fim do aquecimento, lê `/metrics`, repete a cada 1 s até o fim e calcula o delta entre a primeira e a última leitura |

Limiares do k6: `http_req_failed{kind:api}` com taxa < 1%; `write_duration` p95 < 1000 ms; `dropped_iterations` ≤ 1% das escritas planejadas. Violar um limiar faz o k6 sair com código 99 (as iterações descartadas são convertidas em escritas pelo tamanho do lote); o `compare.sh` aceita 0 e 99 (a rodada registra a própria validade) e interrompe nos demais.

#### Limites medidos (30/11/2026, nesta máquina)

O teto de pedido de 2.500 escritas/s é uma decisão do dono; o que a stack sustenta é menor. Medições do k6 em polling (20 clientes, janela de 12 s, API real), indicativas: 100/s deu 99,99/s efetivos, p95 de escrita de 2,8 ms e CPU da API de 12%; 500/s deu 500/s, 4,2 ms e 50%; 1.000/s deu 1.000/s, 5,2 ms (lote de 5) e 71%; todas válidas. Com 2.500/s a rodada foi **inválida** (efetiva de 2.442/s, 97,7% do pedido; 1.053 escritas descartadas; p95 de 450 ms; CPU da API de 113%). O teto prático válido é de **cerca de 2.450 escritas/s**, saturado pela CPU de um núcleo do Node da API; o banco (cerca de 2.500 queries/s) e o k6 (abaixo de 1 GiB) não saturaram. Estimativa de memória recusando antes de qualquer requisição, exemplo real: 2.000 clientes de polling a 2.500/s dão "memória estimada 2693 MiB passa do orçamento de 1200 MiB" e cerca de 756 clientes cabem.

#### O que cada rodada mede

| Grandeza | Fonte | Observação |
| --- | --- | --- |
| Queries/s no banco (total, leitura, escrita e por `kind`) | Delta de `db_queries_total` ÷ duração real da janela | Vê a API inteira, inclusive o tráfego de outros clientes na janela |
| Requisições HTTP/s (total e por `kind`) | Delta de `http_requests_total` | Inclui as leituras de `/metrics` do próprio observador (`kind=other`) |
| CPU da API | Delta de `process_cpu_seconds_total` ÷ janela, em % de um núcleo | Só o processo da API |
| Conexões SSE (mínimo e pico) | `sse_clients_connected` menos a linha de base do `setup` | As últimas leituras ficam de fora (disputa com o fechamento dos fluxos pelo k6) |
| Lag da difusão no servidor (p95) | Quantil por interpolação do delta do histograma `sse_event_lag_seconds` | É o lag no servidor, **não** a entrega ao cliente |
| Entrega p50, p95 e p99 | `Date.now() − updatedAt` de cada item novo recebido na janela | **Só no polling.** No modo eventos o k6 não lê o fluxo SSE evento a evento (sem extensão, AD-02) e o resultado é `n/d`, com nota |
| Escritas planejadas × emitidas, p95 de escrita | Contadores e tendência do k6 | |

Registro da rodada (`results/k6/<modo>-<carimbo>.json`, `schemaVersion: 1`): `indicative: true`, `note` ("indicativo; a medição de referência é o make bench"), `mode`, `startedAt`, `params` (com rampa e aquecimento efetivos), `window.seconds`, `valid`, `invalidReasons`, `db`, `http`, `api.cpuPercent`, `sse`, `writer` (inclui `writes_requested`, `writes_emitted`, `writes_requested_per_s`, `writes_effective_per_s`, lote, VUs e descartes), `delivery` (`measurable` e percentis, ou a nota), `clients` e `thresholdsFailed`. O `compare-<carimbo>.json` reúne as duas rodadas, a redução e a expectativa teórica.

Validade da rodada (RN-010, mesmos limiares do ADR 0005): clientes conectados ≥ 99% do alvo (no polling conta clientes que carregaram o snapshot; em eventos, o mínimo de conexões SSE na janela); escritas emitidas ≥ 99% das planejadas; taxa de escrita efetiva (o que a API recebeu por segundo na janela, por deltas de `http_requests_total{kind="write"}`) ≥ 99% da pedida; 5xx e requisições com falha ≤ 0,5%; nenhum reinício de contador da API; janela de medição não vazia. Uma rodada inválida **não** é escondida: aparece com o motivo na tabela e no JSON.

Redução impressa: `(1 − queries/s eventos ÷ queries/s polling) × 100`, com a expectativa teórica `C/T ÷ (C/T + W)` ao lado como contexto.

### 8.6 Carga de demonstração do navegador (US-008, ADR 0011)

O controle "Gerar carga" usa o domínio puro `apps/web/src/domain/demoLoad.ts` (sem I/O: relógio e aleatoriedade injetados) e o hook `apps/web/src/lib/useDemoLoad.ts`. As constantes são exportadas e testadas (UT-091 a UT-099):

| Constante | Valor | Significado |
| --- | --- | --- |
| `MAX_CUSTOM_RATE` | 2500 | Teto da taxa **pedida**, em escritas por segundo (a API não tem limite de taxa; o limite fica no cliente). Não é o que o navegador consegue enviar: o platô medido é de cerca de 1.050 a 1.100/s |
| `MIN_CUSTOM_RATE` | 1 | Mínimo da taxa personalizada; a entrada aceita só inteiros de 1 a 2.500 (até 4 dígitos, sem decimais, sinais ou espaços) |
| Intensidades | Leve 2/s, Normal 5/s (padrão), Alta 15/s | Predefinições; "Personalizado" abre o campo numérico |
| `MAX_DURATION_MS` | 60000 | Teto de uma execução; ao fim, a carga para sozinha |
| `MAX_IN_FLIGHT` | 64 | Requisições abertas ao mesmo tempo; a escrita devida acima disso é descartada e contada, não enfileirada. Medido: com 8 deu 315/s, com 16 cerca de 600/s, com 32 cerca de 1.000/s, com 64 1.097/s e com 128 1.075/s; acima de 64 o navegador (HTTP/1.1, cerca de 6 conexões) só enfileira |
| `MAX_TOTAL_WRITES` | 100000 | Teto de escritas por execução (a 2.500/s, 60 s seriam 150.000 tickets no banco do laboratório); ao atingir, a execução termina sozinha com o motivo `limit` e o resumo diz "limite de 100.000 escritas" |
| `RATE_AVERAGE_MS` | 2000 | Janela da média móvel da taxa efetiva mostrada ao vivo |
| `LOW_RATE_SHARE`, `HINT_AFTER_MS` | 0,8 e 3000 | Efetivo abaixo de 80% do pedido por mais de 3 s mostra a dica de limite (anunciada uma vez por execução) |
| `CATCH_UP_MS` | 250 | Com a aba **visível**, a dívida de um relógio parado além disso é perdoada, sem rajada e sem contar descarte |
| `HIDDEN_CATCH_UP_MS` | 60000 (= `MAX_DURATION_MS`) | Com a aba **oculta** (`isHidden`), o atraso de um temporizador estrangulado é recuperado até esse limite, no máximo os slots livres de requisições em voo por chamada, sem descartar o devido: a média continua a pedida, e os tetos de voo, de escritas e de taxa não são ultrapassados |
| `SUMMARY_MS`, `INDICATOR_END_MS` | 8000 e 4000 | Quanto tempo o resumo de uma carga encerrada fica no controle, e quanto fica no indicador do cabeçalho (`domain/telemetryPrefs.ts`) |
| `MAX_CONSECUTIVE_ERRORS` | 3 | Falhas seguidas (rede ou 5xx) que encerram a execução; um 4xx não é falha do servidor e não conta |
| `POST_SHARE` | 0,7 | Fatia de `POST`; o resto é `PATCH` de `priority` ou `description` (50% cada), só em tickets criados na própria execução; sem ticket criado, a escrita vira `POST` |

Ritmo: a cada tique de 25 ms o planejador calcula quantas escritas já eram devidas (`⌊t × taxa⌋ + 1 − emitidas`), sem acumular rajada. Motivos de término: `finished`, `stopped` (botão ou taxa zero), `errors`, `unmounted` e `limit` (o motivo `hidden` foi removido: a aba oculta não encerra mais a execução, ver 8.7) (100.000 escritas). A tela mostra "pedido X/s · efetivo Y/s" ao vivo (`data-testid` `demo-load-requested`, `demo-load-effective`, `demo-load-rates`, `demo-load-time` e `demo-load-hint`); o resumo diz "pedido X/s · efetivo Y/s · N enviadas · D descartadas · E com erro". O que o navegador não consegue enviar é **descartado e contado**, nunca enfileirado; o pedido de 2.500/s resultou, em 4 s, em 1.073/s efetivos, 4.342 enviadas e 5.728 descartadas, sem erros.

As escritas usam `fetch` direto para a API, **não** o cliente HTTP contado do painel; por isso não entram nos contadores de polling e eventos de `/comparacao` (US-008-CA-04, verificado em E2E-008c). Não há `style` em linha (CSP).

### 8.7 Sessão do shell: coleta e carga acima das rotas (ADR 0013)

O `SessionProvider` (`apps/web/src/app/SessionProvider.tsx`) é montado no `Layout`, **acima do `Outlet`**, e é dono de **uma** coleta de telemetria (`useTelemetry`) e de **uma** execução da carga de demonstração (`useDemoLoad`). Os contextos (`apps/web/src/lib/session.ts`) entregam esse estado às telas; trocar de rota desmonta a página, não a sessão.

```mermaid
stateDiagram-v2
  [*] --> coletando: shell montado (primeira renderização)
  coletando --> coletando: rota muda (a página desmonta, a sessão não)
  coletando --> coletando: aba oculta (continua; o navegador pode estrangular o temporizador)
  coletando --> coleta_imediata: aba volta a ficar visível
  coleta_imediata --> coletando
  state "carga" as carga {
    [*] --> ociosa
    ociosa --> em_andamento: Iniciar (só pelo usuário)
    em_andamento --> resumo: 60 s, 100.000 escritas, 3 erros ou Parar
    resumo --> ociosa: SUMMARY_MS (8 s) no controle; INDICATOR_END_MS (4 s) no cabeçalho
  }
  coletando --> [*]: recarregar a página (F5): tudo em memória é perdido
```

| O que vive na sessão | Detalhe |
| --- | --- |
| Coleta de `/metrics` | Roda continuamente em todas as rotas, com a aba visível ou oculta; barata, não toca o banco e fica fora dos contadores dos painéis. Há coleta imediata ao voltar a aba. Efeito aceito: um scrape a cada `VITE_TELEMETRY_INTERVAL_MS` (2 s) em todas as rotas |
| Histórico | Buffer circular de 15 minutos, em memória; só o recarregamento da página o limpa. `data-points` em `telemetry-page` expõe o número de pontos |
| Preferências de visualização | Janela (`1m`, `5m`, `15m`), eixo (relativo ou relógio), pausa e aba de Detalhes (`TelemetryPrefs`, padrão `5m`, relativo, `latency`) |
| Preferências da carga | Intensidade escolhida (`LoadPrefs.choice`), última taxa e **último texto válido** do campo personalizado (um texto inválido no meio da edição não é guardado) |
| Execução da carga | Uma só, compartilhada entre `/telemetry` e `/comparacao`; o indicador global do cabeçalho (`LoadIndicator`, `data-testid` `load-indicator`, `load-indicator-text`, `load-indicator-stop`, `load-indicator-live`) mostra "Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" e o Parar, em todas as rotas; abaixo de 1280 px só o tempo restante e o Parar |

O que **não** vive na sessão, por desenho: os feeds de `/polling`, `/events` e `/comparacao` (tickets, contadores e entrega medem "enquanto o painel está aberto"; ligar o polling em segundo plano distorceria a comparação). O aria-live só anuncia início, fim, erro e a dica de limite da execução em primeiro plano, nunca uma execução em segundo plano.

## 9. Metodologia do benchmark (ADR 0005)

### 9.1 Cargas

- **Escritor (k6)**: `bench/k6/writer.js` com executor `constant-arrival-rate` a `WRITES_PER_SECOND` por segundo; `WRITE_MIX_CREATE_PCT`% são
  `POST /tickets` e o resto `PATCH /tickets/{id}` alterando só `priority` ou `description` em ticket sorteado do conjunto semeado (evita 409 de transição).
  Roda da rampa até o fim da janela.
- **Clientes de polling (harness Node)**: `CLIENTS` clientes; cada um carrega o snapshot e depois chama `GET /tickets?since=cursor` a cada
  `POLL_INTERVAL_MS`, com atraso inicial uniforme em `[0, POLL_INTERVAL_MS)` para dessincronizar (tráfego realista, não rajada).
- **Clientes de eventos (harness Node)**: `CLIENTS` clientes; cada um carrega o snapshot e abre `GET /stream?lastEventId=cursor` (undici, leitura em fluxo,
  distribuídos em `SSE_HARNESS_WORKERS` threads).
- **Opcional**: `bench/k6/polling-clients.js` valida o harness de polling em ≤ 1.000 VUs (validação cruzada manual, `make bench-crosscheck`).

### 9.2 Medições

| Grandeza | Fonte | Fórmula |
| --- | --- | --- |
| Queries/s no banco (principal) | `pg_stat_statements` filtrado por `userid = pve_app` | `Δ sum(calls) ÷ duração real da janela`; separadas em leitura (`query ~* '^\s*select'`) e escrita |
| Queries/s na API (validação) | `db_queries_total` em `/metrics` no início e no fim da janela | `Δ contador ÷ duração`; discrepância > 5% contra a fonte principal invalida a execução (LT-006) |
| CPU do banco, API e Redis | Docker Engine `GET /containers/{nome}/stats?stream=false`, 1 Hz | `Δ cpu_stats.cpu_usage.total_usage (ns) ÷ Δt (ns) × 100`; 100% = um núcleo |
| Memória | idem | `memory_stats.usage` menos cache de arquivo inativo (campo depende da versão de cgroup, `[A DEFINIR: Léo]` confirmar) |
| Conexões abertas no banco | `SELECT count(*) FROM pg_stat_activity WHERE datname = 'pve' AND usename = 'pve_app'`, 1 Hz | média e máximo na janela |
| Latência de entrega | Harness, por cliente e por ticket | `t_recebimento (Date.now) − Date.parse(ticket.updatedAt)`, contada só para versões com `updatedAt ≥ início da janela` |
| Percentis | Todas as amostras, ordenadas | Rank mais próximo: `P(p) = amostras[ceil(p/100 × n) − 1]` |
| Latência de escrita | k6 | `http_req_duration` p(95) do `POST` e do `PATCH` |

Latência em polling e em eventos usa a mesma fórmula e o mesmo relógio (PRE-02: todos os contêineres compartilham o kernel ou a VM do Docker).

### 9.3 Redução

```
q_polling = mediana das repetições de queries/s (leitura + escrita) no modo polling
q_events  = mediana das repetições no modo eventos
redução%  = (1 − q_events / q_polling) × 100
```

Também se reporta o mínimo e o máximo entre repetições e a razão por repetição (RISK-01). A expectativa teórica `C/T ÷ (C/T + W)`
(para C=1000, T=2 s, W=20: cerca de 96%) é impressa ao lado do resultado medido como contexto, **nunca como substituto**.

### 9.4 Validade (RN-008)

Uma repetição é marcada INVÁLIDA, com motivo, quando qualquer condição ocorre: clientes conectados no regime estável < 99% de `CLIENTS`; escritas
emitidas < 99% do planejado (`dropped_iterations` do k6); discrepância > 5% entre as duas contagens de queries; erro HTTP 5xx > 0,5% das
chamadas do harness; CPU do contêiner do harness (`pve-bench`) > 85% da capacidade durante a janela (RISK-03). Execuções inválidas não entram nas medianas;
se nenhuma repetição de um modo for válida, o veredito é `INCONCLUSIVO`.

### 9.5 Esquema do relatório

`results/report.json` (fonte) e `results/report.md` (renderizado a partir dele, UT-062):

```ts
export interface BenchReport {
  schemaVersion: 1;
  generatedAt: string;                 // ISO 8601
  gitSha: string;
  params: Record<string, string | number | boolean>; // todos os parâmetros efetivos (CLIENTS, WRITES_PER_SECOND, ...)
  hardware: { cpuModel: string; cpuCount: number; memGiB: number; os: string; dockerVersion: string; dockerCpus: number | null };
  runs: Array<{
    mode: 'polling' | 'events';
    repeat: number;
    valid: boolean;
    invalidReasons: string[];
    window: { startedAt: string; seconds: number };
    db: { queriesPerSecond: number; readsPerSecond: number; writesPerSecond: number; cpuPercentMean: number; cpuPercentP95: number; connectionsMean: number; connectionsMax: number };
    api: { cpuPercentMean: number; memMiBMax: number; queriesPerSecondFromMetrics: number };
    redis: { cpuPercentMean: number };
    latencyMs: { p50: number; p95: number; p99: number; samples: number };
    writer: { planned: number; emitted: number; p95Ms: number };
    clients: { target: number; connectedMin: number };
    initialLoad: { queries: number };  // custo do carregamento inicial (rampa), reportado à parte
  }>;
  summary: {
    reductionPercent: { median: number; min: number; max: number } | null;
    expectedReductionPercent: number;  // fórmula teórica, para contexto
    verdicts: { 'RNF-001': 'PASS' | 'FAIL' | 'INCONCLUSIVE'; 'RNF-002': 'PASS' | 'FAIL' | 'INCONCLUSIVE'; 'RNF-003': 'PASS' | 'FAIL' };
  };
}
```

Estrutura do `report.md`: (1) título e aviso "valores só valem para este hardware"; (2) parâmetros; (3) hardware; (4) tabela comparativa (modo × métrica, mediana
e intervalo); (5) veredito dos requisitos; (6) execuções inválidas e motivo; (7) custo do carregamento inicial; (8) custo deslocado para a API; (9) como reproduzir.

### 9.6 Códigos de saída

| Código | Significado |
| --- | --- |
| 0 | Relatório gerado (e, com `BENCH_ENFORCE=true`, vereditos PASS) |
| 2 | Pré-requisito ausente (Docker parado, Compose v2 ausente, porta ocupada); mensagem objetiva na saída de erro (US-001-CA-02) |
| 3 | `BENCH_ENFORCE=true` e algum veredito FAIL ou INCONCLUSIVO |
| 4 | Falha interna do orquestrador (exceção não prevista) |

Os códigos 2, 3 e 4 são os de `scripts/bench.sh`. O `make` devolve sempre 2 quando uma receita falha, qualquer que seja o código do comando; por isso o `make bench` apenas
invoca o script, e o critério "código de saída ≠ 0" de US-001-CA-02 vale nos dois caminhos (ver `07`, seção 4).

## 10. Tratamento de erros

| Camada | Estratégia |
| --- | --- |
| Validação | Falha rápida na borda (400), sem tocar Postgres nem Redis. |
| Banco | `statement_timeout`; erro de conexão ou timeout vira 503 `dependency_unavailable`; violação de `CHECK` nunca chega ao cliente porque a validação já a impede (ver `internal_error`). |
| Redis (publicar) | Falha não desfaz o commit; vira métrica e log. Timeout de `PUBLISH_TIMEOUT_MS`. |
| Redis (assinar) | `retryStrategy` de backoff linear com teto de 3 s; ao reconectar, sobe o piso e envia `reset`. |
| SSE | Erro de escrita fecha só aquela conexão; nada se propaga. |
| Global | `setErrorHandler` mapeia para `problem+json`, anexa `requestId`, registra o stack no log (nunca na resposta). |
| Processo | `unhandledRejection` e `uncaughtException` registram e encerram com código ≠ 0; o Compose reinicia (`restart: unless-stopped`). |

## 11. Concorrência, idempotência e consistência

- **Escritas concorrentes no mesmo ticket**: serializadas pelo Postgres (lock de linha no `UPDATE`); `version` e `change_seq` refletem a ordem de commit das linhas.
- **Ordem de `change_seq` versus ordem de commit**: duas transações podem obter `change_seq` 10 e 11 e confirmar em ordem inversa. Para polling, é a "lacuna de
  cursor" (ADR 0003): janela de microssegundos porque as escritas são instrução única; para SSE, o `id` 11 pode ser difundido antes do 10, o que
  `SSE_REPLAY_OVERLAP` e a idempotência por `version` absorvem.
- **Entrega**: no máximo uma vez no Pub/Sub; "efetivamente uma vez" no cliente porque a aplicação é idempotente por `version` e o replay é sobreposto.
- **Escrita da API não é idempotente** (`POST` repetido cria dois tickets). Está fora do escopo; o mecanismo de `Idempotency-Key` pertence ao projeto irmão de
  mensageria confiável (dívida D-03 em `08`).
- **Consistência de leitura**: o snapshot e o polling leem o estado confirmado (read committed); o cliente converge pelo `version` máximo por ticket.
- **Encerramento gracioso**: no SIGTERM o servidor para de aceitar conexões novas, envia `retry:` e fecha as SSE após `SHUTDOWN_GRACE_SECONDS`; os clientes reconectam
  (a outra instância ou a mesma reiniciada) e caem em replay ou `reset`.
