# ADR 0001: SSE em vez de WebSocket

- **Status:** Aceita (decisão do dossiê, 28/11/2026; documentada em 29/11/2026)
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-002, RF-003, RF-009; ADR 0002, ADR 0004

## Contexto

O modo eventos precisa empurrar mudanças de tickets do servidor para o navegador. O fluxo é **unidirecional**: o cliente só recebe; as escritas continuam
em `POST /tickets` e `PATCH /tickets/{id}` por HTTP comum. O cliente também precisa se recuperar de quedas de conexão sem perder eventos (RF-003), e o gateway
precisa conviver com milhares de conexões abertas (benchmark com 1.000 a 5.000 clientes) sem estado de aplicação complexo.

Os critérios de decisão foram: aderência ao fluxo (uma via), simplicidade operacional (proxies, HTTP/2, observabilidade), reconexão e retomada nativas, custo de implementação e custo por conexão.

## Decisão

Usar **Server-Sent Events (SSE)** em `GET /stream`, com:

- `EventSource` no navegador, que reconecta sozinho e reenvia o último `id` recebido no cabeçalho `Last-Event-ID`;
- `id:` do frame igual ao `change_seq` do ticket (ADR 0003), o que dá ao cliente um cursor de retomada de graça;
- eventos nomeados (`ready`, `ticket`, `reset`), heartbeat em comentário e `retry:` configurável (`03`, seção 4);
- retomada pelo buffer do gateway (ADR 0004), com `reset` quando não for possível.

WebSocket não é implementado; aparece apenas neste ADR.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **WebSocket** | Canal bidirecional que o problema não pede. Exige reimplementar reconexão com *backoff*, retomada por cursor e *heartbeat* na aplicação; protocolo próprio após o *upgrade*, com menos suporte direto em proxies, ferramentas HTTP e `curl`; mais estado por conexão. O ganho (baixa latência bidirecional, binário) não é necessário para notificar tickets. |
| **Long polling** | Continua sendo uma requisição por evento por cliente e uma consulta ao banco por ciclo, a menos que o servidor "estacione" a requisição, o que reinventa o SSE pior: sem formato de mensagem e sem retomada nativa. Como ponto de comparação adicional, fica no roadmap (modo C, v1.0). |
| **Polling puro** | É exatamente o modo A, o contraste do projeto. |
| **WebTransport / HTTP/3 streams** | Maturidade e suporte de ferramentas ainda a avaliar `[A DEFINIR: Léo]`; complexidade desproporcional ao laboratório. |
| **gRPC streaming** | Exige *gRPC-web* e proxy no navegador; peso de ferramenta incompatível com a meta de "sobe com um comando" e dependências mínimas. |

## Consequências

### Positivas

- HTTP puro: atravessa a maioria de proxies e balanceadores, é testável com `curl`, visível em qualquer ferramenta de rede e instrumentável com as mesmas métricas HTTP.
- Reconexão e `Last-Event-ID` nativos reduzem código de cliente e as superfícies de bug.
- Formato de texto simples (`id`, `event`, `data`) facilita o teste de contrato (CT-004) e o harness de carga sem biblioteca específica.
- Uma serialização por evento pode ser reaproveitada para todas as conexões (ADR 0005, fan-out).
- Custo por conexão baixo e sem protocolo de *handshake* próprio.

### Negativas

- Unidirecional: se o produto passar a exigir envio do cliente em tempo real (colaboração, *typing*), a decisão precisa ser revista.
- Só texto (UTF-8); dados binários exigiriam codificação.
- Em HTTP/1.1 navegadores limitam em geral a 6 conexões simultâneas por origem, e cada aba com SSE consome uma; em HTTP/2 o limite é muito maior. O laboratório serve o front por HTTP/1.1 em `localhost`, então várias abas na mesma origem podem enfileirar conexões; o harness de carga não usa navegador e não é afetado.
- `EventSource` não permite cabeçalhos personalizados (por exemplo `Authorization`), o que complica autenticação por token; soluções são cookie `SameSite`, polyfill baseado em `fetch` ou token efêmero na URL. Fora do escopo da v0.1 (sem autenticação), mas registrado em `05`, seção 9.
- Conexões longas exigem proxies sem *buffering* de resposta e com *timeouts* de ociosidade maiores que o heartbeat (`X-Accel-Buffering: no`, `SSE_HEARTBEAT_SECONDS` = 15).
- Cada conexão aberta ocupa um descritor de arquivo; exige `ulimits` explícitos e limite de conexões (RF-009, RISK-04).

## Referências

- WHATWG HTML Living Standard, seção *Server-sent events* (formato do fluxo, `Last-Event-ID`, `retry`).
- RFC 6455 (WebSocket) para a comparação de protocolo.
- `docs/03-design-detalhado.md`, seção 4 (protocolo SSE) e seções 6.2 e 6.3 (máquinas de estado).
- `docs/05-seguranca-e-ameacas.md`, T-09 e T-10.
- Dossiê "Projetos open source", Projeto 1, ADRs.
