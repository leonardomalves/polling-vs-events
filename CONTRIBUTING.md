# Como contribuir

Obrigado pelo interesse. Este repositório é um laboratório: o valor dele está em ser pequeno, reproduzível e honesto
sobre o que mede. Contribuições que mantêm isso são bem-vindas. O guia completo está em
[`docs/07-guia-de-desenvolvimento.md`](docs/07-guia-de-desenvolvimento.md); aqui vai o resumo.

## Antes de começar

1. Leia o [README](README.pt-BR.md) e as decisões em [`docs/adr/`](docs/adr/README.md). Uma contribuição que contradiz um ADR
   vigente precisa vir com um novo ADR que o substitua.
2. Abra uma issue antes de mudanças grandes (novo modo, novo componente, mudança de metodologia do benchmark).
3. Toda issue de funcionalidade traz critérios de aceite em Dado/Quando/Então (modelo em `.github/ISSUE_TEMPLATE/`).
   Bugs trazem passos, esperado × obtido e severidade.

## Ambiente

Pré-requisitos: Docker com Compose v2, Node.js 22 LTS, pnpm e `make`.

```bash
git clone https://github.com/leonardomalves/polling-vs-events.git
cd polling-vs-events
make setup     # instala dependências e cria .env a partir de .env.example
make up        # sobe Postgres, Redis, API, web, Prometheus e Grafana
make test      # unitários e de integração
make bench-ci  # benchmark reduzido (o mesmo que roda no CI)
```

## Fluxo de trabalho

- Branches curtas a partir de `main`: `feat/<assunto>`, `fix/<assunto>`, `docs/<assunto>`, `chore/<assunto>`.
- Commits em [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/), com escopo opcional
  (`api`, `web`, `bench`, `infra`, `docs`, `ci`, `deps`). O corpo explica o porquê, não só o quê.
- Um PR por assunto, pequeno, com o template preenchido. O CI precisa estar verde: lint, typecheck, testes, contrato,
  build e bench reduzido.
- Mudou comportamento? Atualize testes, documentação e `CHANGELOG.md` (seção `Unreleased`).
- Mudou uma decisão de arquitetura? Escreva ou atualize o ADR e a linha correspondente em
  `docs/governance/HISTORICO-E-DECISOES.md`, no mesmo PR.

## Definição de pronto de um PR

- [ ] Critérios de aceite do item atendidos, com o teste que prova cada um.
- [ ] `make lint typecheck test` passam; cobertura do domínio continua ≥ 70%.
- [ ] Sem segredo, dado pessoal ou número de benchmark inventado. Resultado novo vem com `results/report.md` gerado pelo repositório.
- [ ] Documentação e `CHANGELOG.md` atualizados.

## Resultados de benchmark

Não aceitamos números colados à mão. Quem alterar a metodologia ou citar resultado deve anexar o `results/report.md`
produzido pelo `make bench`, que já registra parâmetros e hardware. Compare razões entre modos, não valores absolutos entre máquinas.

## Segurança

Não abra issue pública para vulnerabilidade. Siga a política descrita em
[`docs/05-seguranca-e-ameacas.md`](docs/05-seguranca-e-ameacas.md#5-reporte-de-vulnerabilidades).

## Licença

Ao contribuir, você concorda que sua contribuição será licenciada sob a licença MIT do projeto.
