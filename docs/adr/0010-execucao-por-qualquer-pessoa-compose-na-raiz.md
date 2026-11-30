# ADR 0010: Execução por qualquer pessoa: `compose.yaml` na raiz, sem `make` e sem `.env`

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-009, RF-017; ADR 0006, ADR 0009

## Contexto

O projeto será público e a porta de entrada para recrutadores. Quem o abre pode estar em Windows, macOS ou Linux, sem `make`, sem Node e sem conhecer o repositório. Antes desta decisão, a stack subia com `make up`, que usa `docker compose --env-file .env -f infra/docker-compose.yml` e exige copiar `.env.example`; o Compose ficava em `infra/`, longe de onde alguém espera encontrá-lo.

## Decisão

1. **`compose.yaml` na raiz** com `name: pve` (o mesmo nome de projeto do `infra/docker-compose.yml`, de modo que os comandos da raiz e os do `make` compartilham contêineres, rede e volumes) e `include` do `infra/docker-compose.yml`. O comando `docker compose up -d --build --wait` funciona na raiz, sem `-f` e sem `--env-file`.
2. **Sem `.env` obrigatório:** todas as variáveis têm valor padrão de desenvolvimento no compose (`${VAR:-padrão}`). O `.env.example` continua existindo para quem quiser alterar, e o `.env` real é ignorado pelo Git.
3. **Só Docker e Docker Compose v2** são necessários para subir a stack, abrir o painel e rodar o k6 pela linha de comando (`docker compose run --rm k6-compare`, ADR 0009). `make`, Node e pnpm são opcionais e servem ao desenvolvimento, aos testes e ao `make bench`.
4. **Atalhos em `make`** continuam (`make up`, `make load-compare` e os demais), mas o README documenta primeiro o comando do Compose.
5. **`.gitignore` por categoria** (dependências, build, cobertura, relatórios gerados, resultados de execução, segredos, arquivos de editor e de sistema), sem ocultar o que é referência versionada (`results/example-report.*`, `.env.example`, lockfiles).

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Exigir `make`** | Ausente por padrão no Windows; derruba o "qualquer pessoa executa" |
| **Script de instalação (`install.sh` ou `.ps1`)** | Dois scripts para manter e executar código baixado; o Compose já resolve com um comando |
| **Manter `-f infra/docker-compose.yml`** | Comando longo e fácil de errar; fora da convenção do `docker compose up` na raiz |
| **Mover o Compose inteiro para a raiz** | Misturaria com a configuração de Prometheus, Grafana e Postgres que vive em `infra/`; o `include` mantém cada coisa no seu lugar e deixa o `make` funcionando como antes |
| **Publicar imagens prontas em um registro** | Útil depois, mas exige conta e processo de publicação; o build local basta para a versão 0.1 |

## Consequências

**Positivas**

- Um comando, em qualquer sistema com Docker.
- Menos atrito para o recrutador abrir e testar; os mesmos serviços e volumes do `make`.
- Verificado em 30/11/2026: `docker compose config --quiet` na raiz, com um arquivo de ambiente vazio, é válido e lista os serviços (`postgres`, `redis`, `api`, `web`, `prometheus`, `grafana`, exporters, `cadvisor` e, no perfil `tools`, `k6` e `k6-compare`).

**Negativas e riscos**

- O primeiro `up` compila as imagens e demora; o README informa a expectativa e a ordem do que sobe. O tempo de subida em máquina limpa (RNF-007) ainda não foi medido.
- Senhas de desenvolvimento públicas continuam no compose; o README e o `SECURITY.md` dizem que o laboratório é local, e as portas só são publicadas em `127.0.0.1` (`05`, T-19).
- Não há job de CI que suba a stack a partir da raiz sem `.env` (o job `e2e` usa `make up`): a garantia "sem `make` e sem `.env`" hoje é verificada à mão (`CI-COMPOSE`, `04`; D-14 em `08`).
- Quem define `CLIENTS` e afins no `.env` para o benchmark também altera o `k6-compare` (nomes compartilhados; `03`, seção 8.5).

## Referências

- `docs/01-visao-e-requisitos.md` (RF-017, US-009-CA-06), `docs/04-estrategia-de-testes.md` (CI-COMPOSE), ADR 0006, ADR 0009.
- `compose.yaml`, `infra/docker-compose.yml`, `.env.example`, `.gitignore`.
