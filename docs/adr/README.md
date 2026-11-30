# Registro de decisões de arquitetura (ADRs)

Cada ADR segue o formato: **Status, Contexto, Decisão, Alternativas consideradas (com o motivo do descarte), Consequências (positivas e negativas) e Referências**.
Uma decisão vigente só é contrariada por um novo ADR que a substitua; o antigo passa a **Substituída por ADR NNNN** e a linha correspondente em
[`../governance/HISTORICO-E-DECISOES.md`](../governance/HISTORICO-E-DECISOES.md) é atualizada no mesmo commit.

Todos os treze ADRs estão **Aceitos** em 30/11/2026. Nenhum foi substituído (os ADRs 0007 e 0011 foram revistos no próprio texto em 30/11/2026, por causa do ADR 0013); o 0009 teve a decisão revista no mesmo dia, antes de qualquer código (ver o histórico dele).

## Índice

| ADR | Título | Status | Origem |
| --- | --- | --- | --- |
| [0001](0001-sse-vs-websocket.md) | SSE em vez de WebSocket | Aceita | Dossiê |
| [0002](0002-pubsub-vs-streams.md) | Redis Pub/Sub em vez de Streams | Aceita | Dossiê |
| [0003](0003-cursor-por-change-seq.md) | Cursor monotônico `change_seq` em vez de timestamps | Aceita | Documentação (29/11/2026) |
| [0004](0004-buffer-de-replay-no-gateway.md) | Buffer de replay em memória no gateway, com piso de cobertura | Aceita | Documentação (mitigação do RISK-02 do dossiê) |
| [0005](0005-metodologia-do-benchmark.md) | Metodologia do benchmark | Aceita | Documentação (mitigação do RISK-01 do dossiê) |
| [0006](0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | `pg` direto sem ORM e monorepo pnpm | Aceita | Documentação |
| [0007](0007-dashboard-de-telemetria-no-cliente.md) | Dashboard de telemetria lendo `/metrics` no navegador, com gráficos SVG próprios | Aceita | Pedido de 30/11/2026 (US-006) |
| [0008](0008-redesign-do-painel-tokens-e-css-modules.md) | Redesign do painel: tokens com CSS Modules, sem Tailwind nem Radix | Aceita | Pedido de 30/11/2026 (US-007) |
| [0009](0009-k6-como-servico-de-linha-de-comando.md) | k6 como serviço de linha de comando, com script fixo; `loadlab` descartado | Aceita | Pedido de 30/11/2026 (US-009); decisão do dono |
| [0010](0010-execucao-por-qualquer-pessoa-compose-na-raiz.md) | Execução por qualquer pessoa: `compose.yaml` na raiz, sem `make` e sem `.env` | Aceita | Pedido de 30/11/2026 (RF-017) |
| [0011](0011-carga-de-demonstracao-no-navegador.md) | Carga de demonstração no navegador | Aceita | Pedido de 30/11/2026 (US-008) |
| [0012](0012-rotulo-kind-nas-metricas.md) | Rótulo `kind` nas métricas | Aceita | ADR 0008 (RF-014) |
| [0013](0013-estado-de-sessao-no-shell.md) | Estado de sessão no shell: telemetria e carga sobrevivem à navegação | Aceita | Defeito relatado pelo dono em 30/11/2026 (US-008) |


## Relações entre ADRs

```mermaid
flowchart LR
  A1["0001 SSE"] --- A3["0003 cursor change_seq"]
  A2["0002 Pub/Sub"] --- A4["0004 buffer de replay"]
  A3 --- A4
  A5["0005 metodologia do benchmark"] --- A6["0006 pg direto"]
  A5 --> A9["0009 k6 CLI, loadlab descartado"]
  A6 --> A12["0012 rótulo kind"]
  A7["0007 telemetria no cliente"] --> A8["0008 redesign do painel"]
  A8 --> A12
  A8 --> A11["0011 carga de demonstração"]
  A7 --> A11
  A11 --> A13["0013 estado de sessão no shell"]
  A7 --> A13
  A8 --> A13
  A9 --> A10["0010 compose na raiz"]
  A12 --> A9
  A9 -. "descarta o serviço; mantém a carga no navegador" .-> A11
```

- 0001 e 0003: o `id:` do frame SSE é o `change_seq`, o que torna o `Last-Event-ID` nativo útil como cursor.
- 0002 e 0004: o Pub/Sub não retém histórico, então o replay e a honestidade sobre a lacuna ficam no gateway; Streams (v1.0) substituiria o 0004 parcialmente atrás de `ReplayStore`.
- 0003 e 0004: o piso de cobertura é definido em `change_seq` e não pressupõe IDs contíguos.
- 0005 e 0006: contar queries no `pg_stat_statements` só é fiel porque o repositório emite uma instrução por operação, sem ORM.
- 0005 e 0009: o `make bench` é a referência; o k6 do 0009 é um caminho indicativo, mais leve e sem privilégio, que reaproveita os mesmos critérios de validade.
- 0006 e 0012: o `kind` de cada query vem do nome da consulta nomeada, o que só é possível porque cada operação é uma instrução única do repositório.
- 0007, 0008 e 0012: a telemetria e a comparação leem `/metrics`; o `kind` (0012, decidido junto do redesign do 0008) permite ver custo por tipo de requisição sem inferência.
- 0008 e 0011: o controle de carga mora no cabeçalho das telas do redesign e herda a CSP rígida, os tokens e a regra de primeira dobra.
- 0009 e 0011: o 0009 descarta o serviço que executaria o k6 a pedido do navegador; o 0011 mantém a única carga gerada pelo navegador, com teto de pedido de 2.500 escritas/s limitado no cliente (o navegador atinge cerca de 1.050 a 1.100/s).
- 0007, 0011 e 0013: a coleta de telemetria e a execução da carga passam a viver na sessão do shell (0013), o que revisa a pausa em aba oculta do 0007 e a parada ao ocultar a aba do 0011.
- 0009 e 0010: o k6 só é "executável por qualquer pessoa" porque o Compose da raiz (0010) sobe tudo sem `make` e sem `.env`.

## Como propor um novo ADR

1. Copie a estrutura de um ADR existente; numere em sequência (próximo: **0014**).
2. Preencha ao menos duas alternativas reais com o motivo do descarte e as consequências negativas.
3. Adicione a linha neste índice e na tabela de decisões do histórico (uma nova `DEC-NNN`, com data, motivo, alternativas e fonte).
4. Se substituir outro ADR, marque o antigo como "Substituída por ADR NNNN" e a decisão antiga como **Substituída** no histórico.
5. Descreva também o porquê no corpo do commit; se a fonte não registra o motivo, escreva "motivo não registrado".
6. Valide os diagramas Mermaid e confira que os links relativos não estão quebrados.
