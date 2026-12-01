# 05. Segurança e ameaças

Versão 0.2 (30/11/2026) · Autor: Leonardo Lima. Requisito de referência: RNF-004 em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md).
A versão 0.2 acrescenta as ameaças T-17 a T-24 (k6, carga de demonstração, Compose da raiz, CSP e fontes, `x-pve-kind`, `.gitignore`) e atualiza o checklist com o estado real.

## 1. Postura e escopo

O repositório é um **laboratório local**: sem autenticação, sem dados reais, executado na máquina do avaliador. A postura de segurança é
**compensatória**: como não há identidade, a defesa é reduzir a superfície (portas só em `127.0.0.1`, rede interna, papéis de banco mínimos),
validar toda entrada, limitar recursos e não carregar segredo real. Isto **não** é uma base para produção: usar esta API fora do laboratório exigiria,
no mínimo, autenticação, TLS, limites de taxa por cliente e revisão deste documento (ver seção 9).

Duas consequências diretas para quem usa as ferramentas de carga do projeto: a API **não tem autenticação nem limite de taxa**, então tanto o k6 (`k6-compare`) quanto a carga de demonstração do painel são, por natureza, formas de gerar carga contra a própria API local. Os limites que existem (faixas do script do k6, com teto de pedido de 2.500 escritas/s; teto de pedido de 2.500 escritas/s, 100.000 escritas e 60 s no navegador) são guarda-corpos de quem gera a carga, não controles da API (T-11, T-17, T-20). Medido em 30/11/2026: a API satura a CPU de um núcleo perto de 2.200 a 2.500 escritas/s, então o teto de pedido está no limite do que a API suporta, e o pedido de 2.500/s não é atingido de forma válida nesta máquina.

Ativos protegidos, em ordem de importância para o projeto:

1. **Integridade dos resultados do benchmark** (a evidência de OBJ-01).
2. **Máquina do avaliador** (o `pve-bench` monta o socket do Docker).
3. Disponibilidade da stack durante a demonstração.
4. Integridade dos tickets sintéticos (baixo valor).
5. Código e artefatos publicados (cadeia de suprimentos).

## 2. Superfície de ataque

| Superfície | Exposição | Controle principal |
| --- | --- | --- |
| API HTTP (`:3000`) | `127.0.0.1` no host; rede `pve-net` | Validação, limite de corpo, CORS restrito, `problem+json` sem detalhes internos |
| Stream SSE (`/stream`) | idem | `SSE_MAX_CONNECTIONS`, `SSE_MAX_BUFFERED_BYTES`, validação de cursor |
| Front estático (`:8090`) | `127.0.0.1` | React escapa texto; CSP restritiva; sem cookies nem armazenamento de dados pessoais |
| PostgreSQL (`:5432`) | `127.0.0.1` (depuração) e rede interna | Papéis `pve_app` (mínimo), `pve_admin` (só migração e bench), `pve_monitor` (`pg_monitor`) |
| Redis (`:6379`) | `127.0.0.1` (depuração) e rede interna | Sem dados persistidos; canal único; mensagens validadas |
| Prometheus, Grafana, exporters, cAdvisor | `127.0.0.1` (Prometheus e Grafana) e rede interna (demais) | Grafana com visualizador anônimo e senha de admin de desenvolvimento, só local |
| Socket do Docker no `pve-bench` | Montado só no perfil `bench` | Perfil opt-in; uso restrito a `GET .../stats`; ver T-12 |
| Contêineres do k6 (`k6`, `k6-compare`) | Perfil `tools`, só sob demanda; sem porta publicada; falam com a API pela rede interna | Somente leitura, `cap_drop: [ALL]`, `no-new-privileges`, usuário sem privilégios, script montado só leitura, faixas validadas; ver T-17 e T-18 |
| Carga de demonstração no navegador | Página `/telemetry` e `/comparacao`, só após clique; a execução e a coleta de `/metrics` pertencem à sessão (ADR 0013) e sobrevivem à troca de rota e à aba oculta, com o Parar no cabeçalho de qualquer rota | Teto de pedido de 2.500 escritas/s (efetivo medido: cerca de 1.050 a 1.100/s), 100.000 escritas e 60 s por execução, 64 em voo, 3 erros param; limite só no cliente; ver T-20 e T-24 |
| `compose.yaml` da raiz e senhas de desenvolvimento | `include` do `infra/docker-compose.yml`; padrões `${VAR:-padrão}` públicos | Portas só em `127.0.0.1`; aviso de laboratório local; ver T-19 |
| Cabeçalho `x-pve-kind` | `GET /tickets?since=` | Lista fechada, só `resync` aceito; ver T-22 |
| Fontes e scripts do front | Servidos pelo nginx da mesma origem | CSP com `font-src 'self'` e `script-src 'self'`; fontes auto-hospedadas; ver T-21 |
| Cadeia de suprimentos (npm, imagens, Actions) | Build e CI | Lockfile, versões fixadas, scanners, Dependabot, SBOM |
| Pipeline de CI | GitHub Actions | Permissões mínimas do `GITHUB_TOKEN`, ações fixadas, sem segredo de produção |

## 3. Modelo de ameaças STRIDE

Notação: **Prob.** e **Impacto** em A (alto), M (médio), B (baixo), avaliados para o contexto de laboratório. Os testes estão no catálogo de `04`.

| ID | STRIDE | Ameaça | Ativo | Prob. | Impacto | Mitigação | Teste |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T-01 | Spoofing | Página de outra origem faz o navegador do avaliador chamar a API local (CSRF/CORS) | API, tickets | M | B | `CORS_ORIGINS` explícito; sem cookies de sessão, então não há credencial ambiente a abusar; portas em `127.0.0.1` | ST-003 |
| T-02 | Spoofing | Processo local publica evento falso direto no Redis | Cliente, integridade da UI | B | B | Redis fora do alcance externo; subscriber valida o evento contra o schema; cliente aplica só por `version` | IT-013, UT-050 |
| T-03 | Tampering | Injeção de SQL via `since`, `limit`, `id` ou corpo | PostgreSQL | M | A | Consultas parametrizadas; validação de tipo antes do repositório; `pve_app` sem DDL | ST-005, UT-030 |
| T-04 | Tampering | Mensagem malformada ou hostil no canal quebra clientes | Clientes | B | M | Schema do evento validado no subscriber (descarte e métrica) e no cliente; JSON em uma linha | IT-013, CT-004 |
| T-05 | Repudiation | Impossível atribuir uma escrita a uma origem | Tickets | M | B | Logs estruturados com `requestId`, método, rota, status e duração. **Risco residual aceito**: sem identidade não há autoria | (inspeção de log) |
| T-06 | Information disclosure | Segredo ou credencial real versionado no repositório ou na imagem | Todos | B | A | `.env.example` só com valores de desenvolvimento; `.env` no `.gitignore`; gitleaks no CI (pre-commit local não está configurado no repositório); imagens sem `.env` | ST-007 |
| T-07 | Information disclosure | Resposta de erro vaza stack, SQL, caminho ou variável | API | M | M | Handler global devolve `problem+json` com `detail` genérico; detalhes só no log | CT-003 |
| T-08 | Information disclosure / Tampering | XSS armazenado: título ou descrição com HTML ou script executa no navegador | Navegador do operador | M | M | React escapa por padrão; proibido `dangerouslySetInnerHTML`; CSP `script-src 'self'`; lint bloqueia a API | ST-002 |
| T-09 | Denial of service | Abrir milhares de conexões SSE esgota descritores e memória | API | M | M | `SSE_MAX_CONNECTIONS` com 503 e `Retry-After`; `/healthz` independe do gateway; `ulimits` explícitos | IT-009, ST-006 |
| T-10 | Denial of service | Cliente que não lê o socket acumula buffer | API (memória) | M | M | `SSE_MAX_BUFFERED_BYTES`; desconexão e métrica `sse_clients_dropped_total{reason="slow"}` | IT-010 |
| T-11 | Denial of service | Inundação de `POST` ou corpos enormes | API, PostgreSQL | M | M | `BODY_LIMIT_BYTES` (16 KiB); `statement_timeout`; pool limitado. **Sem limite de taxa por cliente (risco residual aceito no laboratório; avaliar `@fastify/rate-limit` na v0.2)** | ST-001 |
| T-12 | Elevation of privilege | Quem controla o `pve-bench` controla o host pelo socket do Docker | Máquina do avaliador | B | A | Perfil `bench` opt-in e fora do `up` padrão; imagem construída pelo repositório; código do bench revisado; só chamadas `GET .../stats`; documentação do risco; não usar o perfil com imagens de terceiros | (revisão do compose; OT) |
| T-13 | Tampering | Dependência npm, imagem ou Action comprometida | Código publicado | M | A | `pnpm-lock.yaml` versionado e `--frozen-lockfile`; versões de imagem fixadas; Dependabot; `pnpm audit`; Trivy e SBOM por release (planejados, v0.2); Actions fixadas por tag e depois por SHA | ST-008 |
| T-14 | Elevation of privilege | Papel `pve_app` com privilégio excessivo no banco | PostgreSQL | B | M | `GRANT` mínimo (`SELECT, INSERT, UPDATE` em `tickets`; `USAGE` na sequência); sem `DELETE`, sem DDL; `pve_admin` só no orquestrador | ST-010 |
| T-15 | Denial of service | Tempestade de `reset` (queda do Redis) faz todos os clientes recarregarem o snapshot ao mesmo tempo e reproduz no banco o problema que o projeto resolve | PostgreSQL | M | M | Jitter aleatório antes do snapshot (`VITE_RESET_JITTER_MS`); snapshot limitado a `TICKETS_PAGE_DEFAULT`; teto de 3 resets consecutivos antes de espera de 1 s | CH-001 |
| T-16 | Information disclosure | Grafana com acesso anônimo e senha padrão acessível na rede | Dashboards | B | B | Porta em `127.0.0.1`; visualizador anônimo somente leitura; `GRAFANA_ADMIN_PASSWORD` configurável; documentado como somente local | OT-001 |
| T-17 | Denial of service | O k6 (`k6-compare` ou `k6 run`) usado, de propósito ou por engano, com parâmetros enormes derruba a própria API e o banco locais, que não têm autenticação nem limite de taxa | API, PostgreSQL, benchmark | M | M | Faixas máximas validadas antes de qualquer requisição (`CLIENTS` até 2000, `WRITES_PER_SECOND` até 2500, `DURATION_SECONDS` até 300; valor fora da faixa aborta); estimativa de memória e de VUs que **recusa** o teste acima de `K6_MEM_BUDGET_MB` e `K6_MAX_VUS`; contêiner com `mem_limit` (1536m), `cpus` (3) e `pids_limit` (1024); execução só manual, nunca automática; API só em `127.0.0.1`. **Medido em 30/11/2026**: o teto prático é de cerca de 2.450 escritas/s, saturado pela CPU da API (um núcleo do Node), e o pedido de 2.500/s resulta em rodada inválida; degraus de 5.000 a 20.000/s, rodados só como evidência, deram erros e rodadas inválidas, sem derrubar a stack. **Risco residual aceito**: quem controla o Docker local escolhe a carga. Aviso: o resultado de uma rodada em máquina sobrecarregada é inválido por RN-010 | K6-001, K6-002, K6-012, K6-CARGA |
| T-18 | Elevation of privilege / Tampering | Contêiner do k6 comprometido, ou parâmetro hostil, escreve fora de `results/k6/`, altera o script ou ganha privilégio no host | Máquina do avaliador, integridade do script | B | M | Script montado **somente leitura**; `read_only: true` com `tmpfs` em `/tmp`; `cap_drop: [ALL]`; `no-new-privileges`; `mem_limit`, `cpus`, `pids_limit` e `GOMEMLIMIT` (o contêiner não consome a memória da máquina; o código 137 é explicado como falta de memória); usuário `K6_UID:K6_GID`; sem socket do Docker, sem porta publicada; `OUT_FILE` só `/results/k6/<nome>.json` ou `/tmp/<nome>.json`; `API_URL` só `http(s)://host[:porta]`; imagem oficial `grafana/k6` com versão fixada; **sem compilar extensões de terceiros** (`xk6-sse` não autorizado) | K6-001; revisão do compose |
| T-19 | Information disclosure | O `compose.yaml` da raiz e os padrões do compose carregam senhas de desenvolvimento públicas, e quem sobe a stack sem ler pode expô-la | Dados do banco local, Grafana | B | M | As senhas valem só dentro da rede do Compose; todas as portas publicadas ficam em `127.0.0.1`; o README e o `SECURITY.md` dizem que é um laboratório local e que as credenciais devem ser trocadas antes de qualquer exposição. Risco residual aceito, ligado a D-06 | Revisão do compose |
| T-20 | Denial of service | A carga de demonstração do painel é usada para martelar a API, ou o limite do cliente é contornado chamando a API direto | API, PostgreSQL | M | M | Teto de pedido de 2.500 escritas/s, 100.000 escritas e 60 s por execução, 64 em voo (o excedente é descartado e contado, nunca enfileirado), três erros param, aba oculta para; nunca inicia sozinha. **Medido em 30/11/2026**: o navegador atinge no máximo cerca de 1.050 a 1.100 escritas/s (pedido de 2.500/s: 1.073/s efetivos e 5.728 descartadas em 4 s) e, nesse pedido, a CPU da API fica perto de 100% de um núcleo; o teto é de pedido, não de garantia. **O limite está só no cliente**: é conveniência, não controle de segurança; o controle real (limite de taxa na API) está em D-07 (v0.2) | UT-091, UT-094 a UT-099, E2E-008a, E2E-008f, E2E-008h |
| T-21 | Tampering / Information disclosure | Script ou fonte carregado de outra origem executa código na página ou vaza o uso; fonte ou dependência de fonte comprometida | Navegador do operador | B | M | CSP `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `font-src 'self'`, sem `unsafe-inline`; fontes Inter e IBM Plex Mono **auto-hospedadas** (pacotes `@fontsource`, licença OFL, só o subconjunto latino) e copiadas para a imagem, sem Google Fonts; tema aplicado por script externo (`theme-init.js`), sem script em linha; `.map` bloqueado no nginx e proibido na imagem; teste de CSP e de origem em E2E | E2E-A11Y |
| T-22 | Tampering | Cliente envia valores arbitrários em `x-pve-kind` para inflar a cardinalidade das métricas ou falsear o tipo de uma requisição | Prometheus, painel | M | B | Lista fechada de cinco valores; só `resync` é aceito do cliente, e apenas em `GET /tickets` com `since`; qualquer outro valor é ignorado e a derivação prevalece; a rota usa o padrão (`/tickets/:id`), não o caminho real. Risco residual: um cliente pode se declarar `resync` e deslocar contagem entre `poll` e `resync` (sem efeito na resposta) | UT-090, IT-015 |
| T-23 | Information disclosure | Segredo, resultado local ou arquivo gerado é versionado por engano (`.env`, chaves, `results/raw`, saídas do k6) | Todos | B | A | `.gitignore` por categoria: `.env` e `.env.*` (exceto `.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.cer`, `secrets/`; `results/*` ignorado, versionando só `example-report.*`; cobertura, builds e traços de teste ignorados; gitleaks no CI (ainda não executado, AD-18). Verificado em 30/11/2026: `git check-ignore` confirma `.env`, `results/k6/` e `results/raw/` ignorados e `git ls-files` lista só `.env.example` e `results/example-report.*` | ST-007 (pendente de execução) |
| T-24 | Denial of service / Information disclosure | A carga de demonstração sobrevive à troca de rota e à aba oculta (ADR 0013): uma execução esquecida em segundo plano continua escrevendo; a coleta de `/metrics` agora roda em todas as rotas | API, PostgreSQL, laboratório | B | B | Continua sendo **ação do usuário**: nunca começa sozinha; dura no máximo 60 s e 100.000 escritas e termina sozinha; uma execução por vez; 3 erros seguidos a encerram; o indicador do cabeçalho mostra "Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" e o **Parar** em todas as rotas (acessível por teclado); o aria-live não anuncia uma execução em segundo plano. A coleta é leve (um `GET /metrics` a cada 2 s), não toca o banco e fica fora dos contadores dos painéis; o histórico fica só em memória (F5 limpa) e nada é gravado em `localStorage` nem `sessionStorage`, exceto a preferência de tema | UT-101, E2E-009a a E2E-009f |

#### Matriz das ameaças novas (T-17 a T-24)

Posição por probabilidade e impacto da tabela acima (B = 0,2; M = 0,5; A = 0,8). Serve para priorizar a revisão, não é cálculo de risco (T-17 e T-20 foram deslocadas levemente para não se sobreporem).

```mermaid
quadrantChart
  title Ameaças novas, probabilidade x impacto
  x-axis Probabilidade baixa --> alta
  y-axis Impacto baixo --> alto
  quadrant-1 Tratar primeiro
  quadrant-2 Vigiar
  quadrant-3 Aceitar e documentar
  quadrant-4 Reduzir a probabilidade
  T-17 k6 contra a API: [0.55, 0.55]
  T-18 contêiner do k6: [0.2, 0.5]
  T-19 senhas públicas: [0.2, 0.5]
  T-20 carga no navegador: [0.45, 0.45]
  T-21 CSP e fontes: [0.2, 0.5]
  T-22 x-pve-kind: [0.5, 0.2]
  T-23 segredos no Git: [0.2, 0.8]
  T-24 carga em segundo plano: [0.2, 0.2]
```

## 4. Controles detalhados

### 4.1 Entrada e saída

- Toda rota valida `params`, `query` e `body` com schemas antes de qualquer I/O; campos desconhecidos são rejeitados (`additionalProperties: false`).
- `since`, `lastEventId` e `Last-Event-ID` aceitam apenas inteiros decimais ≥ 0 (regex `^\d{1,15}$`), nunca interpolados em SQL.
- Resposta JSON sempre `application/json; charset=utf-8` ou `application/problem+json`, com `X-Content-Type-Options: nosniff`.
- Cabeçalhos do front (`apps/web/nginx.conf`, em 30/11/2026): `Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self' http://localhost:3000; img-src 'self' data:; font-src 'self'; style-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` e `Permissions-Policy: camera=(), microphone=(), geolocation=()`. O valor de `connect-src` acompanha `VITE_API_BASE_URL`.
  Não há `unsafe-inline` em lugar nenhum: o build do Vite gera CSS e JavaScript externos, o tema inicial é aplicado por `public/theme-init.js` (externo), e os testes de CSP e de origem estão em E2E-A11Y. O ajuste "hashes ou nonces para estilos em linha" (AD-09) ficou desnecessário e foi resolvido.
- `GET /tickets?since=` aceita o cabeçalho opcional `x-pve-kind`, validado por lista fechada (T-22); ele consta no `allowedHeaders` do CORS.
- O k6 recebe só números e variáveis fixas (`API_URL`, `OUT_FILE`) validados por expressão regular em `k6/lib/params.js` antes de qualquer requisição (T-17, T-18).

### 4.2 Banco de dados

| Papel | Uso | Privilégios |
| --- | --- | --- |
| `pve_admin` | Migrações e orquestrador do bench (reset, `pg_stat_statements`) | Dono do banco `pve`; **não** usado pela API em execução |
| `pve_app` | API | `SELECT, INSERT, UPDATE` em `tickets`; `USAGE, SELECT` em `tickets_change_seq`; sem `DELETE`, sem DDL |
| `pve_monitor` | `postgres-exporter` | Membro de `pg_monitor` |

`pg_stat_statements` é habilitado por `shared_preload_libraries` no compose; a contagem do benchmark filtra por `userid` de `pve_app`, o que também impede que o tráfego do monitoramento contamine a medição.

### 4.3 Segredos

- **Nenhum segredo real no repositório.** As credenciais de `.env.example` e os padrões `${VAR:-padrão}` do compose (`pve_app_dev`, `pve_admin_dev`, `pve_monitor_dev`, `admin`) são valores de desenvolvimento públicos e servem só a uma stack local em `127.0.0.1`. Como o `compose.yaml` da raiz sobe sem `.env` (ADR 0010), esses padrões são exatamente o que roda em quem só clona e sobe (T-19).
- `.env` e `.env.*` (exceto `.env.example`) são ignorados pelo Git, assim como chaves e certificados (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.cer`), `secrets/`, `results/*` (só o relatório de referência é versionado), logs e arquivos temporários (T-23). O README avisa para trocar os valores antes de qualquer exposição fora do laboratório.
- O CI não usa segredos do projeto; o `GITHUB_TOKEN` tem `permissions: contents: read` por padrão e elevações explícitas por job (release, CodeQL).
- gitleaks roda no CI (job `security`); um gancho de `pre-commit` local seria opcional e não está configurado no repositório. Um segredo vazado é rotacionado e removido do histórico (procedimento do `CONTRIBUTING`).
- Logs não imprimem `DATABASE_URL`, `REDIS_URL` nem cabeçalhos de requisição completos (serializers do `pino` com redação).

### 4.4 Cadeia de suprimentos

| Controle | Detalhe |
| --- | --- |
| Lockfile | `pnpm-lock.yaml` versionado; CI instala com `--frozen-lockfile` |
| Versões | Imagens Docker com tag fixa (nunca `latest`); Node fixado em `.nvmrc` e `engines`; pacote `packageManager` fixa o pnpm |
| Atualização | Dependabot semanal para `npm`, `docker`, `docker-compose` e `github-actions` (configuração em `07`), PRs agrupados por ecossistema; versões maiores de npm, Docker e Compose ficam fora dos PRs automáticos e são migradas à mão |
| Auditoria | `pnpm audit --prod --audit-level=high` no job `security` (falha em alto ou crítico em produção); executado localmente em 30/11/2026: "No known vulnerabilities found" |
| Segredos | gitleaks no job `security` (histórico completo, `fetch-depth: 0`); ainda não executado, pois o CI nunca rodou (AD-18) |
| Imagens | Trivy sobre as imagens `pve-api` e `pve-web` e sobre o `Dockerfile` do bench; falha em crítico com correção disponível. **Planejado, não implementado**: o `ci.yml` de 30/11/2026 não tem Trivy (ST-008, v0.2) |
| SBOM | **Planejado, não implementado**: o `release.yml` de 30/11/2026 não gera SBOM (formato SPDX JSON por padrão; `[A DEFINIR: Léo]` se preferir CycloneDX) |
| Análise estática | CodeQL para JavaScript e TypeScript em PR, `main` e semanal (`codeql.yml`; ainda não executado) |
| Imagens de ferramentas | `grafana/k6` com versão fixada em `K6_VERSION`; Prometheus, Grafana, exporters e cAdvisor com tag fixa no compose |
| Proveniência | Release com `permissions: id-token: write, attestations: write` para atestado de build `[A DEFINIR: Léo]` avaliar na v0.2 |
| Ações do CI | Fixadas por tag maior na v0.1; por SHA completo a partir da v0.2 |
| Imagens base | `node:22-alpine`, `nginx` e `postgres:16-alpine`; trocar por *digest* a partir da v0.2 |
| Licenças | Verificação de licenças permissivas das dependências (`license-checker` ou equivalente) no release `[A DEFINIR: Léo]` ferramenta |

### 4.5 Registro de logs

- Formato JSON (`pino`), campos: `time`, `level`, `requestId`, `method`, `route`, `status`, `durationMs`.
- **Não registra IP do cliente, corpo, título ou descrição de ticket.** O log de requisição padrão do Fastify é desligado (`disableRequestLogging`) e o log próprio escreve apenas os campos acima; o logger não inclui `pid` nem `hostname` (`base: null`) e redige `req.headers`, `databaseUrl`, `redisUrl` e `migrateDatabaseUrl` (`apps/api/src/runtime.ts`; verificado por leitura do código, sem teste dedicado).

## 5. Reporte de vulnerabilidades

- Não abra issue pública para vulnerabilidade. Use o recurso **Private vulnerability reporting** do GitHub (aba Security, "Report a vulnerability") do repositório.
- Arquivo `SECURITY.md` na raiz descreve versões suportadas (apenas a mais recente `0.x` até a `1.0`) e este canal.
- Alvos de resposta: confirmação em até 7 dias e plano de correção em até 30 dias. São alvos de um projeto mantido por uma pessoa, não compromissos contratuais.
- Divulgação coordenada: correção publicada e advisory emitido juntos.

## 6. Privacidade e LGPD

| Tema | Situação |
| --- | --- |
| Dados pessoais tratados | **Nenhum.** Os tickets são sintéticos (semente determinística) e o projeto não tem cadastro de usuários. |
| Dados de navegação | Sem cookies, sem identificador, sem analytics, sem fontes ou scripts de terceiros no front. O único dado guardado no navegador é a preferência de tema (`pve-theme`, `light` ou `dark`) em `localStorage`, que não identifica ninguém. |
| Logs | O log de requisição padrão do Fastify (que traria endereço IP) é desligado, e o log próprio não registra IP, corpo, título nem descrição (seção 4.5). |
| Entrada livre | `title` e `description` são texto livre. O README e a UI avisam: **não insira dados pessoais**. Se alguém o fizer, o dado vive só no volume local `pve_pgdata`, que `make clean` apaga. |
| Base legal, retenção, direitos do titular | Não aplicáveis enquanto não houver tratamento de dado pessoal. Se o projeto evoluir para uso com dados reais, é preciso definir base legal, retenção, canal do titular e operador antes. |
| Métricas | Sem rótulo de alta cardinalidade nem identificador de pessoa (rótulos: método, rota, status, modo). |
| Benchmark | O relatório inclui modelo de CPU e SO da máquina que o gerou; não inclui nome de usuário, host ou IP. O orquestrador remove esses campos antes de gravar. |

## 7. Segurança do pipeline

- Workflows com `permissions` mínimas declaradas; `pull_request` de forks sem acesso a segredos; `workflow_run` e `pull_request_target` não são usados.
- `actions/checkout` com `persist-credentials: false` nos jobs que não precisam de push.
- Artefatos do bench não contêm segredo (só relatório e amostras agregadas).
- Proteção da `main`: PR obrigatório, CI verde, histórico linear, commits assinados `[A DEFINIR: Léo]` decidir se exige assinatura.

## 8. Checklist

### 8.1 Antes de publicar a `v0.1.0`

Estado verificado em 30/11/2026. "Feito" tem evidência na coluna ao lado; "Pendente" e "Não verificado" bloqueiam ou condicionam a publicação (ver `08`).

| # | Item | Estado | Evidência ou motivo |
| --- | --- | --- | --- |
| 1 | `.env.example` só com valores de desenvolvimento; `.env` e `.env.*` ignorados | Feito | `git check-ignore -v .env`; `git ls-files` lista só `.env.example` |
| 2 | `.gitignore` por categoria sem ocultar a referência versionada | Feito | `results/*` ignorado, `!results/example-report.*` e `!.env.example` mantidos |
| 3 | gitleaks sem achados no histórico completo (ST-007) | Pendente | O job `security` nunca rodou (AD-18) e o gitleaks não foi executado localmente |
| 4 | Portas publicadas só em `127.0.0.1` no compose | Feito | Leitura de `infra/docker-compose.yml`: Postgres, Redis, API, web, Prometheus e Grafana em `127.0.0.1`; exporters e cAdvisor sem porta publicada |
| 5 | Papéis `pve_app` e `pve_monitor` com privilégio mínimo; `pve_admin` fora da API (ST-010) | Feito | ST-010 passa (integração da API, 30/11/2026) |
| 6 | CORS restrito; limite de corpo ativo; erros em `problem+json` sem stack (ST-001, ST-003, CT-003) | Feito | Testes de integração e de contrato passam |
| 7 | React sem `dangerouslySetInnerHTML`; CSP no nginx (ST-002, E2E-A11Y) | Feito | Nenhum uso em `apps/web/src`; CSP com `script-src 'self'` e `font-src 'self'`; E2E-A11Y verifica violações de CSP (execução do E2E: ver `04`) |
| 8 | Limites SSE e cliente lento testados (IT-009, IT-010) | Feito | Integração da API passa |
| 9 | Contêineres do k6 endurecidos (somente leitura, `cap_drop`, `no-new-privileges`, uid) e faixas do script | Feito, só por revisão | Leitura do compose, K6-001 e K6-012; sem teste automatizado das propriedades do contêiner (`mem_limit`, `cap_drop`, somente leitura) |
| 10 | Logs sem IP, corpo ou segredos | Feito, só por revisão | `apps/api/src/runtime.ts`, `disableRequestLogging`; sem teste dedicado |
| 11 | `pnpm audit --prod --audit-level=high` sem achados | Feito | Execução local em 30/11/2026: "No known vulnerabilities found" |
| 12 | Dependabot ativo | Feito (arquivo presente) | `.github/dependabot.yml`; só age com o repositório no GitHub |
| 13 | CodeQL ativo | Pendente | `codeql.yml` presente, nunca executado (AD-18) |
| 14 | Trivy no CI e SBOM no release | Pendente | Não implementados nos workflows de 30/11/2026 (ST-008, v0.2) |
| 15 | `SECURITY.md` publicado | Feito | Arquivo na raiz; contato alternativo `[A DEFINIR: Léo]` |
| 16 | *Private vulnerability reporting* habilitado | Não verificado | Configuração do repositório no GitHub; o repositório segue privado (AD-17) |
| 17 | Risco do socket do Docker (T-12) descrito para quem usa o perfil `bench` | Parcial | Comentário no `bench/Dockerfile` e T-12 aqui; sem README do `bench` |
| 18 | Aviso de laboratório local e de senhas públicas no README | Não verificado | O README não faz parte desta revisão de documentos; conferir o aviso antes do release |

### 8.2 Recorrente

- [ ] Revisar PRs do Dependabot semanalmente.
- [ ] Reexecutar este modelo de ameaças a cada mudança de superfície (novo endpoint, nova porta, autenticação, multi-instância).

## 9. O que mudaria para produção

| Lacuna do laboratório | Mudança necessária |
| --- | --- |
| Sem autenticação | Identidade (por exemplo token no `fetch` do snapshot e `EventSource` com polyfill de cabeçalho ou cookie `SameSite`), revisão do ADR 0001 |
| Sem TLS | Terminação TLS no proxy; SSE sem *buffering* de resposta |
| Sem limite de taxa | Limite por cliente e por IP na borda (o k6 e a carga de demonstração deixam de ser guarda-corpos de quem gera a carga e passam a ser limitados pela API) |
| Redis sem senha | Autenticação, TLS e rede privada |
| Sem trilha de auditoria | Identidade nos logs e retenção definida |
| Socket do Docker no bench | Coletar CPU por cAdvisor ou agente, sem montar o socket |
