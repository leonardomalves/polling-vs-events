# ADR 0008: Redesign do painel: tokens com CSS Modules, sem Tailwind nem Radix

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-007, RF-013, RF-014, ADR 0007, ADR 0012

## Contexto

O painel passa a ser a porta de entrada do projeto para quem avalia o trabalho. O pedido é largura total, tudo na primeira dobra, cabeçalhos compactos, KPIs refinados e uma telemetria com hierarquia. A versão anterior mostrava 21 placares iguais, 10 gráficos empilhados e não respondia a nenhuma pergunta; as quatro telas exigiam rolagem de quase cinco alturas.

O front tem CSP rígida (`style-src 'self'`, sem `unsafe-inline`), domínio puro sem I/O e gráficos em SVG próprio (ADR 0007).

## Decisão

1. **Estilo:** tokens de design em `tokens.css` com `@layer`, CSS Modules por componente e sem Tailwind, shadcn nem Radix. O painel não tem diálogo nem select, e os controles segmentados já são acessíveis nativamente.
2. **Ícones:** `lucide-react` (licença ISC), importando só os ícones usados. O ícone de estado próprio continua, porque a forma diferente por nível é requisito de acessibilidade.
3. **Fontes:** Inter para a interface e IBM Plex Mono para números, endpoints e identificadores, ambas auto-hospedadas (`@fontsource`, licença OFL), sem chamada externa, com `font-src 'self'` explícito.
4. **Arquitetura:** `app/` (shell e rotas com carregamento sob demanda), `ui/` (tokens, primitivas e padrões), `charts/`, `features/` (telemetria e tickets) e `domain/` puro. Páginas são um hook de dados, um view-model puro e padrões visuais; `ui/` não importa `lib/` nem `features/` (regra de ESLint).
5. **Tela de comparação** (`/comparacao`, página inicial): polling e eventos lado a lado, com KPIs, tabela compacta, gráfico de requisições e um cartão de referência do benchmark lido de `results/example-report.json`, nunca misturado com valores ao vivo.
6. **Primeira dobra:** grade de altura fixa (`100dvh`) com tabela de rolagem interna, só a partir de 1280x760; abaixo disso, ou com zoom de 200%, o fluxo volta a rolar (WCAG 1.4.10).
7. **Rede de proteção:** teste automático de "sem rolagem" nas duas resoluções e nos dois temas, axe, violações de CSP, orçamento de bundle (JS até 130 kB gzip, CSS até 8 kB gzip) e sourcemap fora da imagem.
8. **API:** rótulo `kind` em `db_queries_total` e `http_requests_total` para medir o custo por tipo de requisição sem inferir.
9. **Assinatura:** rodapé discreto "um sistema KREV".

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Tailwind v4 com shadcn/Radix** (como o projeto marketplace) | Dá coerência com o outro projeto, mas Dialog, Select e DropdownMenu do Radix injetam `<style>` e obrigariam a liberar `unsafe-inline`, como o marketplace precisou fazer. Os gráficos SVG continuariam em CSS próprio, resultando em dois sistemas de estilo. |
| **Tailwind v4 só para layout e primitivas** | Compila para CSS estático e respeita a CSP, mas mantém dois sistemas (Tailwind e CSS dos gráficos) para um painel pequeno. Reavaliar se o painel crescer. |
| **Manter o CSS global atual** | Duas folhas sem camadas, tokens duplicados e números soltos; não sustenta o nível de qualidade pedido. |
| **Biblioteca de componentes pronta (MUI, Ant, Mantine)** | Peso e aparência de produto comercial, incompatível com a CSP e com o objetivo de mostrar o trabalho de engenharia. |
| **Fontes pelo Google Fonts** | Chamada externa, incompatível com a CSP e com o princípio de nenhuma origem além da API. |

## Consequências

**Positivas**

- Estilo e componentes com escopo, testáveis, sem dependência que obrigue a relaxar a CSP.
- A primeira dobra e a ausência de rolagem viram critérios verificados por teste, não apenas intenção.
- A tese do projeto aparece em uma tela só, em cerca de dez segundos.

**Negativas e riscos**

- Menos coerência com o marketplace (que usa Tailwind e shadcn).
- Mais código de primitivas próprias (botão, abas, tabela) para manter e testar.
- Altura fixa exige atenção a zoom e telas baixas; mitigado pela degradação abaixo de 1280x760.
- Testes de regressão visual dependem de dado estável (fixture de `/metrics` e máscara nos números).

## Referências

- `docs/01-visao-e-requisitos.md` (US-007, RF-013, RF-014), ADR 0007, WCAG 2.2 (1.4.10 Reflow).
