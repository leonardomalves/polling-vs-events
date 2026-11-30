# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto adota o
[Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Unreleased]

### Added

- Implementação da v0.1.0: `@pve/api` (REST, gateway SSE, replay, métricas), `@pve/web` (painel `/polling` e `/events`), `@pve/bench` (harness, k6, relatório), stack em Compose com Prometheus e Grafana, CI e templates.
- Relatório de referência do benchmark completo em `results/example-report.md` (redução de 96,1% das queries/s no banco; P95 de entrega de 45 ms no modo eventos; regenerado em 30/11/2026 com resultado equivalente).
- Dossiê de documentação de engenharia (29/11/2026), pré-código:
  - `README.md` (inglês) e `README.pt-BR.md`.
  - `docs/01-visao-e-requisitos.md`: objetivos, escopo, requisitos RF/RNF, histórias com critérios de aceite em
    Gherkin, DoR/DoD e matriz de rastreabilidade.
  - `docs/02-arquitetura.md`: C4 níveis 1 a 3, deployment, fluxos em sequência, modelo de dados e atributos de qualidade.
  - `docs/03-design-detalhado.md`: contrato OpenAPI 3.1, protocolo SSE, máquinas de estado, algoritmos, variáveis de
    ambiente e metodologia do benchmark.
  - `docs/04-estrategia-de-testes.md`: pirâmide, catálogo de testes ligado aos critérios de aceite e portões de CI.
  - `docs/05-seguranca-e-ameacas.md`: modelo STRIDE, segredos, cadeia de suprimentos e LGPD.
  - `docs/06-observabilidade-e-operacao.md`: SLIs/SLOs (alvos), métricas, dashboards, alertas e runbooks.
  - `docs/07-guia-de-desenvolvimento.md`: estrutura do repositório, Makefile, convenções e workflows de GitHub Actions.
  - `docs/08-roadmap-e-riscos.md`: marcos v0.1.0, v0.2 e v1.0, plano por dia, riscos e dívida técnica prevista.
  - ADRs 0001 a 0006 e índice em `docs/adr/README.md`.
  - `docs/governance/HISTORICO-E-DECISOES.md`.
- `CONTRIBUTING.md` e licença MIT (2026, Leonardo Lima).

- Suíte E2E com Playwright (`@pve/e2e`): E2E-001 a E2E-005, OT-001 e OT-002, proxy de falha de rede para o E2E-002 e job `e2e` no CI.

- Dashboard de telemetria em `/telemetry` (US-006, ADR 0007): placares e gráficos dos sinais de ouro lidos de `/metrics`, estados com texto e ícone, tabela alternativa por gráfico, temas claro e escuro e placares de entrega medidos no cliente em `/polling` e `/events`. Variável `VITE_TELEMETRY_INTERVAL_MS`.

- Redesign do painel (US-007, ADR 0008): tela de comparação em `/comparacao` com polling e eventos lado a lado e o cartão de referência do benchmark; largura total e primeira dobra sem rolagem em 1440x900 e 1920x1080; KPIs refinados; telemetria reorganizada em veredito, KPIs, fluxo do evento, gráficos e abas de detalhe; tokens de design com CSS Modules, fontes Inter e IBM Plex Mono e ícones Lucide auto-hospedados; tema claro e escuro; rodapé "um sistema KREV".
- Rótulo `kind` (`snapshot`, `poll`, `resync`, `write`, `other`) em `db_queries_total`, `http_requests_total` e `http_request_duration_seconds` (RF-014); o cabeçalho opcional `x-pve-kind: resync` em `GET /tickets`.
- Testes de layout (sem rolagem em duas resoluções e dois temas), acessibilidade (axe), CSP e orçamento de bundle; sourcemap fora da imagem.

### Changed

- A página inicial passa de `/polling` para `/comparacao`.
- Os placares de event loop e de piso de cobertura saíram da telemetria (artefato de resolução e id interno).
- Porta publicada do painel: 8080 passa a 8090 (conflito com outro serviço local).

[Unreleased]: https://github.com/leonardomalves/polling-vs-events/compare/HEAD...HEAD
