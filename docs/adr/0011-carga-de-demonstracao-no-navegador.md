# ADR 0011: Carga de demonstração no navegador (US-008)

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-008, RF-015; ADR 0007, ADR 0008, ADR 0009, ADR 0012
- **Substitui parcialmente:** DEC-025 (o teto de 15 escritas por segundo, ver Decisão)

## Contexto

A telemetria (`/telemetry`, ADR 0007) e a comparação (`/comparacao`, ADR 0008) abertas a frio parecem vazias para quem avalia o projeto: sem tráfego, os indicadores ficam em zero, os gráficos são linhas planas e o fluxo do evento não se mexe. O caminho oficial de medição é o `make bench`, mas ele leva minutos, exige `make` e zera a tabela de tickets. O avaliador precisa de uma forma imediata de ver o painel reagir, sem instalar nada.

Restrições:

- **Nada de número inventado** (RN-009): a reação tem de vir de escritas reais, não de dados fictícios.
- **A API do laboratório não tem autenticação nem limite de taxa** (T-11): qualquer limite precisa ser aplicado por quem gera a carga.
- **A CSP é rígida** e não há serviço novo a manter (ADR 0009 cancelou o `loadlab`).
- **A comparação polling × eventos não pode ser distorcida** pela própria carga.
- Ação **nunca iniciada sem o usuário** pedir.

## Decisão

Um controle "Gerar carga" no cabeçalho de `/telemetry` e `/comparacao`, implementado no próprio front:

1. **Escritas reais, iniciadas só pelo usuário.** O controle nunca começa sozinho (E2E-008a). Cada escrita é um `POST /tickets` ou um `PATCH /tickets/{id}` de verdade; a carga cria tickets no banco do laboratório (o `make bench` zera a tabela).
2. **Intensidades:** Leve (2 escritas/s), Normal (5/s, padrão), Alta (15/s) e **Personalizado**, com um campo que aceita só inteiros de 1 a 100 escritas por segundo. A primeira redação (DEC-025) previa o teto de 15/s; a implementação entregue (commit `6caaace`) manteve 15/s como a intensidade Alta e acrescentou a taxa personalizada, com **teto efetivo de 100/s**.
3. **Duração máxima de 60 s;** ao fim, a carga para sozinha e mostra um resumo (escritas enviadas, com erro e descartadas por lentidão).
4. **Mistura de cerca de 70% `POST` e 30% `PATCH`.** O `PATCH` altera só `priority` ou `description` (50% cada) e **só tickets criados na própria execução**; sem ticket criado, a escrita vira `POST`. Assim a carga não mexe em dados que não são dela e nunca provoca transição inválida (409).
5. **Contenção no cliente:** uma execução por vez; no máximo 8 requisições em voo (a escrita devida acima disso é **descartada**, não enfileirada, para não acumular rajada); três falhas consecutivas (rede ou 5xx) encerram a execução e mostram o motivo; um 4xx não conta como falha do servidor; aba oculta, parar e sair da página encerram a execução.
6. **Fora dos contadores dos painéis.** As escritas usam `fetch` direto, não o cliente HTTP contado de `/polling` e `/events`; o contador de requisições de `/comparacao` não sobe com a carga (E2E-008c).
7. **Domínio puro e testável.** O planejador (`apps/web/src/domain/demoLoad.ts`) não faz I/O: relógio e aleatoriedade são injetados; o hook (`useDemoLoad.ts`) faz as requisições e o componente (`DemoLoadControl`) cuida da apresentação e da acessibilidade (anúncio educado só no início, no fim e no erro; operável por teclado).
8. **Texto de ajuda explícito** no controle: os tickets são reais no laboratório local, onde está o limite e que a medição oficial é o `make bench`.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Iniciar a carga automaticamente ao abrir a página** | Ação não solicitada, grava dados sem o usuário pedir e distorce a comparação desde o primeiro segundo |
| **Dados fictícios gerados no cliente** (séries sintéticas nos gráficos) | Números inventados: viola RN-009 e enganaria justamente quem avalia |
| **Só documentar o `make bench`** | Correto, mas não é imediato nem visual; deixa a primeira impressão vazia |
| **Endpoint de demonstração na API** (por exemplo, `POST /demo/load`) | Aumenta a superfície da API com uma rota que gera carga a pedido de qualquer cliente; o limite teria de viver no servidor, e a API sem autenticação ficaria mais exposta |
| **Serviço de carga acionado pela tela (`loadlab`)** | Descartado no ADR 0009: mais um serviço e uma tela a manter, com superfície de ataque maior |
| **Executar o k6 a partir da tela** | O navegador não executa o k6 (ADR 0009); exigiria o serviço descartado |
| **Teto fixo de 15 escritas/s, sem taxa personalizada** (a primeira redação) | Suficiente para animar o painel, mas quem avalia quer testar o limite do sistema; o campo personalizado atende sem novo componente, e o teto de 100/s e o limite de 8 em voo seguem protegendo o laboratório |

## Consequências

**Positivas**

- O avaliador vê indicadores, fluxo do evento e gráficos reagirem em segundos, com escritas reais e sem instalar nada.
- Nenhum serviço novo, nenhuma rota nova na API, nenhum número inventado.
- Limites verificados por teste: tetos de taxa e duração (UT-091), mistura e alvos do `PATCH` (UT-092, UT-093), erros e voo (UT-094 a UT-096), entrada personalizada (UT-098), E2E-008a a E2E-008g.
- A carga não distorce os contadores dos painéis nem o benchmark de referência, desde que não seja usada durante o `make bench`.

**Negativas e riscos**

- **O limite está no cliente.** Qualquer pessoa pode chamar a API diretamente a qualquer taxa (T-11); o controle é uma conveniência com guarda-corpos, não um controle de segurança (T-20 em `05`).
- A carga cria tickets reais, que ficam no banco local até o `make clean` ou o próximo `make bench` (que zera a tabela).
- Uma carga de até 100/s em máquina modesta pode competir por CPU com a API e distorcer o que o painel mostra; por isso o texto de ajuda lembra que a referência é o `make bench`.
- Aba oculta para a carga: navegadores limitam temporizadores em segundo plano e a taxa deixaria de ser confiável.
- A carga de demonstração e o k6 são coisas diferentes e podem ser confundidas; a documentação as separa (o painel gera carga leve a pedido, o k6 produz comparação indicativa, o `make bench` produz a referência).

## Referências

- `docs/01-visao-e-requisitos.md` (US-008, RF-015), `docs/03-design-detalhado.md` (seção 8.6), `docs/04-estrategia-de-testes.md` (UT-091 a UT-099, E2E-008a a E2E-008g), `docs/05-seguranca-e-ameacas.md` (T-20).
- `apps/web/src/domain/demoLoad.ts`, `apps/web/src/lib/useDemoLoad.ts`, `apps/web/src/features/demo-load/`.
- ADR 0007, ADR 0008, ADR 0009.
