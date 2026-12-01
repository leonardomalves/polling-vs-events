# Como contribuir

Obrigado pelo interesse. Este repositório é um laboratório: o valor dele está em ser pequeno, reproduzível e honesto
sobre o que mede. Contribuições que mantêm isso são bem-vindas. O guia completo está em
[`docs/07-guia-de-desenvolvimento.md`](../docs/07-guia-de-desenvolvimento.md); aqui vai o resumo.

## Antes de começar

1. Leia o [README](../README.pt-BR.md), as decisões em [`docs/adr/`](../docs/adr/README.md) e o
   [histórico de decisões](../docs/governance/HISTORICO-E-DECISOES.md). Uma contribuição que contradiz um ADR vigente precisa vir com um novo ADR que o substitua.
2. Abra uma issue antes de mudanças grandes (novo modo, novo serviço, mudança de metodologia do benchmark). Exemplo do que já foi decidido e descartado: um serviço que executa o k6 a pedido do navegador (ADR 0009).
3. Toda issue de funcionalidade traz critérios de aceite em Dado/Quando/Então (modelo em `.github/ISSUE_TEMPLATE/`).
   Bugs trazem passos, esperado × obtido e severidade.

## Rodar tudo só com Docker

Para subir o laboratório, abrir o painel e rodar o teste de carga, basta **Docker com Compose v2**. Não precisa de `make`, Node, pnpm nem arquivo `.env`.

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git
cd polling-vs-events
docker compose up -d --build --wait     # Postgres, Redis, API, painel, Prometheus, Grafana
```

- Painel: <http://localhost:8090> (começa em `/comparacao`; também `/polling`, `/events` e `/telemetry`).
- API: <http://localhost:3000>. Grafana: <http://localhost:3001>. Prometheus: <http://localhost:9090>. Todas as portas só em `127.0.0.1`.
- O primeiro `up` compila as imagens e demora; os próximos usam o cache.

Teste de carga k6, o mesmo script nos dois modos, com resultado **indicativo** (a referência é o `make bench`):

```bash
docker compose run --rm k6-compare                                   # polling, depois eventos, e a tabela lado a lado
docker compose run --rm -e CLIENTS=200 -e WRITES_PER_SECOND=10 -e DURATION_SECONDS=30 k6-compare
docker compose run --rm k6 run /scripts/scenarios/compare.js -e MODE=events -e CLIENTS=200   # um modo só
```

Os parâmetros são só numéricos e têm faixas de segurança (`CLIENTS` de 1 a 2000, `WRITES_PER_SECOND` de 1 a 2500, `DURATION_SECONDS` de 10 a 300) e um orçamento de memória que recusa testes grandes demais; 2.500/s é o teto de pedido, e nesta máquina o teto válido medido foi de cerca de 2.450/s; veja [`k6/README.md`](../k6/README.md). No Git Bash para Windows, prefixe o último comando com `MSYS_NO_PATHCONV=1`. Os resultados ficam em `results/k6/` (não versionado).

Para desligar: `docker compose down` (mantém os volumes) ou `docker compose --profile bench --profile tools down -v --remove-orphans` (apaga tudo).

## Ambiente de desenvolvimento (testes, lint, benchmark)

Pré-requisitos: Docker com Compose v2, Node.js 22 (`.nvmrc`), pnpm e `make`.

```bash
make setup           # pnpm install --frozen-lockfile e cria .env a partir de .env.example
make up              # sobe a stack (mesmos contêineres do comando do Compose acima)
make lint            # ESLint e Prettier (check)
make typecheck       # tsc --noEmit em todos os pacotes
make test-unit       # unitários e de propriedade, com cobertura (pnpm -r run test:unit)
make test-integration  # integração; usa Testcontainers, precisa de Docker
make contract        # lint do OpenAPI e testes de contrato
make test-k6         # lógica do teste de carga k6 (node --test k6/test)
make test-e2e        # Playwright contra a stack no ar
make bench-ci        # benchmark reduzido (o mesmo que roda no CI)
make bench           # benchmark completo; gera results/report.md
make load-compare    # o mesmo que `docker compose run --rm k6-compare`
```

`make test` roda unitários, integração e contrato. Sem `make` (por exemplo, no Windows), use os comandos `pnpm` equivalentes (`pnpm run lint`, `pnpm -r run typecheck`, `pnpm -r run test:unit`, `pnpm --filter @pve/api run test:integration`, `pnpm --filter @pve/e2e run test`).

O `make bench` zera a tabela de tickets e usa o socket do Docker (perfil `bench`): rode só em máquina de desenvolvimento, com as abas do painel fechadas.

## Fluxo de trabalho

- Branches curtas a partir de `main`: `feat/<assunto>`, `fix/<assunto>`, `docs/<assunto>`, `chore/<assunto>`.
- Commits em [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/), com escopo opcional (`api`, `web`, `bench`, `infra`, `docs`, `ci`, `deps`, `e2e`). O corpo explica o **porquê**, não só o quê; se a fonte não registra o motivo, escreva "motivo não registrado" em vez de inventá-lo.
- Um PR por assunto, pequeno, com o template preenchido. O CI precisa estar verde: lint, typecheck, testes, contrato, build, e2e e bench reduzido.
- Mudou comportamento? Atualize testes, documentação e `CHANGELOG.md` (seção `Unreleased`).
- Mudou uma decisão de arquitetura? Escreva ou atualize o ADR e a linha correspondente em `docs/governance/HISTORICO-E-DECISOES.md`, no mesmo PR.

### Como propor um ADR

1. Leia o [índice](../docs/adr/README.md) e a [decisão que você quer mudar ou acrescentar](../docs/adr/).
2. Copie a estrutura de um ADR existente e use o próximo número (hoje: 0013): **Status, Contexto, Decisão, Alternativas (com o motivo do descarte), Consequências positivas e negativas, Referências**.
3. Traga ao menos duas alternativas reais, com o motivo do descarte, e as consequências negativas.
4. Atualize o índice, as relações entre ADRs e a tabela de decisões do histórico (nova `DEC-NNN`, com data, motivo, alternativas, fonte e situação).
5. Se o novo ADR substitui outro, marque o antigo como "Substituída por ADR NNNN" e a decisão antiga como **Substituída** no histórico.
6. Se uma ideia foi cancelada antes de ser construída, registre também (foi o caso do `loadlab`): o motivo evita que alguém a reabra sem saber por que foi descartada.

## Convenções

- **Código:** TypeScript estrito; domínio sem I/O (relógio e aleatoriedade injetados); sem ORM (ADR 0006); sem `dangerouslySetInnerHTML`; sem estilo em linha (a CSP não permite).
- **Documentação:** português do Brasil com acentuação correta; datas em DD/MM/AAAA; links relativos; diagramas em Mermaid; todo número com a fonte (comando ou arquivo); o que não foi verificado vira `[A DEFINIR: Léo]` ou "não verificado", nunca um valor suposto.
- **Cabeçalho de arquivo:** todo arquivo-fonte de primeira parte traz o cabeçalho com autor, projeto, arquivo, descrição e copyright (modelo nos arquivos existentes).
- **Estados de indicador:** contador acumulado vira estado pelo aumento em janela recente; gauge pelo valor instantâneo (RN-012). Estado que deve sobreviver à troca de rota vive na sessão do shell (ADR 0013), não na página.
- **Testes:** nome do teste com o ID do catálogo quando houver (`docs/04-estrategia-de-testes.md`); sem `sleep` fixo; um teste E2E julga o efeito da própria página, não o estado global compartilhado da API (caso do E2E-008).
- **Marca:** os documentos e as telas do projeto usam a marca KREV.

## Definição de pronto de um PR

- [ ] Critérios de aceite do item atendidos, cada um com o teste que o prova (ID do catálogo ou arquivo gerado).
- [ ] `make lint typecheck test` passam (ou os comandos `pnpm` equivalentes); cobertura do domínio continua ≥ 70%.
- [ ] Se tocou o front: `pnpm --filter @pve/web run build` passa no portão de bundle (JavaScript inicial até 130 kB gzip, CSS até 8 kB gzip), e os E2E de layout e acessibilidade passam.
- [ ] Se tocou o k6: `make test-k6` passa e as faixas de segurança continuam validadas.
- [ ] Sem segredo, dado pessoal ou número de benchmark inventado. Resultado novo vem com `results/report.md` gerado pelo repositório; resultado do k6 é rotulado como indicativo.
- [ ] Documentação, `CHANGELOG.md` e, se houve decisão, ADR e histórico atualizados no mesmo PR.
- [ ] Diagramas Mermaid novos ou alterados renderizam, e nenhum link relativo ficou quebrado.

## Resultados de benchmark

Não aceitamos números colados à mão. Quem alterar a metodologia ou citar resultado deve anexar o `results/report.md`
produzido pelo `make bench`, que já registra parâmetros e hardware. Compare razões entre modos, não valores absolutos entre máquinas.
O `k6-compare` e a carga de demonstração do painel são **indicativos**: servem para ver o efeito, não para citar como medição.

## Segurança

Não abra issue pública para vulnerabilidade. Siga a política do [`SECURITY.md`](../SECURITY.md) e o modelo de ameaças em
[`docs/05-seguranca-e-ameacas.md`](../docs/05-seguranca-e-ameacas.md).

Se você perceber que um **segredo foi versionado** (chave, token, senha real), não o apague só no próximo commit: avise o mantenedor pelo canal privado do `SECURITY.md`, para que o segredo seja rotacionado e removido do histórico.

## Licença

Ao contribuir, você concorda que sua contribuição será licenciada sob a licença MIT do projeto.
