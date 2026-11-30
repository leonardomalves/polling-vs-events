# ADR 0002: Redis Pub/Sub em vez de Streams

- **Status:** Aceita (decisão do dossiê, 28/11/2026; documentada em 29/11/2026). Evolução prevista: Streams como backend de replay opcional (v1.0).
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-002, RF-003, RISK-02; ADR 0001, ADR 0004

## Contexto

Quando um ticket é criado ou alterado, o evento precisa chegar a **todos os gateways SSE** (hoje um, no roadmap vários) para que cada um o difunda às suas conexões.
O barramento deve ser simples de operar, rápido, e já presente na stack (Redis, conforme o dossiê). O laboratório demonstra a redução de carga no banco, não confiabilidade de
mensageria; confiabilidade de entrega é objeto de um projeto irmão do portfólio.

Ao mesmo tempo, o requisito RF-003 exige retomada após queda dentro de uma janela, e o dossiê aponta o risco RISK-02: o Pub/Sub perde eventos para quem está desconectado.

## Decisão

Usar **Redis Pub/Sub** no canal `tickets.changed`:

- o publicador (rota de escrita) executa `PUBLISH` **após o commit** no Postgres;
- cada gateway mantém uma conexão dedicada com `SUBSCRIBE`;
- a retomada de clientes **não** depende do Redis: é responsabilidade do buffer em memória do gateway (ADR 0004);
- lacunas de assinatura são detectadas e viram `reset` (`02`, seção 6.5; `03`, seção 7.5).

Redis Streams fica registrado como evolução para replay durável e compartilhado entre instâncias (v1.0), atrás da interface `ReplayStore`.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Redis Streams** (`XADD`, `XREAD`, `XRANGE`, `MAXLEN`) | Resolveria o replay de forma durável e compartilhada, e é a evolução natural. Descartado na v0.1 por **simplicidade**: exige política de retenção, leitura bloqueante com cursor por instância, tratamento de IDs do Redis versus `change_seq` e mais superfície de teste, sem alterar a métrica que o laboratório quer provar (queries/s no banco). O replay em memória cobre o requisito com uma fração do código. |
| **PostgreSQL `LISTEN`/`NOTIFY`** | Eliminaria o Redis, mas amarra a difusão a conexões de banco (uma por gateway, fora do pool), tem limite de tamanho de carga (da ordem de 8 KB por notificação, o que obrigaria a enviar só o ID e **reler o ticket**, voltando a consultar o banco por evento, o oposto do objetivo) e não é a stack do dossiê. |
| **Kafka, RabbitMQ ou NATS** | Peso operacional desproporcional para um laboratório de "sobe com um comando"; o volume não justifica (a mesma lógica do ADR 0001 do projeto de outbox). |
| **`EventEmitter` em processo** | Funciona só com uma instância; impede a evolução para multi-instância e não exercita o caminho realista de produção. |
| **Pub/Sub fragmentado (`SSUBSCRIBE`)** | Otimização para clusters Redis, sem benefício neste cenário. |

## Consequências

### Positivas

- Uma peça já presente, com API mínima (`PUBLISH`, `SUBSCRIBE`) e latência muito baixa.
- Difusão a vários gateways é o comportamento nativo do Pub/Sub, sem *consumer groups*.
- O evento carrega o ticket completo, então o caminho de entrega **não toca o banco** (RN-006).
- Falhas ficam explícitas: a lacuna vira métrica (`events_published_total{result="error"}`, `redis_subscriber_connected`) e `reset`.
- Troca por Streams é localizada em `ReplayStore` e no subscriber.

### Negativas

- **Entrega no máximo uma vez**: mensagem publicada com o gateway desconectado do Redis se perde (RISK-02). Mitigação: piso de cobertura e `reset` (ADR 0004), mas isso converte perda em recarga do snapshot, o que custa leituras no banco.
- Sem histórico: quem reinicia perde o buffer; cursores antigos caem em `reset`.
- Escrita dupla (commit no Postgres e `PUBLISH` não são atômicos): a perda por falha só do `PUBLISH` não gera lacuna de assinatura e só é coberta por ressincronização opcional (`VITE_EVENTS_RESYNC_SECONDS`) até o outbox da v0.2.
- Sem garantia de ordem entre publicadores concorrentes: a ordem de chegada pode diferir da de `change_seq`; tratada por sobreposição de replay e idempotência por `version` (ADR 0004).
- Depender de Redis aumenta o conjunto de falhas possíveis (cobertas pelo CH-001).

## Referências

- Documentação do Redis sobre Pub/Sub (semântica *at-most-once*) e sobre Streams (`XADD`, `XRANGE`, `XREAD`).
- `docs/02-arquitetura.md`, seções 6.2, 6.5 e 9.
- `docs/03-design-detalhado.md`, seções 5.2, 7.3 e 7.5.
- `docs/08-roadmap-e-riscos.md`, RISK-02, RISK-05, D-03 e D-04.
- Dossiê "Projetos open source", Projeto 1, ADRs e riscos.
