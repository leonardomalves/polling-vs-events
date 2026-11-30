# ADR 0003: Cursor monotônico `change_seq` em vez de timestamps

- **Status:** Aceita (decisão tomada na documentação de 29/11/2026; o dossiê define `GET /tickets?since=` sem fixar o tipo do cursor)
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-003, RF-006, RN-001, RN-002; ADR 0004

## Contexto

O dossiê especifica `GET /tickets?since=` para o polling e `Last-Event-ID` para a retomada do SSE, sem dizer o que `since` é. Ele precisa servir a **dois** mecanismos ao mesmo tempo:
retomar a listagem do polling sem pular nem repetir mudanças e identificar eventos SSE de modo que o `Last-Event-ID` do navegador seja diretamente utilizável.

Propriedades desejadas: ordem total, comparável por `>`, barata de consultar por índice, fácil de serializar como inteiro e sem depender de relógio.

## Decisão

Cada criação **e** cada alteração de ticket recebe um **`change_seq`**, valor de uma sequência do Postgres (`tickets_change_seq`), atribuído por `DEFAULT nextval(...)` no insert e por um gatilho `BEFORE UPDATE` no update.
Esse número é:

- o **cursor** do polling (`since` = último `changeSeq` visto; a consulta é `WHERE change_seq > $1 ORDER BY change_seq LIMIT $2`, com índice único);
- o **`id` do evento SSE** e o `Last-Event-ID`;
- a base do **piso de cobertura** do buffer de replay (ADR 0004);
- acompanhado de `version` por ticket, a base da idempotência no cliente (RN-002).

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **`updated_at` (timestamp) como cursor** | Colide quando duas escritas caem no mesmo instante (obriga `>=` e duplicatas), depende do relógio (retrocessos, deriva, `now()` do início da transação versus `clock_timestamp()`), e não é inteiro compacto para `Last-Event-ID`. |
| **Par `(updated_at, id)` (paginação *keyset*)** | Resolve colisões, mas o cursor vira composto e exige codificação; ainda depende de relógio e dificulta o uso direto como `id` de SSE. |
| **`version` por ticket** | É por ticket, não global: não ordena mudanças entre tickets, logo não serve de cursor de lista. Mantida para idempotência. |
| **UUIDv7 ou ULID como cursor** | Ordenáveis no tempo, mas o ID do ticket é fixo na criação, enquanto o cursor precisa avançar a cada **alteração**. |
| **Cursor por `xmin` ou `pg_current_snapshot()`** | Fecha a lacuna de commit (ver Consequências) e é a alternativa correta para produção com muitas escritas concorrentes, mas é específica do Postgres, mais difícil de explicar e de testar; fica como evolução (D-08). |
| **Replicação lógica / CDC (LSN)** | Cursor perfeito de ordem de commit, porém exige slot de replicação e um consumidor de CDC: peso fora do laboratório. |
| **Sequência global separada (tabela de eventos)** | Duplicaria o estado e criaria a "tabela de outbox" que o projeto deliberadamente adia (v0.2). |

## Consequências

### Positivas

- Um único conceito (inteiro monotônico) para polling, SSE e replay; o `EventSource` o reenvia sozinho em `Last-Event-ID`.
- Consulta eficiente e previsível por índice único; custo constante por página.
- Sem dependência de relógio para ordem; o relógio só entra na janela de retenção, que é tempo desde a emissão.
- O gatilho garante o invariante (`version + 1`, novo `change_seq`, `updated_at`) mesmo para `UPDATE` feito fora da API (IT-012).
- `bigint` convertido para `number` é seguro até 2^53; muito além do necessário.

### Negativas

- **Lacuna de commit**: a ordem de `change_seq` é a de *alocação*, não a de *commit*. Se a transação A obtém 10 e a B obtém 11, B pode confirmar antes de A; um cliente que leu até 11 nunca verá 10 no polling. No laboratório, as escritas são uma única instrução em autocommit, de modo que a janela é de microssegundos, e o impacto é uma mudança perdida no polling até a próxima alteração daquele ticket. Registrada como dívida D-08 e como limitação conhecida; a alternativa de produção é o cursor por `xmin`/snapshot.
- Buracos na sequência (transações abortadas consomem valores): o cursor não pode assumir contiguidade; o piso do ADR 0004 não depende disso.
- A sequência é um ponto serializado (`nextval`); o custo é desprezível na escala do laboratório.
- Restaurar um banco antigo ou recriar a sequência faz o cursor dos clientes ficar à frente do estado (D-11); clientes abertos devem ser recarregados.
- Acopla o contrato público (`changeSeq`) ao mecanismo de armazenamento; mudar para outro cursor é uma mudança de contrato (cuidado na `1.0`).

## Referências

- Documentação do PostgreSQL sobre sequências (`nextval` é não transacional) e sobre `CREATE TRIGGER`.
- `docs/02-arquitetura.md`, seção 7.3 (DDL) e seção 9 (consistência).
- `docs/03-design-detalhado.md`, seções 7.1 e 11.
- `docs/08-roadmap-e-riscos.md`, D-08 e D-11.
