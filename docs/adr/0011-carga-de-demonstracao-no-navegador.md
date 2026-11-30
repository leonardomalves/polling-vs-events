# ADR 0011: Carga de demonstração no navegador (US-008)

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-008, RF-015; ADR 0007, ADR 0008, ADR 0009, ADR 0012, ADR 0013
- **Revisada em 30/11/2026:** a execução passou a ser compartilhada e a **sobreviver à troca de rota e à aba oculta** (ADR 0013); o motivo de parada "aba oculta" foi removido
- **Substitui parcialmente:** DEC-025 (teto de 15 escritas por segundo) e, em 30/11/2026, DEC-029 (teto de 100/s); a decisão vigente é a DEC-032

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
2. **Intensidades:** Leve (2 escritas/s), Normal (5/s, padrão), Alta (15/s) e **Personalizado**, com um campo que aceita só inteiros de 1 a 2.500 escritas por segundo. A primeira redação (DEC-025) previa o teto de 15/s; a implementação do commit `6caaace` manteve 15/s como a intensidade Alta e acrescentou a taxa personalizada, com teto de 100/s; em 30/11/2026 o dono do projeto elevou o **teto de pedido a 2.500/s**. É um teto de **pedido**, não de garantia: o que o navegador de fato envia é medido e mostrado (ver 3 e Consequências).
3. **Duração máxima de 60 s e 100.000 escritas por execução** (a 2.500/s, 60 s seriam 150.000 tickets no banco do laboratório); ao fim, ou ao atingir o limite de escritas, a carga para sozinha e mostra um resumo: "pedido X/s · efetivo Y/s · N enviadas · D descartadas · E com erro" (com "limite de 100.000 escritas" quando for o caso). Durante a execução a tela mostra "pedido X/s · efetivo Y/s" ao vivo (média de cerca de 2 s) e, se o efetivo ficar abaixo de 80% do pedido por mais de 3 s, uma dica de limite, anunciada uma vez por execução.
4. **Mistura de cerca de 70% `POST` e 30% `PATCH`.** O `PATCH` altera só `priority` ou `description` (50% cada) e **só tickets criados na própria execução**; sem ticket criado, a escrita vira `POST`. Assim a carga não mexe em dados que não são dela e nunca provoca transição inválida (409).
5. **Contenção no cliente:** uma execução por vez; no máximo 64 requisições em voo (a escrita devida acima disso é **descartada e contada**, nunca enfileirada, para não acumular rajada; o passo do planejador é de 25 ms); três falhas consecutivas (rede ou 5xx) encerram a execução e mostram o motivo; um 4xx não conta como falha do servidor; parar, o teto de 60 s, o teto de 100.000 escritas e três erros encerram a execução. **Revisão de 30/11/2026:** a aba oculta e a troca de rota **não** encerram mais a execução (o desenho original parava ao ocultar a aba e cancelava ao desmontar a página, o que apagava o trabalho do usuário). A execução pertence à sessão (`SessionProvider`, ADR 0013): é única e compartilhada entre `/telemetry` e `/comparacao`; o indicador do cabeçalho ("Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" mais o Parar) aparece em todas as rotas; com a aba oculta o ritmo recupera o atraso de um temporizador estrangulado (`HIDDEN_CATCH_UP_MS`, 60 s, limitado aos slots livres de requisições em voo, sem descartar o devido e sem passar dos tetos); com a aba visível, um relógio travado continua sendo perdoado depois de 250 ms.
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
| **Teto fixo de 15 escritas/s, sem taxa personalizada** (a primeira redação) | Suficiente para animar o painel, mas quem avalia quer testar o limite do sistema; o campo personalizado atende sem novo componente |
| **Manter o teto de 100 escritas/s** (a versão do commit `6caaace`) | Superado em 30/11/2026: o dono quis um teto que chegasse perto do que a API suporta, para o avaliador ver a saturação. O navegador mostra o pedido e o efetivo lado a lado, então nenhum número é inventado |
| **Teto de 50.000 escritas/s** | Descartado por ser inatingível (a API satura perto de 2.200 a 2.500/s e o navegador em cerca de 1.050 a 1.100/s) e por arriscar a máquina do avaliador sem ganho de informação |
| **Enfileirar o que o navegador não consegue enviar** | Esconderia a saturação, acumularia rajada ao fim da aba e tornaria a taxa efetiva irreal; o excedente é descartado e contado |

## Consequências

**Positivas**

- O avaliador vê indicadores, fluxo do evento e gráficos reagirem em segundos, com escritas reais e sem instalar nada.
- Nenhum serviço novo, nenhuma rota nova na API, nenhum número inventado.
- Limites verificados por teste: tetos de taxa e duração (UT-091), mistura e alvos do `PATCH` (UT-092, UT-093), erros e voo (UT-094 a UT-096), entrada personalizada (UT-098), taxa efetiva, descartes e teto de escritas (UT-099), E2E-008a a E2E-008h.
- A carga não distorce os contadores dos painéis nem o benchmark de referência, desde que não seja usada durante o `make bench`.

**Negativas e riscos**

- **O limite está no cliente.** Qualquer pessoa pode chamar a API diretamente a qualquer taxa (T-11); o controle é uma conveniência com guarda-corpos, não um controle de segurança (T-20 em `05`).
- A carga cria tickets reais, que ficam no banco local até o `make clean` ou o próximo `make bench` (que zera a tabela).
- **O pedido não é o efetivo.** Medido em 30/11/2026 (Chrome via Playwright, API quieta, 4 s por taxa): pedido de 100/s deu 100/s efetivos (403 enviadas, 0 descartadas); 500/s deu 499/s; 1.000/s deu 995/s (4.022 enviadas, 5 descartadas); 2.500/s deu 1.073/s (4.342 enviadas, 5.728 descartadas, 0 erros). O platô do navegador é de cerca de 1.050 a 1.100/s (HTTP/1.1, cerca de 6 conexões) e **2.500/s nunca foi atingido pelo navegador**; com esse pedido a CPU da API ficou em cerca de 100% de um núcleo, o gargalo prático. Por isso o teto é de pedido e a tela mostra o efetivo. Para taxas maiores, use o `k6-compare` (ADR 0009), que chegou a cerca de 2.450/s válidos.
- Por que 64 requisições em voo: medido, com 8 deu 315/s, com 16 cerca de 600/s, com 32 cerca de 1.000/s, com 64 1.097/s e com 128 1.075/s; acima de 64 o navegador só enfileira.
- Uma carga de centenas de escritas por segundo em máquina modesta pode competir por CPU com a API e distorcer o que o painel mostra; por isso o texto de ajuda lembra que a referência é o `make bench`.
- Com a aba oculta o navegador estrangula os temporizadores e a taxa efetiva pode cair; o ritmo recupera o atraso (limitado) e o efetivo é sempre mostrado e medido, então nenhum número é inventado. A execução esquecida em segundo plano continua escrevendo até o teto de 60 s: por isso o indicador e o Parar ficam em todas as rotas (T-24 em `05`).
- A carga de demonstração e o k6 são coisas diferentes e podem ser confundidas; a documentação as separa (o painel gera carga leve a pedido, o k6 produz comparação indicativa, o `make bench` produz a referência).

## Referências

- `docs/01-visao-e-requisitos.md` (US-008, RF-015), `docs/03-design-detalhado.md` (seção 8.6), `docs/04-estrategia-de-testes.md` (UT-091 a UT-099, E2E-008a a E2E-008g), `docs/05-seguranca-e-ameacas.md` (T-20).
- `apps/web/src/domain/demoLoad.ts`, `apps/web/src/lib/useDemoLoad.ts`, `apps/web/src/features/demo-load/`.
- ADR 0007, ADR 0008, ADR 0009.
