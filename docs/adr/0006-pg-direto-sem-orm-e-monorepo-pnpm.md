# ADR 0006: `pg` direto sem ORM e monorepo pnpm

- **Status:** Aceita (decisão tomada na documentação de 29/11/2026; a stack Node 22, TypeScript, Fastify, PostgreSQL, Redis, k6, Prometheus, Grafana e Docker Compose vem do dossiê)
- **Data:** 29/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** PRE-01, RNF-006, RNF-005; ADR 0005

## Contexto

O dossiê fixa a stack (React + Vite, Node/TypeScript com Fastify, PostgreSQL, Redis, k6, Prometheus + Grafana, Docker Compose) e a premissa de backend em TypeScript sobre Node 22 LTS. Ficam em aberto duas
escolhas de estrutura que afetam diretamente o experimento e a manutenção:

1. **Como falar com o Postgres.** O experimento conta **queries** e quer que cada operação da API seja exatamente uma instrução SQL conhecida, visível em `pg_stat_statements` com o texto que o desenvolvedor escreveu.
2. **Como organizar um repositório com API, front, bench e e2e**, mantendo "clona e sobe com um comando" e CI simples.

## Decisão

1. **Driver `pg` (node-postgres) com SQL escrito à mão**, concentrado em `apps/api/src/db/ticketsRepo.ts`, uma instrução por consulta nomeada (`03`, seção 7.1), executada em autocommit, com migrações em `.sql` aplicadas por um migrador próprio mínimo
   (`apps/api/src/db/migrate.ts`, tabela `schema_migrations`). Sem ORM e sem *query builder*.
2. **Monorepo com pnpm workspaces** (`apps/*`, `bench`, `e2e`), TypeScript compartilhado por `tsconfig.base.json`, um `pnpm-lock.yaml`, Corepack para fixar a versão do pnpm (`packageManager`).
3. **Fastify** para a API (já no dossiê), **Vitest** para testes (unitários, propriedade e integração com Testcontainers) e **ESLint + Prettier** com regra que impede o domínio de importar I/O.
4. Validação de entrada com schemas explícitos (JSON Schema/Ajv alinhado ao `openapi.yaml`), e `openapi.yaml` escrito à mão como fonte do contrato, validado por lint e por testes de contrato.

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Drizzle, Kysely ou Prisma** | Boas ferramentas, mas acrescentam uma camada entre o código e o SQL medido; Prisma, em particular, pode emitir mais de uma instrução por operação, o que contaminaria a contagem de queries (RNF-001). Com sete consultas, o benefício de tipagem de *query builder* não compensa a dependência. A escolha de ORM do projeto de multi-tenant é independente (lá é uma lacuna aberta do dossiê). |
| **Gerador de cliente a partir do OpenAPI** | Coerente, porém aumenta o número de artefatos gerados e acopla o build; para a superfície de 6 rotas, tipos escritos à mão e Ajv bastam. Reavaliar na `1.0`. |
| **Express ou Koa** | Fastify traz *hooks* por ciclo de vida, serialização por schema e `pino` integrado, e é o framework definido no dossiê; trocar não ganha nada para o experimento. |
| **npm ou Yarn workspaces** | Funcionam; pnpm ocupa menos disco, instala mais rápido e faz *deploy* de pacote isolado (`pnpm deploy`) que simplifica as imagens Docker. |
| **Nx ou Turborepo** | Cache e orquestração de tarefas são desproporcionais a quatro pacotes; `pnpm -r` basta. Reavaliar se o tempo de CI incomodar. |
| **Repositórios separados por app** | Quebra "clona e sobe com um comando" e dispersa ADRs e documentação. |
| **Go para a API** | O dossiê estabelece TypeScript como coerência de perfil (PRE-01); Go é citado apenas como opção do `skills-sync`. |

## Consequências

### Positivas

- O texto SQL no `pg_stat_statements` é o mesmo do repositório; contagem e leitura de plano (`EXPLAIN`) são diretas.
- Poucas dependências de runtime na API (`fastify`, `@fastify/cors`, `pg`, `ioredis`, `prom-client`, validador): menor superfície de cadeia de suprimentos (T-13) e imagem menor.
- Domínio puro e testável sem mocks de ORM; adaptadores cobertos por Testcontainers.
- Um único gerenciador e *lockfile* para API, front, bench e e2e; comandos uniformes via Makefile.
- Migrações em SQL puro, revisáveis e executáveis fora do Node (`psql`).

### Negativas

- Sem tipagem derivada do esquema: o mapeamento linha → `Ticket` é manual e pode divergir; mitigado por IT-012, CT-002 e testes de integração.
- Migrador próprio é código a manter e menos completo que ferramentas consolidadas (sem *down migrations* nem verificação de *checksum*); aceitável com uma migração. Reavaliar quando houver mais de uma `[A DEFINIR: Léo]`.
- Risco de SQL repetido ou inconsistente se a disciplina "SQL só em `ticketsRepo.ts`" for quebrada; reforçada em revisão e no guia de contribuição.
- pnpm exige Corepack ou instalação prévia; mitigado por `make setup` e documentação.
- O `pnpm deploy` e as flags de *deploy* dependem da versão do pnpm (a confirmar na implementação).

## Referências

- `docs/03-design-detalhado.md`, seção 7.1 (consultas) e seção 8 (configuração).
- `docs/07-guia-de-desenvolvimento.md`, seções 2, 7 e 10.
- `docs/01-visao-e-requisitos.md`, PRE-01.
- Dossiê "Projetos open source", Projeto 1, stack, e "Padrão comum" (TypeScript em todos os repositórios).
