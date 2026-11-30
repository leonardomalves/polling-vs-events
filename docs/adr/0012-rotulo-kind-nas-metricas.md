# ADR 0012: Rótulo `kind` nas métricas (RF-014)

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-014, US-007-CA-09, RN-011; ADR 0005, ADR 0006, ADR 0007, ADR 0008, ADR 0009

## Contexto

A tese do projeto é que o polling cobra do banco uma leitura por cliente e por intervalo, e que os eventos cobram só as escritas. Para mostrar isso **no servidor** e sem inferência, o painel (`/telemetry`, `/comparacao`) e o teste de carga do k6 precisam saber **que tipo de requisição** gerou cada query e cada resposta HTTP: leitura inicial (snapshot), leitura periódica (poll), releitura de recuperação (resync), escrita ou outra. Antes do rótulo, `db_queries_total` só tinha `op` (`read` ou `write`) e `http_requests_total` só tinha método, rota e status; a rota `GET /tickets` é a mesma para o snapshot e para o polling, e a diferença está no parâmetro `since`.

Restrições:

- **Baixa cardinalidade.** Métricas Prometheus com rótulos abertos explodem em séries; a API é pública no laboratório e não autenticada.
- **Uma instrução por operação** (ADR 0006): a contagem de queries por tipo não pode exigir instrumentar o SQL de outra forma.
- **O contrato HTTP não pode mudar para os clientes existentes.**
- Sem inferência no cliente: a distinção deve vir do servidor.

## Decisão

1. **Rótulo `kind` com lista fechada:** `snapshot`, `poll`, `resync`, `write`, `other`. Aplica-se a `db_queries_total{op,kind}`, `http_requests_total{method,route,status,kind}` e `http_request_duration_seconds{method,route,status,kind}`. A lista vive em `apps/api/src/observability/kind.ts`; nenhum valor de entrada vira rótulo diretamente.
2. **Derivação no servidor, sem depender do cliente:** `POST` e `PATCH` em `/tickets` e `/tickets/:id` são `write`; `GET /tickets` sem `since` é `snapshot` e com `since` é `poll`; o resto é `other` (usa o padrão da rota, não o caminho real). No banco, o `kind` vem do nome da consulta nomeada (ADR 0006): `tickets.snapshot`, `tickets.list_since`, e `tickets.insert`/`update`/`update_probe` (esta última, um `SELECT` emitido em nome de uma escrita, conta como `write`).
3. **Cabeçalho opcional `x-pve-kind: resync`** em `GET /tickets?since=`, para o cliente de eventos declarar uma releitura de recuperação. Só o valor `resync` é reconhecido e apenas junto com `since`; qualquer outro valor é ignorado (a derivação prevalece). O cabeçalho não altera a resposta e está no OpenAPI e no `allowedHeaders` do CORS (`X-Pve-Kind`).
4. **`resync` só existe em HTTP.** No banco a query de uma releitura é a mesma do polling; distinguir exigiria passar o `kind` por toda a camada de repositório. A série `db_queries_total{kind="resync"}` não é criada.
5. **A soma é preservada:** os totais por `op` continuam os mesmos (IT-015); as séries das combinações de `op` e `kind` são semeadas com zero na partida, para dashboards e testes verem zeros em vez de lacunas.
6. **Consumidores:** o painel (`/telemetry`, `/comparacao`) lê o `kind` do `/metrics` para mostrar queries e requisições por tipo; o k6 o usa para o detalhamento por tipo da tabela comparativa (`snapshot`, `poll`, `write`, `other`; o k6 não envia o cabeçalho, então não gera `resync`).

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Rótulo `mode` (`polling` ou `events`) declarado pelo cliente** | O servidor não conhece o modo do cliente; confiaria em um valor enviado por quem não é autenticado e abriria a cardinalidade a qualquer string (RN-011) |
| **Aceitar qualquer valor do cabeçalho `x-pve-kind`** | Cardinalidade ilimitada: um cliente poderia criar séries à vontade. A lista fechada com um único valor aceito do cliente elimina o risco |
| **Distinguir só por rota** | `GET /tickets` é a mesma rota para snapshot, polling e resync; a rota não responde à pergunta |
| **Pôr a query string no rótulo `route`** | Cardinalidade explosiva (um valor de `since` por série) e dado de alto volume nos rótulos |
| **Rotas separadas por tipo** (por exemplo, `/tickets/snapshot` e `/tickets/poll`) | Quebra o contrato REST e os clientes existentes (RF-006), por uma necessidade que é de observabilidade |
| **Métrica nova (`db_queries_by_kind_total`) ao lado da existente** | Duplica contadores que precisam concordar; o rótulo na métrica existente mantém uma única fonte e a soma preservada |
| **Distinguir `resync` também no banco** | Exigiria passar o tipo da requisição pelo repositório só para uma releitura rara que roda o mesmo SQL; o custo no código não paga o ganho |
| **Medir por traços (OpenTelemetry) em vez de rótulo** | Adiado para a v0.2 (DEC-016); um rótulo resolve a pergunta agora, sem novo componente |
| **Deixar a inferência para o painel** (deduzir pelo tráfego) | Estima, não mede: contradiz o princípio "sem inferência" do US-007-CA-09 |

## Consequências

**Positivas**

- O custo por tipo de requisição é medido no servidor, sem inferência, tanto no painel quanto no k6.
- Cardinalidade limitada por construção: no máximo cinco valores, e só `resync` aceita influência do cliente.
- Compatibilidade: totais por `op` inalterados; cabeçalho opcional e ignorado fora da regra; nenhum cliente existente quebra.
- Testado em três níveis: derivação (UT-090, 9 testes), séries e CORS na API real (IT-015, 4 testes) e contrato OpenAPI (CT-001).

**Negativas e riscos**

- Mais séries: `http_requests_total` ganha a dimensão `kind` (multiplicada pelas combinações de método, rota e status já existentes). Aceitável no laboratório; deve ser revisto antes de uma exposição em escala.
- `resync` só em HTTP: o painel não consegue separar no banco as leituras de recuperação das de polling.
- O cabeçalho depende de o cliente enviá-lo: clientes que ressincronizam sem ele contam como `poll` (subnotificação sem prejuízo funcional). No repositório só o front (`resyncSeconds`) o envia.
- Quem fizer consultas PromQL antigas com `sum by (op)` não é afetado; consultas que listam rótulos explicitamente podem precisar de ajuste. O dashboard Grafana provisionado ainda não usa `kind` (não há consulta com esse rótulo em `infra/grafana`).
- Dois clientes diferentes (front e k6) interpretam a mesma lista de forma ligeiramente diferente: o k6 agrupa `resync` (que não gera) em `other`. Mantido por simplicidade.

## Referências

- `docs/01-visao-e-requisitos.md` (RF-014, RN-011, US-007-CA-09), `docs/03-design-detalhado.md` (seções 2.2 e 7.9), `docs/04-estrategia-de-testes.md` (UT-090, IT-015), `docs/05-seguranca-e-ameacas.md` (T-22).
- `apps/api/src/observability/kind.ts`, `apps/api/src/observability/metrics.ts`, `apps/api/openapi.yaml`.
- ADR 0006, ADR 0007, ADR 0008.
