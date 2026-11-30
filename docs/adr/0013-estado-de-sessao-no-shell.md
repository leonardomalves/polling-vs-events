# ADR 0013: Estado de sessão no shell: telemetria e carga sobrevivem à navegação

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-006, US-008, RF-012, RF-015, RN-012; ADR 0007, ADR 0008, ADR 0011

## Contexto

O dono do projeto relatou um defeito em 30/11/2026: "mudo de aba e perco os dados". Ao iniciar o "Gerar carga" em `/telemetry` e navegar para outra rota, o histórico da telemetria zerava e a carga era cancelada. Com a aba **do navegador** oculta, a carga parava e a coleta pausava.

A causa era estrutural: a coleta de `/metrics` e a execução da carga viviam **dentro da página** (hooks montados por `TelemetryPage` e `DemoLoadControl`). Desmontar a página, que é o que a troca de rota faz, encerrava tudo. A aba oculta era, por desenho (ADR 0007 e ADR 0011), um motivo de pausa e de parada. A decisão original estava errada para o uso real: o avaliador inicia uma carga e vai olhar `/comparacao`.

Restrições: a CSP é rígida e não há dependência nova a justificar; o domínio continua puro e sem I/O; os feeds de `/polling`, `/events` e `/comparacao` medem "enquanto o painel está aberto" e **não** podem passar a rodar em segundo plano (distorceria a comparação); nenhum número pode ser inventado (RN-009); a carga continua sendo ação do usuário, com limites.

## Decisão

1. **Provedor de sessão acima das rotas.** O `SessionProvider` (`apps/web/src/app/SessionProvider.tsx`) é montado no `Layout`, acima do `Outlet`, e é dono de **uma** coleta de telemetria e de **uma** execução da carga. Os contextos ficam em `apps/web/src/lib/session.ts`; as telas só os leem.
2. **Preferências na sessão.** A janela (1, 5 ou 15 min), o eixo, a pausa, a aba de Detalhes, a intensidade escolhida e o último valor **válido** do campo personalizado sobrevivem à troca de rota (`domain/telemetryPrefs.ts`).
3. **Indicador global no cabeçalho.** `LoadIndicator` mostra, em todas as rotas, "Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" e o botão Parar; acima de 1280 px mostra pedido e efetivo, abaixo só o tempo restante e o Parar. O resumo da execução encerrada permanece onde há o controle (`SUMMARY_MS`, 8 s) e sai do cabeçalho depois de `INDICATOR_END_MS` (4 s). O cabeçalho mantém 48 px e não corta texto.
4. **Coleta contínua em todas as rotas.** Barata (um `GET /metrics` a cada 2 s), não toca o banco e fica fora dos contadores dos painéis. Há coleta imediata ao voltar a aba.
5. **Aba oculta não para nada.** A coleta e a carga continuam. O navegador pode estrangular os temporizadores; as taxas da telemetria vêm de diferenças de contadores, então seguem corretas, e o pacing da carga (`domain/demoLoad.ts`) recupera o atraso do temporizador estrangulado quando `isHidden` (`HIDDEN_CATCH_UP_MS` de 60 s, no máximo os slots livres de requisições em voo por chamada, sem descartar o devido e sem passar dos tetos). Com a aba visível, um relógio travado segue sendo perdoado depois de 250 ms. O motivo de parada `hidden` foi **removido**.
6. **Feeds por página, por desenho.** `/polling`, `/events` e `/comparacao` continuam com estado por página. Recarregar a página (F5) limpa o histórico: ele existe só em memória.
7. **Limites mantidos.** Uma execução por vez, 60 s, 1 a 2.500 escritas/s (pedido), 64 em voo, 100.000 escritas, três erros param; o aria-live só anuncia início, fim, erro e a dica de limite, nunca uma execução em segundo plano.

```mermaid
flowchart TB
  subgraph shell["Layout (shell)"]
    SP["SessionProvider<br/>1 coleta + 1 carga + preferências"]
    LI["LoadIndicator (cabeçalho)"]
    OUT["Outlet (rota atual)"]
  end
  SP -- "contextos de lib/session.ts" --> LI
  SP -- "contextos de lib/session.ts" --> OUT
  OUT --> T["/telemetry"]
  OUT --> C["/comparacao"]
  OUT --> P["/polling e /events<br/>feeds por página, por desenho"]
  SP --> A["API: GET /metrics, POST e PATCH /tickets"]
```

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Persistir em `sessionStorage` ou `localStorage`** | Ninguém pediu persistência entre recarregamentos; adiciona estado a serializar, versionar e invalidar (uma carga "em andamento" restaurada após F5 seria mentira), e a CSP e a privacidade ficam mais complicadas. O histórico fica só em memória, e F5 o limpa por desenho |
| **Manter o estado por página e apenas avisar o usuário** ("trocar de tela cancela a carga") | Põe a limitação no usuário em vez de corrigir a causa; o relato do dono mostra que o comportamento é surpreendente |
| **Store global (Zustand, Redux)** | Dependência nova para dois contextos; o React já oferece contexto e hooks, e o estado a compartilhar é pequeno e bem delimitado |
| **Web Worker para a carga** | Sem necessidade comprovada: o estrangulamento de temporizadores é tratado pelo pacing, e o worker exigiria `worker-src` na CSP e mais um artefato de build |
| **Parar a carga e pausar a coleta ao ocultar a aba** (o desenho anterior) | Era a causa do defeito: apagava o trabalho do usuário e deixava buracos no histórico |
| **Coletar também os feeds de `/polling` e `/events` em segundo plano** | Distorceria a comparação (ligar o polling fora da vista muda o que se mede); esses feeds medem "enquanto o painel está aberto" |

## Consequências

**Positivas**

- O histórico e a carga sobrevivem à troca de rota e à aba oculta; o usuário vê o andamento em todas as rotas e para a carga de qualquer uma.
- Uma coleta e uma execução, em vez de uma por página: menos requisições duplicadas e nenhum estado duplicado.
- Testado: critérios US-008-CA-09 a CA-15, UT-101 e E2E-009a a E2E-009f, além do indicador em `E2E-LAYOUT` e `E2E-TEXT`.

**Negativas e riscos**

- A telemetria faz um scrape de `/metrics` a cada 2 s em **todas** as rotas, inclusive nas que não a mostram (efeito aceito: leve, fora do banco e fora dos contadores).
- Uma carga esquecida em segundo plano continua escrevendo até 60 s ou 100.000 escritas. Mitigação: nunca começa sozinha, tem tetos, o indicador e o Parar aparecem em todas as rotas (T-24 em `05`).
- Com a aba oculta o navegador estrangula os temporizadores: a taxa efetiva pode cair; o efetivo é medido e mostrado, e o pacing recupera o atraso de forma limitada.
- O estado da sessão é global ao shell: novos recursos precisam decidir, de forma explícita, se pertencem à sessão ou à página (convenção em `07`, seção 10.4).
- O histórico continua só em memória: F5 o perde.

## Referências

- `docs/01-visao-e-requisitos.md` (US-008-CA-09 a CA-15, US-006-CA-10, RN-012), `docs/02-arquitetura.md` (figuras 5.1, 7.6 e 7.7), `docs/03-design-detalhado.md` (seções 7.10 e 8.7), `docs/04-estrategia-de-testes.md` (caso real, UT-101, UT-102, E2E-009a a E2E-009f), `docs/05-seguranca-e-ameacas.md` (T-24), `docs/06-observabilidade-e-operacao.md` (seção 6.2).
- `apps/web/src/app/SessionProvider.tsx`, `apps/web/src/app/LoadIndicator.tsx`, `apps/web/src/lib/session.ts`, `apps/web/src/domain/telemetryPrefs.ts`, `apps/web/src/domain/demoLoad.ts`.
- ADR 0007, ADR 0008, ADR 0011.
