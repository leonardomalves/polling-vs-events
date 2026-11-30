# ADR 0004: Buffer de replay em memória no gateway, com piso de cobertura

- **Status:** Aceita (decisão tomada na documentação de 29/11/2026; implementa a mitigação do RISK-02 do dossiê: "buffer curto por `Last-Event-ID`")
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-003, RN-005, RN-006, RISK-02; ADR 0001, ADR 0002, ADR 0003

## Contexto

O Redis Pub/Sub não guarda histórico (ADR 0002). Ainda assim, RF-003 exige que, após uma queda de conexão, o cliente receba os eventos perdidos a partir do `Last-Event-ID`, dentro de uma janela de retenção,
e o dossiê pede um "buffer curto por `Last-Event-ID`" como mitigação do RISK-02.

Três perguntas precisam de resposta: **onde** guardar os eventos recentes, **como saber** se o buffer cobre o cursor do cliente (IDs não são contíguos) e **o que fazer** quando não cobre. Além disso,
a retomada não pode ser uma nova fonte de carga no banco, sob pena de contradizer RN-006 e de reproduzir, em tempestade de reconexões, o problema do polling.

## Decisão

Cada gateway mantém um **anel de eventos em memória** (`ReplayBuffer`), alimentado pela própria assinatura do canal, com:

1. **Retenção** por janela de tempo (`SSE_REPLAY_WINDOW_SECONDS`, padrão 120) e por tamanho (`SSE_REPLAY_MAX_EVENTS`, padrão 10.000).
2. **Piso de cobertura (`coverageFloorId`)**: maior ID de evento que o buffer **não** garante ter. Inicia, na partida, no maior `change_seq` do banco (lido **depois** de assinar o canal); sobe ao evictar eventos
   (até o ID evictado) e ao detectar lacuna de assinatura (até o maior `change_seq` atual, `raiseFloor`).
3. **Regra de retomada**: cursor `lastId >= piso` → replay de todos os eventos com `id > lastId − SSE_REPLAY_OVERLAP`; cursor abaixo do piso → evento `reset` (o cliente recarrega o snapshot, com jitter).
4. **Sobreposição** (`SSE_REPLAY_OVERLAP`, padrão 50) para tolerar eventos que chegaram fora de ordem; o cliente descarta duplicatas por `version` (RN-002).
5. Replay e registro na lista de conexões vivas ocorrem **no mesmo tick** (sem `await`), eliminando a janela em que um evento ao vivo poderia chegar antes do replay.

O cliente carrega o snapshot antes de abrir o stream e passa o cursor como `lastEventId`, de modo que o banco é lido uma única vez por cliente (RN-006).

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Replay por consulta ao Postgres** (`WHERE change_seq > $lastId`) | Simples e durável, mas **cada reconexão vira uma consulta**; numa queda de rede coletiva ou reinício da API, N clientes consultam o banco ao mesmo tempo, que é o fenômeno que o projeto combate. Fere RN-006. |
| **Buffer no Redis** (lista ou *sorted set* com `ZADD`, `ZRANGEBYSCORE`, TTL) | Compartilhado entre gateways e sobrevive a reinícios, porém reimplementa Streams à mão (retenção, atomicidade de `PUBLISH` + `ZADD`, limpeza) e acrescenta comandos Redis a cada escrita. A melhor evolução é adotar Streams de verdade (ADR 0002, v1.0). |
| **Redis Streams como fonte de replay** | Correto e durável; descartado na v0.1 pela complexidade (ADR 0002). Será implementação alternativa de `ReplayStore`. |
| **Sem replay** (todo reconnect faz snapshot) | Não atende RF-003 e multiplica a carga de leitura em reconexões. |
| **Garantir cobertura por contiguidade de IDs** | Os IDs têm buracos (sequência não transacional, ADR 0003); contiguidade não é verificável. O piso substitui essa prova. |
| **Piso por tempo em vez de por ID** | O cursor do cliente é um ID, não um instante; o gateway não saberia mapear o ID a um instante sem guardar histórico. |

## Consequências

### Positivas

- Replay sem tocar no banco nem no Redis; latência de retomada de microssegundos a milissegundos.
- A garantia é **explícita e testável**: dentro da cobertura, todo evento recebido é reenviado; fora, o cliente é instruído a recarregar (UT-004 a UT-006, PT-002, IT-006 a IT-008).
- Lacunas de assinatura (queda do Redis) são transformadas em `reset` em vez de perda silenciosa; vale também para o reinício da API (buffer vazio, piso no maior `change_seq` atual).
- Multi-instância compatível: IDs globais; cada instância tem o seu buffer e o seu piso; reconectar em outra instância cai em replay ou `reset` corretamente.
- Memória limitada e configurável (`SSE_REPLAY_MAX_EVENTS`, cálculo em `06`, seção 10).

### Negativas

- Não sobrevive a reinícios: após reiniciar, todo cursor antigo recebe `reset`. Custa leituras de snapshot (mitigadas por jitter e limite de 100 itens).
- A janela efetiva encurta se a taxa de escrita ultrapassar `SSE_REPLAY_MAX_EVENTS / SSE_REPLAY_WINDOW_SECONDS` (~83 escritas/s nos padrões); há alerta (`PveReplayBufferNearCap`).
- Não cobre a perda por falha só do `PUBLISH` com Redis saudável (escrita dupla): não há lacuna de assinatura para detectar; mitigação opcional por ressincronização periódica e, depois, outbox (D-03).
- Eventos fora de ordem exigem a sobreposição e a idempotência do cliente; o contrato do cliente passa a ser parte da correção (RN-002, PT-001).
- `since()` é O(n); aceitável para n ≤ 10.000, a otimizar se o perfil mostrar (D-01).
- Memória por gateway multiplica por instância, sem compartilhamento.

## Referências

- `docs/03-design-detalhado.md`, seções 4.3, 5.1, 7.4, 7.5 e 7.6.
- `docs/02-arquitetura.md`, seções 6.3 a 6.5 e 9.
- `docs/04-estrategia-de-testes.md`, UT-001 a UT-006, PT-002, IT-006 a IT-008, CH-001 e CH-002.
- Dossiê "Projetos open source", Projeto 1, RISK-02.
