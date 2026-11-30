# Registro de decisões de arquitetura (ADRs)

Cada ADR segue o formato: **Status, Contexto, Decisão, Alternativas consideradas (com o motivo do descarte), Consequências (positivas e negativas) e Referências**.
Uma decisão vigente só é contrariada por um novo ADR que a substitua; o antigo passa a **Substituída por ADR NNNN** e a linha correspondente em
[`../governance/HISTORICO-E-DECISOES.md`](../governance/HISTORICO-E-DECISOES.md) é atualizada no mesmo commit.

## Índice

| ADR | Título | Status | Origem |
| --- | --- | --- | --- |
| [0001](0001-sse-vs-websocket.md) | SSE em vez de WebSocket | Aceita | Dossiê |
| [0002](0002-pubsub-vs-streams.md) | Redis Pub/Sub em vez de Streams | Aceita | Dossiê |
| [0003](0003-cursor-por-change-seq.md) | Cursor monotônico `change_seq` em vez de timestamps | Aceita | Documentação (29/11/2026) |
| [0004](0004-buffer-de-replay-no-gateway.md) | Buffer de replay em memória no gateway, com piso de cobertura | Aceita | Documentação (mitigação do RISK-02 do dossiê) |
| [0005](0005-metodologia-do-benchmark.md) | Metodologia do benchmark | Aceita | Documentação (mitigação do RISK-01 do dossiê) |
| [0006](0006-pg-direto-sem-orm-e-monorepo-pnpm.md) | `pg` direto sem ORM e monorepo pnpm | Aceita | Documentação |
| [0007](0007-dashboard-de-telemetria-no-cliente.md) | Dashboard de telemetria lendo `/metrics` no navegador, com gráficos SVG próprios | Aceita |
| [0008](0008-redesign-do-painel-tokens-e-css-modules.md) | Redesign do painel: tokens com CSS Modules, sem Tailwind nem Radix | Aceita |

## Relações entre ADRs

- 0001 e 0003: o `id:` do frame SSE é o `change_seq`, o que torna o `Last-Event-ID` nativo útil como cursor.
- 0002 e 0004: o Pub/Sub não retém histórico, então o replay e a honestidade sobre a lacuna ficam no gateway; Streams (v1.0) substituiria o 0004 parcialmente atrás de `ReplayStore`.
- 0003 e 0004: o piso de cobertura é definido em `change_seq` e não pressupõe IDs contíguos.
- 0005 e 0006: contar queries no `pg_stat_statements` só é fiel porque o repositório emite uma instrução por operação, sem ORM.

## Como propor um novo ADR

1. Copie a estrutura de um ADR existente; numere em sequência (próximo: 0009).
2. Preencha ao menos duas alternativas reais com o motivo do descarte e as consequências negativas.
3. Adicione a linha neste índice e na tabela de decisões do histórico.
4. Se substituir outro ADR, marque o antigo como "Substituída por ADR NNNN".
