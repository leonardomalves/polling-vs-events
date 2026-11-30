# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto adota o
[Versionamento Semântico](https://semver.org/lang/pt-BR/). Datas no formato DD/MM/AAAA.

A `v0.1.0` ainda não foi publicada (tag, release e visibilidade pública pendentes; ver `docs/08-roadmap-e-riscos.md`). Tudo o que existe hoje está em `Unreleased` e será movido para a seção `[0.1.0]` com a data do release.

## [Unreleased]

### Added

**Laboratório e benchmark (29 e 30/11/2026)**

- `@pve/api`: API REST de tickets, gateway SSE com replay por `Last-Event-ID`, piso de cobertura e `reset`, métricas Prometheus e migração própria.
- `@pve/web`: painel com os modos `/polling` e `/events`, contador de requisições e intervalo de polling configurável (`VITE_POLLING_INTERVAL_MS`).
- `@pve/bench`: harness de clientes simulados para os dois modos, escritor k6, relatório com validade por execução e `make bench` com códigos de saída (`scripts/bench.sh`).
- Stack em Compose com Postgres, Redis, Prometheus, Grafana (dashboard "Polling vs Events" provisionado), exporters e cAdvisor; portas só em `127.0.0.1`.
- CI (lint, typecheck, unitários, integração, contrato, build, e2e, bench-ci e segurança), CodeQL, workflow de release, templates de issue e de PR. **Nenhum workflow rodou ainda no GitHub** (conta com cobrança bloqueada).
- Relatório de referência do benchmark completo em `results/example-report.md` e `results/example-report.json` (1.000 clientes, 20 escritas/s, 3 repetições por modo, 6 de 6 execuções válidas; redução de 96,1% das queries/s no banco; P95 de entrega de 45 ms no modo eventos), gerado em 30/11/2026 e válido só para o hardware declarado.
- Suíte E2E com Playwright (`@pve/e2e`), com proxy de falha de rede para o E2E-002.

**Documentação**

- `README.md` (inglês) e `README.pt-BR.md`.
- `docs/01` a `docs/08`: visão e requisitos, arquitetura, design detalhado, estratégia de testes, segurança e ameaças, observabilidade e operação, guia de desenvolvimento, roadmap e riscos.
- ADRs 0001 a 0013 e índice em `docs/adr/README.md`; `docs/governance/HISTORICO-E-DECISOES.md`.
- `CONTRIBUTING.md`, `SECURITY.md` e licença MIT (2026, Leonardo Lima).

**Painel (30/11/2026)**

- Dashboard de telemetria em `/telemetry` (US-006, ADR 0007): sinais de ouro lidos de `/metrics`, estados com texto e ícone, tabela alternativa por gráfico, temas claro e escuro, KPIs de entrega medidos no cliente em `/polling` e `/events`. Variável `VITE_TELEMETRY_INTERVAL_MS`.
- Redesign (US-007, ADR 0008): tela de comparação em `/comparacao` com polling e eventos lado a lado e o cartão de referência do benchmark; largura total e primeira dobra sem rolagem em 1440x900 e 1920x1080; telemetria em veredito, sete KPIs, fluxo do evento, gráficos e abas de detalhe; tokens de design com CSS Modules; fontes Inter e IBM Plex Mono e ícones Lucide auto-hospedados; rodapé "um sistema KREV".
- Controle "Gerar carga" (US-008, ADR 0011) em `/telemetry` e `/comparacao`: intensidades Leve (2/s), Normal (5/s) e Alta (15/s) e taxa personalizada de 1 a 2.500 escritas/s (teto de **pedido**), por até 60 s e 100.000 escritas, com mistura de 70% `POST` e 30% `PATCH`, no máximo 64 requisições em voo (o excedente é descartado e contado, nunca enfileirado) e parada após 3 erros seguidos; a tela mostra "pedido X/s · efetivo Y/s" ao vivo e uma dica de limite. Medido: o navegador atinge cerca de 1.050 a 1.100 escritas/s, e o pedido de 2.500/s nunca foi atingido por ele; nunca inicia sozinho e fica fora dos contadores dos painéis.

**API (30/11/2026)**

- Rótulo `kind` (`snapshot`, `poll`, `resync`, `write`, `other`) em `db_queries_total`, `http_requests_total` e `http_request_duration_seconds` (RF-014, ADR 0012), e o cabeçalho opcional `x-pve-kind: resync` em `GET /tickets?since=`, liberado no CORS e documentado no OpenAPI.

**Teste de carga e execução (30/11/2026)**

- k6 em Docker (US-009, RF-016, ADR 0009): script fixo `k6/scenarios/compare.js`, igual em polling e em eventos, com parâmetros numéricos validados por faixas de segurança; serviços `k6` e `k6-compare` no perfil `tools` do Compose (contêiner somente leitura, sem capacidades e sem novos privilégios); medição por deltas de `/metrics`; entrega medida só no polling (no modo eventos, `n/d`); resultados indicativos em `results/k6/`. Atalhos `make load`, `make load-compare` e `make test-k6`; 14 testes da lógica em `k6/test`.
- `compose.yaml` na raiz (RF-017, ADR 0010): `docker compose up -d --build --wait` sobe a stack sem `make` e sem `.env`. Variáveis `K6_VERSION`, `K6_UID` e `K6_GID` no `.env.example`.
- Testes de layout (sem rolagem em duas resoluções e dois temas), acessibilidade (axe), CSP e orçamento de bundle (JavaScript inicial até 130 kB gzip e CSS inicial até 8 kB gzip, medidos em 114,75 kB e 5,61 kB); `.map` fora da imagem do painel.

### Changed

- A página inicial passa de `/polling` para `/comparacao`.
- Os placares de event loop e de piso de cobertura saíram da telemetria (artefato de resolução e id interno); os 21 placares da primeira versão viraram sete KPIs.
- Porta publicada do painel: 8080 passa a 8090 (conflito com outro serviço local).
- `.gitignore` organizado por categoria; só `results/example-report.*` e `.env.example` continuam versionados entre os arquivos gerados e de configuração local.
- ADR 0009 reescrito: o serviço `loadlab` e a tela `/carga` foram **cancelados** antes de qualquer código (decisão do dono, 30/11/2026); o k6 em linha de comando é a decisão vigente.
- Documentação de testes com contagens reais (950 testes automatizados: 690 unitários, 76 de integração da API, 28 do bench, 10 de contrato, 14 do k6 e 132 E2E, sendo 130 do script `test` e 2 operacionais) e catálogo de IDs por arquivo.

### Fixed

- Perda de dados ao trocar de tela: ao iniciar o "Gerar carga" em `/telemetry` e navegar para outra rota, o histórico da telemetria zerava e a carga era cancelada, e com a aba do navegador oculta a carga parava e a coleta pausava. A coleta e a carga passaram para uma sessão acima das rotas (`SessionProvider`, ADR 0013), com indicador global de carga no cabeçalho e o Parar em todas as rotas; as preferências de visualização também sobrevivem; o motivo de parada "aba oculta" foi removido. Os feeds de `/polling`, `/events` e `/comparacao` continuam por página, por desenho, e o F5 limpa o histórico (só memória).
- Falso alarme permanente: os estados "conexões derrubadas" e "recusadas (503)" usavam o total acumulado desde o início da API, e uma única derrubada deixava o painel "Degradado" para sempre. Passaram a usar o aumento nos últimos 60 s (regra geral: contador acumulado vira estado por janela, gauge por valor instantâneo); os totais "desde o início da API" são só informativos.
- E2E-008a e E2E-008b passaram a contar só as requisições que a própria página envia, e não o cursor global da API, que outro escritor também move.

### Security

- Contêineres do k6 com sistema de arquivos somente leitura, `cap_drop: [ALL]`, `no-new-privileges`, usuário sem privilégios e script montado só leitura.
- CSP com `font-src 'self'` (fontes auto-hospedadas), sem `unsafe-inline`; `.map` bloqueado no nginx.
- Modelo de ameaças ampliado (T-17 a T-23) para o k6, a carga de demonstração, o Compose da raiz, a CSP, o cabeçalho `x-pve-kind` e o `.gitignore` (ver `docs/05-seguranca-e-ameacas.md`). A API do laboratório continua sem autenticação e sem limite de taxa: uso local.

**Limitações conhecidas desta versão** (fora das categorias do formato):

- O CI do GitHub nunca rodou (AD-18); nenhum badge de CI deve ser publicado antes disso.
- Trivy e SBOM previstos na documentação de segurança ainda não estão nos workflows (D-17).
- Os testes do k6 e a subida pelo Compose da raiz não têm job de CI (D-13, D-14).
- Entrega por evento no modo eventos não é medida pelo k6 (AD-02).
- O escopo `k6` dos commits ainda não consta em `commitlint.config.js` (D-18).

[Unreleased]: https://github.com/leonardomalves/polling-vs-events/commits/main
