# 02. Arquitetura

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Requisitos referenciados estão em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md);
contratos e parâmetros em [`03-design-detalhado.md`](03-design-detalhado.md).

## 1. Princípios de arquitetura

1. **O experimento manda.** Os dois modos compartilham o mesmo modelo de dados, a mesma API de escrita e a mesma UI; só o
   mecanismo de atualização difere. Qualquer diferença de custo medida vem dessa troca e de mais nada (RN-003).
2. **Mínimo de peças.** Um processo de API (REST e gateway SSE juntos), um Postgres, um Redis. Sem ORM, sem broker adicional (ADR 0002, ADR 0006).
3. **Falhar de forma declarada.** Onde o Pub/Sub não garante entrega, o sistema detecta a lacuna e instrui o cliente a recarregar
   (`reset`), em vez de esconder a perda (ADR 0004).
4. **Medir do lado certo.** A carga no banco é contada **no banco** (`pg_stat_statements`), não só na aplicação (ADR 0005).
5. **Idempotência no consumidor.** O cliente tolera duplicata, reordenação leve e replay com sobreposição, porque o servidor
   escolhe a simplicidade (RN-002).

## 2. C4 nível 1: contexto

Notação C4 desenhada com `flowchart` (o tipo C4 do Mermaid é experimental).

```mermaid
flowchart TB
  avaliador(["Avaliador técnico<br/>executa make bench e lê o relatório"])
  operador(["Operador do painel<br/>acompanha tickets em tempo real"])
  sre(["Engenheiro de plataforma<br/>observa banco e gateway"])
  sistema["polling-vs-events<br/>Laboratório: o mesmo painel de tickets em modo polling e em modo eventos, com benchmark reproduzível"]
  docker(["Docker Engine<br/>executa os contêineres e expõe estatísticas de recursos"])

  avaliador -- "make bench, README, results/report.md" --> sistema
  operador -- "navegador: /polling e /events" --> sistema
  sre -- "Grafana e Prometheus" --> sistema
  sistema -- "stats de contêiner via socket do Docker" --> docker
```

## 3. C4 nível 2: contêineres

```mermaid
flowchart LR
  subgraph Navegador
    spa["apps/web<br/>React + Vite<br/>rotas /polling e /events"]
  end

  subgraph Aplicacao["Aplicação"]
    web["pve-web<br/>nginx servindo o build estático"]
    api["pve-api<br/>Node 22 + Fastify<br/>REST + gateway SSE + /metrics"]
  end

  subgraph Dados["Dados"]
    pg[("pve-postgres<br/>PostgreSQL 16<br/>pg_stat_statements")]
    rd[("pve-redis<br/>Redis 7<br/>canal tickets.changed")]
  end

  subgraph Observabilidade["Observabilidade"]
    prom["pve-prometheus"]
    graf["pve-grafana<br/>dashboard provisionado"]
    pgx["pve-postgres-exporter"]
    rdx["pve-redis-exporter"]
    cadv["pve-cadvisor"]
  end

  subgraph Bench["Perfil bench"]
    orq["pve-bench<br/>orquestrador Node + k6<br/>clientes simulados"]
  end

  web -- "serve o JS" --> spa
  spa -- "GET /tickets, POST /tickets, GET /stream" --> api
  api -- "SQL via pg" --> pg
  api -- "PUBLISH / SUBSCRIBE" --> rd
  pgx -- "consultas de estatística" --> pg
  rdx -- "INFO" --> rd
  prom -- "scrape /metrics" --> api
  prom --> pgx
  prom --> rdx
  prom --> cadv
  graf -- "PromQL" --> prom
  orq -- "HTTP e SSE de carga" --> api
  orq -- "pg_stat_statements, pg_stat_activity" --> pg
  orq -- "GET /containers/{nome}/stats" --> docker["Docker Engine socket"]
```

| Contêiner | Responsabilidade | Tecnologia |
| --- | --- | --- |
| `pve-web` | Entregar o build estático do front. | nginx |
| `pve-api` | REST de tickets, gateway SSE, métricas. Um único processo. | Node 22, Fastify, `pg`, `ioredis`, `prom-client` |
| `pve-postgres` | Fonte da verdade dos tickets; contagem de queries por `pg_stat_statements`. | PostgreSQL 16 |
| `pve-redis` | Barramento de eventos (Pub/Sub). Sem persistência de eventos. | Redis 7 |
| `pve-prometheus`, `pve-grafana` | Coleta e visualização. Dashboard e datasource provisionados. | Prometheus, Grafana |
| `pve-postgres-exporter`, `pve-redis-exporter`, `pve-cadvisor` | Métricas de banco, Redis e contêineres para os dashboards. | exporters de comunidade |
| `pve-bench` (perfil `bench`) | Executa o benchmark, simula clientes, escreve o relatório. | Node 22, k6, undici |

## 4. C4 nível 3: componentes da API

```mermaid
flowchart TB
  subgraph Entrada["Borda HTTP"]
    routes_t["api.rest<br/>routes/tickets.ts<br/>POST, PATCH, GET /tickets"]
    routes_s["api.gateway<br/>routes/stream.ts + events/gateway.ts<br/>GET /stream"]
    routes_h["routes/health.ts<br/>/healthz /readyz /metrics"]
    errors["http/errors.ts<br/>problem+json"]
  end

  subgraph Dominio["Domínio puro, sem I/O"]
    ticket["domain/ticket.ts<br/>validação e transições RN-007"]
    cursor["domain/cursor.ts<br/>parse de since e lastEventId"]
    buffer["api.buffer<br/>domain/replayBuffer.ts"]
    frame["domain/sseFrame.ts<br/>serialização de frames"]
  end

  subgraph Infra["Adaptadores"]
    repo["api.db<br/>db/ticketsRepo.ts"]
    pool["db/pool.ts"]
    pub["api.publisher<br/>events/publisher.ts"]
    sub["api.subscriber<br/>events/subscriber.ts"]
    metrics["api.metrics<br/>observability/metrics.ts"]
    config["config.ts<br/>variáveis de ambiente"]
  end

  routes_t --> ticket
  routes_t --> repo
  routes_t --> pub
  routes_s --> cursor
  routes_s --> buffer
  routes_s --> frame
  sub --> buffer
  sub --> routes_s
  repo --> pool
  routes_t --> errors
  routes_s --> errors
  routes_t -.-> metrics
  routes_s -.-> metrics
  repo -.-> metrics
  config -.-> routes_t
  config -.-> routes_s
```

Regra de dependência: o domínio não importa nada de I/O (nem `pg`, nem `ioredis`, nem Fastify); é a única camada com meta de cobertura
≥ 70% obrigatória (RNF-006) e a que recebe testes de propriedade. Os adaptadores são finos e cobertos por testes de integração com
Postgres e Redis reais (Testcontainers).

### 4.1 Responsabilidades

| Componente | Responsabilidade | Estado |
| --- | --- | --- |
| `api.rest` | Validar entrada, aplicar RN-007, chamar o repositório, publicar o evento após o commit, mapear erros em `problem+json`. | Sem estado |
| `api.db` | Consultas nomeadas (catálogo em `03`, seção 7.1: `tickets.insert`, `tickets.update`, `tickets.update_probe`, `tickets.get_by_id`, `tickets.list_since`, `tickets.snapshot`, `cursor.current`). Conta `db_queries_total{op}`. | Pool de conexões |
| `api.publisher` | Serializar o evento e executar `PUBLISH tickets.changed`. Falha de publicação não desfaz o commit (limitação conhecida). | Conexão Redis dedicada |
| `api.subscriber` | Manter a assinatura de `tickets.changed`; alimentar buffer e conexões; ao reconectar, subir o piso de cobertura. | Conexão Redis dedicada em modo subscriber |
| `api.buffer` | Anel em memória dos últimos eventos com piso de cobertura (ADR 0004). | Em memória, por processo |
| `api.gateway` | Registro de conexões SSE, replay na conexão, difusão, heartbeat, proteção de capacidade e de cliente lento. | Conjunto de conexões |
| `api.metrics` | Registro `prom-client` com o catálogo de métricas. | Em memória |

## 5. Deployment

```mermaid
flowchart TB
  subgraph Host["Máquina do avaliador (Linux, macOS ou Windows com Docker Desktop)"]
    subgraph Net["Rede Docker: pve-net"]
      web["pve-web<br/>:80 interno"]
      api["pve-api<br/>:3000"]
      pg[("pve-postgres<br/>:5432<br/>volume pve_pgdata")]
      rd[("pve-redis<br/>:6379")]
      prom["pve-prometheus<br/>:9090"]
      graf["pve-grafana<br/>:3000 interno"]
      pgx["pve-postgres-exporter<br/>:9187"]
      rdx["pve-redis-exporter<br/>:9121"]
      cadv["pve-cadvisor<br/>:8080"]
      bench["pve-bench<br/>perfil bench<br/>monta docker.sock"]
    end
    ports["Portas publicadas só em 127.0.0.1:<br/>8090 web, 3000 api, 3001 grafana, 9090 prometheus,<br/>5432 postgres, 6379 redis"]
  end
  web --- ports
  api --- ports
  graf --- ports
  prom --- ports
```

Notas:

- Todas as portas são publicadas em `127.0.0.1` (RNF-004). Postgres e Redis ficam publicados apenas para depuração local; o
  orquestrador do bench acessa-os pela rede interna.
- O `pve-bench` é o único contêiner que monta o socket do Docker, somente para ler `GET /containers/{nome}/stats`
  (risco documentado em `docs/05`, T-12).
- Limites de arquivos abertos: `pve-api` e `pve-bench` sobem com `ulimits.nofile = 65536`, necessário para 5.000 conexões SSE (RISK-04).
- O volume `pve_pgdata` é descartável por design; `make clean` o remove.

## 6. Fluxos principais

### 6.1 Modo A: polling

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente /polling
  participant A as API (api.rest)
  participant P as PostgreSQL

  C->>A: GET /tickets (snapshot inicial)
  A->>P: SELECT ... ORDER BY change_seq DESC LIMIT 100
  P-->>A: linhas
  A-->>C: 200 items, cursor=900
  loop a cada POLL_INTERVAL_MS (padrão 2000 ms)
    C->>A: GET /tickets?since=900
    A->>P: SELECT ... WHERE change_seq > 900 ORDER BY change_seq LIMIT 100
    P-->>A: 0..n linhas
    A-->>C: 200 items, cursor=900 ou novo, hasMore
    Note over C: aplica itens por version (RN-002)
  end
```

Custo: uma query por cliente por intervalo, mesmo sem mudanças. É a fórmula `CLIENTS / POLL_INTERVAL` do README.

### 6.2 Modo B: escrita, publicação e difusão

```mermaid
sequenceDiagram
  autonumber
  participant W as Escritor (k6 ou UI)
  participant A as API (api.rest)
  participant P as PostgreSQL
  participant R as Redis
  participant S as Subscriber e buffer
  participant G as Gateway SSE
  participant C as Clientes /events

  W->>A: POST /tickets
  A->>P: INSERT ... RETURNING *
  P-->>A: ticket (change_seq=901, version=1)
  A-->>W: 201 ticket
  A->>R: PUBLISH tickets.changed evento(id=901)
  R-->>S: mensagem
  S->>S: buffer.push(evento)
  S->>G: difundir(evento)
  G-->>C: id 901, event ticket, data JSON
  Note over C: aplica se version maior (RN-002)
```

A resposta ao escritor não espera a publicação; a publicação é feita logo após o commit e o seu resultado só vira métrica
(`events_published_total{result}`).

### 6.3 Carregamento inicial e conexão do cliente de eventos

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente /events
  participant A as API
  participant P as PostgreSQL
  participant G as Gateway
  participant B as ReplayBuffer

  C->>A: GET /tickets
  A->>P: SELECT snapshot
  A-->>C: 200 items, cursor=900
  C->>G: GET /stream?lastEventId=900
  G->>B: since(900, overlap=50)
  B-->>G: replay: eventos com id > 850 dentro da cobertura
  G-->>C: event ready (replay=replayed, count=n)
  G-->>C: eventos do replay, depois eventos ao vivo
```

O cliente carrega o snapshot **antes** de abrir o stream e passa o cursor como `lastEventId`; assim nenhum evento entre o snapshot e a
assinatura se perde, e o banco só é lido uma vez (RN-006).

### 6.4 Reconexão com `Last-Event-ID`

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente (EventSource)
  participant G as Gateway
  participant B as ReplayBuffer

  Note over C,G: a conexão cai, a última mensagem recebida tinha id 950
  C->>C: espera retry (padrão 2000 ms)
  C->>G: GET /stream com cabeçalho Last-Event-ID: 950
  G->>B: since(950, overlap=50)
  alt 950 >= coverageFloorId
    B-->>G: eventos com id > 900
    G-->>C: ready (replay=replayed)
    G-->>C: eventos 951..N e sobrepostos 901..950
    Note over C: duplicatas descartadas por version
  else 950 < coverageFloorId (fora da janela ou lacuna)
    B-->>G: reset
    G-->>C: event reset, cursor=N
    C->>C: recarrega snapshot e reabre o stream com lastEventId=cursor
  end
```

### 6.5 Perda de assinatura do Redis

```mermaid
sequenceDiagram
  autonumber
  participant R as Redis
  participant S as Subscriber
  participant P as PostgreSQL
  participant B as ReplayBuffer
  participant C as Clientes

  R--xS: conexão cai
  Note over S: ioredis tenta reconectar com backoff
  R-->>S: reconectado e assinatura refeita
  S->>P: SELECT cursor.current (maior change_seq)
  P-->>S: 1250
  S->>B: raiseFloor(1250)
  Note over B: qualquer cursor abaixo de 1250 passa a receber reset
  S->>C: difunde reset para as conexões abertas
  C->>C: recarrega snapshot
```

### 6.6 Orquestração do benchmark

```mermaid
sequenceDiagram
  autonumber
  participant M as make bench
  participant O as Orquestrador (pve-bench)
  participant PG as PostgreSQL
  participant API as API
  participant K as k6 (escritor)
  participant H as Harness de clientes
  participant D as Docker Engine

  M->>M: preflight (docker info, portas, compose)
  M->>O: docker compose run --rm bench
  loop repetições alternadas A,B,A,B,A,B
    O->>PG: TRUNCATE tickets e seed
    O->>H: conectar CLIENTS clientes (rampa)
    O->>K: iniciar escritas a WRITES_PER_SECOND
    Note over O: aquecimento WARMUP_SECONDS (descartado)
    O->>PG: pg_stat_statements_reset e leitura-base
    loop 1 Hz durante DURATION_SECONDS
      O->>D: stats de postgres, api, redis
      O->>PG: pg_stat_activity (contagem)
    end
    O->>PG: pg_stat_statements (calls por papel pve_app)
    O->>API: GET /metrics (db_queries_total)
    H-->>O: amostras de latência
    O->>O: validar execução (RN-008)
  end
  O->>O: calcular medianas, razões, veredito RNF-001 e RNF-002
  O-->>M: results/report.md e results/report.json
```

## 7. Modelo de dados

### 7.1 Diagrama ER (Postgres)

```mermaid
erDiagram
  TICKETS {
    uuid id PK
    text title
    text description
    text status
    text priority
    int version
    bigint change_seq UK
    timestamptz created_at
    timestamptz updated_at
  }
  SCHEMA_MIGRATIONS {
    text filename PK
    timestamptz applied_at
  }
  TICKETS_CHANGE_SEQ ||--o{ TICKETS : "nextval a cada insert e update"
  TICKETS_CHANGE_SEQ {
    bigint last_value
  }
```

`TICKETS_CHANGE_SEQ` é uma sequência do Postgres, representada como entidade só para documentar a relação. Não há tabela de
eventos: o evento é efêmero (Redis) e o estado é o ticket.

### 7.2 Estruturas no Redis

| Chave ou canal | Tipo | Conteúdo | Retenção |
| --- | --- | --- | --- |
| `tickets.changed` | Canal Pub/Sub | JSON do evento (ver `03`, seção 4) | Nenhuma: entrega no máximo uma vez |

Nenhuma chave persistida em Redis na v0.1. O buffer de replay vive na memória do gateway (ADR 0004).

### 7.3 DDL

Arquivo `apps/api/migrations/0001_init.sql`. Os papéis `pve_admin`, `pve_app` e `pve_monitor` são criados no init do
Postgres (`infra/postgres/init/01-init.sql`, ver `07`).

```sql
-- 0001_init.sql
CREATE SEQUENCE tickets_change_seq AS bigint;

CREATE TABLE tickets (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  status      text        NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  priority    text        NOT NULL DEFAULT 'normal'
                          CHECK (priority IN ('low', 'normal', 'high')),
  version     integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  change_seq  bigint      NOT NULL DEFAULT nextval('tickets_change_seq'),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER SEQUENCE tickets_change_seq OWNED BY tickets.change_seq;
CREATE UNIQUE INDEX tickets_change_seq_key ON tickets (change_seq);

CREATE FUNCTION tickets_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.version    := OLD.version + 1;
  NEW.change_seq := nextval('tickets_change_seq');
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER tickets_touch_bu
  BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION tickets_touch();

GRANT SELECT, INSERT, UPDATE ON tickets TO pve_app;
GRANT USAGE, SELECT ON SEQUENCE tickets_change_seq TO pve_app;
```

```sql
-- tabela de controle criada pelo próprio migrador (apps/api/src/db/migrate.ts)
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename   text        PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
```

O gatilho garante o invariante "toda alteração incrementa `version`, renova `change_seq` e `updated_at`" mesmo que alguém
atualize a linha por fora da API. O `change_seq` é, ao mesmo tempo, cursor de polling (ADR 0003) e ID de evento SSE.

## 8. Decisões de design

| Decisão | Motivo resumido | Detalhe |
| --- | --- | --- |
| SSE em vez de WebSocket | Fluxo unidirecional, HTTP puro, reconexão e `Last-Event-ID` nativos. | ADR 0001 |
| Redis Pub/Sub em vez de Streams | Simplicidade; Streams é a evolução para replay durável. | ADR 0002 |
| Cursor por `change_seq`, não por timestamp | Monotônico e comparável; evita colisão e retrocesso de relógio. | ADR 0003 |
| Buffer de replay em memória no gateway, com piso de cobertura | Replay sem tocar no banco; honestidade sobre a lacuna. | ADR 0004 |
| Contagem de queries no banco; mesmo harness para os dois modos | Evidência que não depende da instrumentação da aplicação; comparação simétrica. | ADR 0005 |
| `pg` direto, monorepo pnpm | Menos abstração entre a query e o `pg_stat_statements`; um único gerenciador de pacotes. | ADR 0006 |
| REST e gateway no mesmo processo | v0.1 é de instância única; separar é uma mudança de deployment, não de código. | Seção 11 |
| Publicação logo após o commit, sem outbox | Foco do laboratório é a leitura; a escrita dupla é limitação declarada. | Seção 9 |
| Evento carrega o ticket completo | O cliente não precisa de nova leitura ao receber o evento (RN-006). | `03`, seção 4 |
| Latência medida com `updatedAt` do banco | Um relógio só (PRE-02), mesma fórmula nos dois modos. | ADR 0005 |

## 9. Consistência e modos de falha

| Cenário | Efeito | Tratamento |
| --- | --- | --- |
| Commit ok, `PUBLISH` falha ou o processo cai entre os dois | Evento perdido; clientes em `/events` não veem a mudança até o próximo `reset` ou ressincronização. | Métrica `events_published_total{result="error"}`; ressincronização opcional do cliente (`VITE_EVENTS_RESYNC_SECONDS`, padrão 0 = desligada); outbox na v0.2 (dívida D-03). |
| Redis fora | Escritas continuam (REST), difusão para; `readyz` falha. | Alerta; ao voltar, subscriber sobe o piso e clientes recebem `reset` (6.5). |
| Postgres fora | Escritas e leituras falham com 503; stream existente continua com eventos já em trânsito. | `readyz` 503; runbook RB-02. |
| Reinício da API | Buffer vazio; conexões SSE caem. | Clientes reconectam; `coverageFloorId` inicia na sequência atual; cursor antigo recebe `reset` (ADR 0004). |
| Cliente lento | Buffer do socket cresce. | Desconexão ao passar `SSE_MAX_BUFFERED_BYTES`; cliente reconecta e faz replay. |
| Eventos fora de ordem entre escritores concorrentes | `id` 11 chega antes do 10. | Sobreposição de replay (`SSE_REPLAY_OVERLAP`) e idempotência por `version` (ADR 0004). |
| Lacuna de commit no cursor de polling (transação de `change_seq` menor confirma depois) | Uma mudança pode ser pulada. | Escritas são instrução única, janela de microssegundos; limitação aceita no lab, alternativa documentada (ADR 0003). |

## 10. Atributos de qualidade e táticas

| Atributo | Meta (alvo) | Táticas |
| --- | --- | --- |
| Desempenho (banco) | Redução de queries/s ≥ 90% (RNF-001) | Evento carrega o ticket completo; leitura só no snapshot; índice único em `change_seq`. |
| Desempenho (latência) | P95 < 200 ms (RNF-002) | Uma serialização por evento e escrita direta nos sockets; sem fila intermediária; sem leitura ao banco no caminho do evento. |
| Confiabilidade | Replay dentro da janela; `reset` fora dela | Buffer com piso de cobertura; subscriber sobe o piso após lacuna; cliente idempotente. |
| Escalabilidade (posterior) | Segundo gateway sem quebrar replay | IDs de evento globais (`change_seq`), buffer por instância, nenhuma afinidade de sessão exigida por correção. |
| Observabilidade | Métricas do catálogo; logs JSON | `prom-client`, `pino` do Fastify com `requestId`, dashboards provisionados. |
| Testabilidade | Domínio puro com ≥ 70% de cobertura | Domínio sem I/O, relógio injetável, Testcontainers para adaptadores. |
| Reprodutibilidade | Só Docker | Compose com versões fixadas, harness e orquestrador em contêiner, relatório com hardware e parâmetros. |
| Segurança | Superfície mínima | Portas em `127.0.0.1`, papéis de banco separados, validação de entrada, limite de corpo, CORS restrito. |
| Manutenibilidade | Troca de componente isolada | Interfaces `EventPublisher` e `ReplayStore` no domínio; SQL concentrado em `ticketsRepo.ts`. |

## 11. Restrições

- Node.js 22 LTS e TypeScript em todo o código (PRE-01).
- PostgreSQL 16 com `pg_stat_statements` habilitado (necessário para a contagem no lado do banco).
- Redis 7 como barramento; sem persistência de eventos.
- Execução em contêineres; o bench exige o socket do Docker montado no `pve-bench`.
- Sem autenticação, multi-instância ou WebSocket na v0.1 (escopo do dossiê).
- Navegadores limitam conexões HTTP/1.1 simultâneas por origem (em geral 6); quem abrir muitas abas na mesma origem em HTTP/1.1 vê as
  conexões SSE enfileiradas. Em HTTP/2 o limite sobe. Não afeta o harness (não usa navegador). Registrado no ADR 0001.

## 12. Evolução futura

| Evolução | Gatilho | Impacto na arquitetura |
| --- | --- | --- |
| Duas ou mais instâncias da API atrás de proxy | Necessidade de escala ou de demonstrar fan-out distribuído | Cada instância assina o canal e mantém o seu buffer; reconexão em outra instância cai em replay ou `reset`; proxy sem buffering de resposta. |
| Outbox transacional para a publicação | Perda de evento por escrita dupla se tornar inaceitável | Tabela de outbox na mesma transação e relay para o Redis; reaproveita o padrão de um projeto irmão do portfólio. |
| Redis Streams como backend de replay | Necessidade de replay durável além da janela ou do reinício | Interface `ReplayStore` com implementação em Streams (`XADD`, `XRANGE`, `MAXLEN`); substitui parcialmente o ADR 0004 e complementa o 0002. |
| Separação do gateway em serviço próprio | Perfis de escala diferentes para REST e SSE | Mesmo código, outro entrypoint; requer a decisão sobre onde publicar. |
| Modo C (long polling) como terceiro ponto de comparação | Pergunta recorrente de avaliadores | Novo modo no harness e no front; não altera o contrato atual. |
| Autenticação | Uso fora do laboratório | Fora do escopo; exigiria revisão de `05` e do ADR 0001 (cookies em SSE). |
