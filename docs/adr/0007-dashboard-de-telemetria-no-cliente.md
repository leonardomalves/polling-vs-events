# ADR 0007: Dashboard de telemetria lendo `/metrics` no navegador, com gráficos SVG próprios

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** RF-010, RF-012, US-006, RNF-005; ADR 0005, ADR 0013
- **Revisada em 30/11/2026:** a coleta passou a ser única e contínua em todas as rotas (ADR 0013), e os estados de contador passaram a usar o aumento em janela recente (ver Decisão, itens 7 e 8)

## Contexto

O laboratório já expõe métricas Prometheus (`GET /metrics`) e um dashboard Grafana provisionado, mas o painel web só mostra tickets e um contador de requisições. Para julgar a diferença entre polling e eventos, quem avalia o projeto precisa ver tráfego, latência, erros e saturação sem sair do painel e sem depender do Prometheus e do Grafana estarem de pé. O pedido é um dashboard de telemetria completo, com placares e gráficos, seguindo boas práticas de design e de observabilidade (sinais de ouro, métodos USE e RED).

Restrições: o front tem CSP restritiva (sem `unsafe-inline` em scripts), o domínio do front não pode importar I/O, a coleta não pode tocar o banco nem distorcer a comparação polling × eventos (RN-008), e nenhum número pode ser inventado: sem dado, o painel mostra "sem dados".

## Decisão

1. **Fonte de dados:** o navegador lê `GET {API}/metrics` a cada `VITE_TELEMETRY_INTERVAL_MS` (padrão 2000 ms) e interpreta o formato de texto de exposição do Prometheus em um parser puro (`apps/web/src/domain`).
2. **Séries no cliente:** taxas são derivadas da diferença entre duas coletas de contadores (nunca negativas: reinício de contador não gera taxa), quantis vêm da diferença entre duas coletas de histogramas por interpolação linear, e o histórico fica em buffer circular com teto de 15 minutos.
3. **Organização:** sinais de ouro (tráfego, latência, erros, saturação) mais entrega de eventos e dados; os limiares de atenção e crítico são os mesmos de `infra/prometheus/alerts.yml`, definidos em um único módulo.
4. **Gráficos em SVG próprio**, sem biblioteca de gráficos: controle total de acessibilidade (título, descrição, tabela alternativa, tooltip por teclado), compatível com a CSP e sem dependência nova no pacote de produção.
5. **A coleta fica fora da comparação:** as requisições de `/metrics` não entram no contador de requisições do painel, não consultam o banco e são excluídas do tráfego mostrado (`/metrics`, `/healthz`, `/readyz` e `/stream`).
6. **Entrega medida no cliente:** em `/polling` e `/events` o navegador mede a latência de entrega (`Date.now()` no recebimento menos `updatedAt` do ticket), com a premissa de relógio único (mesma máquina, PRE-02).
7. **Coleta única e contínua (revisão de 30/11/2026, ADR 0013):** a coleta de `/metrics` vive no `SessionProvider`, acima das rotas, e roda continuamente em todas elas, com a aba visível ou oculta; trocar de rota não zera o histórico (que existe só em memória: F5 o limpa) e há coleta imediata ao voltar a aba. Continua barata, fora do banco e fora dos contadores dos painéis. Isso **substitui** a pausa automática em aba oculta e a coleta por página do desenho original.
8. **Estado por janela, não por total acumulado (revisão de 30/11/2026):** contador acumulado vira estado pelo aumento nos últimos 60 s, e gauge pelo valor instantâneo (RN-012). Antes, "conexões derrubadas" e "recusadas (503)" usavam o total desde o início da API, e uma única derrubada deixava o painel "Degradado" para sempre. Agora `droppedDelta` e `rejectedDelta` (seguros contra reinício do contador) e `sumRecent(60 s) > 0` decidem o estado (limiares de apresentação, sem regra em `alerts.yml`); `shutdown` fica fora; os totais "desde o início da API" são só informativos.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Embutir o Grafana por iframe** | Depende do Grafana de pé e do acesso anônimo habilitado; não dá controle de acessibilidade nem de layout, e a CSP teria de ser relaxada (`frame-src`). O Grafana continua existindo para análise profunda. |
| **Biblioteca de gráficos (Recharts, ECharts, uPlot)** | Acrescenta dependência e peso ao bundle, e quase todas exigem trabalho extra para tooltip por teclado e tabela alternativa. Para poucos gráficos de linha e um de barras, SVG próprio é pequeno e testável. uPlot fica como opção se a quantidade de pontos crescer muito. |
| **Endpoint JSON agregado na API** (por exemplo `/telemetry`) | Move a lógica de derivação para o servidor e cria um segundo contrato a manter; o formato Prometheus já é o contrato de observabilidade do projeto (RF-010). |
| **Consultar a API HTTP do Prometheus** | Cria dependência de rede entre o navegador e o Prometheus (CORS, porta, CSP) e perde a independência do painel; a janela de 15 minutos no cliente basta para o objetivo. |
| **Empurrar métricas por WebSocket ou SSE** | Cada conexão extra distorceria o próprio experimento, porque conexões SSE contam na saturação medida. |

## Consequências

**Positivas**

- O painel mostra a diferença polling × eventos e a saúde do sistema sem Prometheus nem Grafana.
- Os limiares espelham os alertas, então a leitura do painel e a do Prometheus concordam.
- Sem dependência de gráficos: bundle pequeno, acessibilidade sob controle, CSP intacta.

**Negativas e riscos**

- O histórico existe só enquanto a página está aberta (15 minutos no máximo, nada persistido); a análise longa continua no Grafana.
- Cada aba aberta faz uma coleta de `/metrics` a cada 2 s em **todas** as rotas e também com a aba oculta (revisão de 30/11/2026): carga pequena, mas não nula, e fora do banco. O navegador pode estrangular o temporizador em segundo plano; as taxas vêm de diferenças de contadores, então seguem corretas.
- O navegador precisa de CORS em `/metrics` para a origem do painel (a API já usa `CORS_ORIGINS` globalmente).
- A latência de entrega medida no cliente assume relógio único; em máquinas diferentes ela inclui o desvio entre relógios.

## Referências

- `docs/01-visao-e-requisitos.md` (US-006, RF-012), `docs/06-observabilidade-e-operacao.md` (catálogo de métricas), `infra/prometheus/alerts.yml`.
- Os quatro sinais de ouro (latência, tráfego, erros, saturação), do livro *Site Reliability Engineering*, e os métodos RED e USE.
