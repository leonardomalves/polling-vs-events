# 05. Segurança e ameaças

Versão 0.1 (29/11/2026) · Autor: Leonardo Lima. Requisito de referência: RNF-004 em [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md).

## 1. Postura e escopo

O repositório é um **laboratório local**: sem autenticação, sem dados reais, executado na máquina do avaliador. A postura de segurança é
**compensatória**: como não há identidade, a defesa é reduzir a superfície (portas só em `127.0.0.1`, rede interna, papéis de banco mínimos),
validar toda entrada, limitar recursos e não carregar segredo real. Isto **não** é uma base para produção: usar esta API fora do laboratório exigiria,
no mínimo, autenticação, TLS, limites de taxa por cliente e revisão deste documento (ver seção 9).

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
| T-06 | Information disclosure | Segredo ou credencial real versionado no repositório ou na imagem | Todos | B | A | `.env.example` só com valores de desenvolvimento; `.env` no `.gitignore`; gitleaks no CI e no pre-commit; imagens sem `.env` | ST-007 |
| T-07 | Information disclosure | Resposta de erro vaza stack, SQL, caminho ou variável | API | M | M | Handler global devolve `problem+json` com `detail` genérico; detalhes só no log | CT-003 |
| T-08 | Information disclosure / Tampering | XSS armazenado: título ou descrição com HTML ou script executa no navegador | Navegador do operador | M | M | React escapa por padrão; proibido `dangerouslySetInnerHTML`; CSP `script-src 'self'`; lint bloqueia a API | ST-002 |
| T-09 | Denial of service | Abrir milhares de conexões SSE esgota descritores e memória | API | M | M | `SSE_MAX_CONNECTIONS` com 503 e `Retry-After`; `/healthz` independe do gateway; `ulimits` explícitos | IT-009, ST-006 |
| T-10 | Denial of service | Cliente que não lê o socket acumula buffer | API (memória) | M | M | `SSE_MAX_BUFFERED_BYTES`; desconexão e métrica `sse_clients_dropped_total{reason="slow"}` | IT-010 |
| T-11 | Denial of service | Inundação de `POST` ou corpos enormes | API, PostgreSQL | M | M | `BODY_LIMIT_BYTES` (16 KiB); `statement_timeout`; pool limitado. **Sem limite de taxa por cliente (risco residual aceito no laboratório; avaliar `@fastify/rate-limit` na v0.2)** | ST-001 |
| T-12 | Elevation of privilege | Quem controla o `pve-bench` controla o host pelo socket do Docker | Máquina do avaliador | B | A | Perfil `bench` opt-in e fora do `up` padrão; imagem construída pelo repositório; código do bench revisado; só chamadas `GET .../stats`; documentação do risco; não usar o perfil com imagens de terceiros | (revisão do compose; OT) |
| T-13 | Tampering | Dependência npm, imagem ou Action comprometida | Código publicado | M | A | `pnpm-lock.yaml` versionado e `--frozen-lockfile`; versões de imagem fixadas; Dependabot; `pnpm audit`; Trivy; Actions fixadas por tag e depois por SHA; SBOM por release | ST-008 |
| T-14 | Elevation of privilege | Papel `pve_app` com privilégio excessivo no banco | PostgreSQL | B | M | `GRANT` mínimo (`SELECT, INSERT, UPDATE` em `tickets`; `USAGE` na sequência); sem `DELETE`, sem DDL; `pve_admin` só no orquestrador | ST-010 |
| T-15 | Denial of service | Tempestade de `reset` (queda do Redis) faz todos os clientes recarregarem o snapshot ao mesmo tempo e reproduz no banco o problema que o projeto resolve | PostgreSQL | M | M | Jitter aleatório antes do snapshot (`VITE_RESET_JITTER_MS`); snapshot limitado a `TICKETS_PAGE_DEFAULT`; teto de 3 resets consecutivos antes de espera de 1 s | CH-001 |
| T-16 | Information disclosure | Grafana com acesso anônimo e senha padrão acessível na rede | Dashboards | B | B | Porta em `127.0.0.1`; visualizador anônimo somente leitura; `GRAFANA_ADMIN_PASSWORD` configurável; documentado como somente local | OT-001 |

## 4. Controles detalhados

### 4.1 Entrada e saída

- Toda rota valida `params`, `query` e `body` com schemas antes de qualquer I/O; campos desconhecidos são rejeitados (`additionalProperties: false`).
- `since`, `lastEventId` e `Last-Event-ID` aceitam apenas inteiros decimais ≥ 0 (regex `^\d{1,15}$`), nunca interpolados em SQL.
- Resposta JSON sempre `application/json; charset=utf-8` ou `application/problem+json`, com `X-Content-Type-Options: nosniff`.
- Cabeçalhos do front (nginx): `Content-Security-Policy: default-src 'self'; connect-src 'self' http://localhost:3000; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. O valor de `connect-src` acompanha `VITE_API_BASE_URL`. `[A DEFINIR: Léo]` ajustar o CSP final ao build do Vite (hashes ou nonces para estilos em linha, se houver).

### 4.2 Banco de dados

| Papel | Uso | Privilégios |
| --- | --- | --- |
| `pve_admin` | Migrações e orquestrador do bench (reset, `pg_stat_statements`) | Dono do banco `pve`; **não** usado pela API em execução |
| `pve_app` | API | `SELECT, INSERT, UPDATE` em `tickets`; `USAGE, SELECT` em `tickets_change_seq`; sem `DELETE`, sem DDL |
| `pve_monitor` | `postgres-exporter` | Membro de `pg_monitor` |

`pg_stat_statements` é habilitado por `shared_preload_libraries` no compose; a contagem do benchmark filtra por `userid` de `pve_app`, o que também impede que o tráfego do monitoramento contamine a medição.

### 4.3 Segredos

- **Nenhum segredo real no repositório.** As credenciais de `.env.example` (`pve_app_dev`, `pve_admin_dev`, `admin`) são valores de desenvolvimento públicos e servem só a uma stack local em `127.0.0.1`.
- `.env` é ignorado pelo Git. O README avisa para trocar os valores antes de qualquer exposição fora do laboratório.
- O CI não usa segredos do projeto; o `GITHUB_TOKEN` tem `permissions: contents: read` por padrão e elevações explícitas por job (release, CodeQL).
- gitleaks roda no CI (job `security`) e como `pre-commit` opcional. Um segredo vazado é rotacionado e removido do histórico (procedimento do `CONTRIBUTING`).
- Logs não imprimem `DATABASE_URL`, `REDIS_URL` nem cabeçalhos de requisição completos (serializers do `pino` com redação).

### 4.4 Cadeia de suprimentos

| Controle | Detalhe |
| --- | --- |
| Lockfile | `pnpm-lock.yaml` versionado; CI instala com `--frozen-lockfile` |
| Versões | Imagens Docker com tag fixa (nunca `latest`); Node fixado em `.nvmrc` e `engines`; pacote `packageManager` fixa o pnpm |
| Atualização | Dependabot semanal para `npm`, `docker` e `github-actions` (configuração em `07`), PRs agrupados por ecossistema |
| Auditoria | `pnpm audit --prod --audit-level=high` no job `security` (falha em alto ou crítico em produção); relatório informativo para dev |
| Imagens | Trivy sobre as imagens `pve-api` e `pve-web` e sobre o `Dockerfile` do bench; falha em crítico com correção disponível |
| SBOM | Gerado no release e anexado à tag (formato SPDX JSON por padrão; `[A DEFINIR: Léo]` se preferir CycloneDX) |
| Análise estática | CodeQL para JavaScript e TypeScript em PR e semanal |
| Proveniência | Release com `permissions: id-token: write, attestations: write` para atestado de build `[A DEFINIR: Léo]` avaliar na v0.2 |
| Ações do CI | Fixadas por tag maior na v0.1; por SHA completo a partir da v0.2 |
| Imagens base | `node:22-alpine`, `nginx` e `postgres:16-alpine`; trocar por *digest* a partir da v0.2 |
| Licenças | Verificação de licenças permissivas das dependências (`license-checker` ou equivalente) no release `[A DEFINIR: Léo]` ferramenta |

### 4.5 Registro de logs

- Formato JSON (`pino`), campos: `time`, `level`, `requestId`, `method`, `route`, `status`, `durationMs`.
- **Não registra IP do cliente, corpo, título ou descrição de ticket.** O serializer de `req` do Fastify é substituído para omitir `remoteAddress` e `remotePort` (ver seção 6).

## 5. Reporte de vulnerabilidades

- Não abra issue pública para vulnerabilidade. Use o recurso **Private vulnerability reporting** do GitHub (aba Security, "Report a vulnerability") do repositório.
- Arquivo `SECURITY.md` na raiz descreve versões suportadas (apenas a mais recente `0.x` até a `1.0`) e este canal.
- Alvos de resposta: confirmação em até 7 dias e plano de correção em até 30 dias. São alvos de um projeto mantido por uma pessoa, não compromissos contratuais.
- Divulgação coordenada: correção publicada e advisory emitido juntos.

## 6. Privacidade e LGPD

| Tema | Situação |
| --- | --- |
| Dados pessoais tratados | **Nenhum.** Os tickets são sintéticos (semente determinística) e o projeto não tem cadastro de usuários. |
| Dados de navegação | Sem cookies, sem armazenamento local de identificador, sem analytics, sem fontes ou scripts de terceiros no front. |
| Logs | Podem conter endereço IP por padrão no logger do Fastify; o projeto o **desativa** (serializer próprio), de modo que o log não identifica o titular. |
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

- [ ] `.env.example` contém apenas valores de desenvolvimento; `.env` está no `.gitignore`.
- [ ] gitleaks sem achados no histórico completo (ST-007).
- [ ] Portas publicadas só em `127.0.0.1` no compose.
- [ ] Papéis `pve_app` e `pve_monitor` com privilégio mínimo; `pve_admin` fora da API (ST-010).
- [ ] CORS restrito; limite de corpo ativo; erros em `problem+json` sem stack (ST-001, ST-003, CT-003).
- [ ] React sem `dangerouslySetInnerHTML`; CSP no nginx (ST-002).
- [ ] Limites SSE e cliente lento testados (IT-009, IT-010).
- [ ] Logs sem IP, corpo ou segredos.
- [ ] Dependabot, CodeQL, Trivy e `pnpm audit` ativos; SBOM gerado no release.
- [ ] `SECURITY.md` publicado e *Private vulnerability reporting* habilitado.
- [ ] Risco do socket do Docker (T-12) descrito no README do bench.

### 8.2 Recorrente

- [ ] Revisar PRs do Dependabot semanalmente.
- [ ] Reexecutar este modelo de ameaças a cada mudança de superfície (novo endpoint, nova porta, autenticação, multi-instância).

## 9. O que mudaria para produção

| Lacuna do laboratório | Mudança necessária |
| --- | --- |
| Sem autenticação | Identidade (por exemplo token no `fetch` do snapshot e `EventSource` com polyfill de cabeçalho ou cookie `SameSite`), revisão do ADR 0001 |
| Sem TLS | Terminação TLS no proxy; SSE sem *buffering* de resposta |
| Sem limite de taxa | Limite por cliente e por IP na borda |
| Redis sem senha | Autenticação, TLS e rede privada |
| Sem trilha de auditoria | Identidade nos logs e retenção definida |
| Socket do Docker no bench | Coletar CPU por cAdvisor ou agente, sem montar o socket |
