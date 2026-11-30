# ADR 0009: k6 como serviço de linha de comando, com script fixo; `loadlab` descartado

- **Status:** Aceita (30/11/2026)
- **Data:** 30/11/2026
- **Autor:** Leonardo Lima
- **Relacionada a:** US-009, RF-016, RF-017; ADR 0005, ADR 0010, ADR 0011, ADR 0012
- **Histórico:** a primeira redação deste ADR (também de 30/11/2026) propunha um serviço `loadlab`, acionado por uma tela `/carga`. O dono do projeto decidiu cancelar essa proposta no mesmo dia, antes de qualquer código ser escrito, e manter o k6 em linha de comando. O nome do arquivo foi mantido para não quebrar links; o conteúdo é o da decisão vigente. A decisão correspondente está em DEC-026 (cancelamento) e DEC-028 (k6 compare) no histórico.

## Contexto

A medição oficial do projeto é o `make bench` (ADR 0005): rigorosa, mas só pela linha de comando, com acesso privilegiado (papel administrativo do banco e socket do Docker) e cerca de dez minutos de duração. Quem avalia o projeto precisa de um segundo caminho, mais leve e sem privilégios, para rodar **o mesmo teste de carga nos dois modos** e comparar o custo no banco, sem escrever código.

Restrições:

- **Honestidade dos números.** Nada inventado; todo resultado rotulado como indicativo; rodada que não cumpriu a carga é marcada inválida (RN-009, RN-010).
- **Mesmo teste nos dois modos.** Um script só, com os mesmos parâmetros; os modos comparados com a mesma ferramenta (RN-003).
- **Qualquer pessoa executa só com Docker** (ADR 0010).
- **Superfície de ataque mínima.** A API do laboratório não tem autenticação nem limite de taxa (T-11), então qualquer gerador de carga é, por natureza, uma fonte de negação de serviço contra a própria API local; precisa de faixas seguras e de privilégio mínimo.
- **Sem compilar código de terceiros** sem autorização do dono (o `xk6-sse` não foi autorizado).

## Decisão

1. **k6 como serviço de linha de comando no Compose**, perfil `tools`: `k6` (CLI do k6; uma rodada em um modo) e `k6-compare` (executa polling e depois eventos e imprime a tabela lado a lado). Imagem oficial `grafana/k6`, versão fixada por `K6_VERSION` (0.54.0).
2. **Um script fixo**, `k6/scenarios/compare.js`, o MESMO nos dois modos (a variável `MODE` escolhe clientes de polling ou de eventos). O usuário informa **apenas números** (clientes, escritas por segundo, duração, intervalo de polling, rampa, aquecimento, tickets semeados, percentual de POST), cada um dentro de uma **faixa de segurança** validada antes de qualquer requisição (`k6/lib/params.js`). O script é montado somente leitura; não há upload nem edição de script.
3. **Medição sem privilégio, por deltas de `GET /metrics`.** A carga no banco, as requisições por tipo (`kind`, ADR 0012), a CPU da API, as conexões SSE e o lag no servidor vêm da diferença entre a primeira e a última leitura da janela, feitas por um cenário `observer`. Não há papel administrativo do banco, socket do Docker nem apagamento de dados.
4. **Entrega medida só no polling.** No modo polling, o k6 mede `Date.now() − updatedAt` de cada item novo. No modo eventos o k6 puro não lê o fluxo SSE evento a evento (cada VU apenas mantém `GET /stream` aberto como carga), então a entrega aparece como **`n/d`**, com a explicação, e nunca como número inventado. A medição de entrega no modo eventos fica com o `make bench` e com os KPIs de entrega das telas `/events` e `/comparacao`.
5. **Rodadas alternadas, não simultâneas.** O `k6-compare` roda polling, espera 3 s e roda eventos, com os mesmos parâmetros, para que um modo não contamine o outro. É **uma repetição** de cada modo; o resultado é indicativo.
6. **Resultados rotulados como indicativos** ("indicativo; a medição de referência é o make bench"), gravados em `results/k6/` (diretório não versionado) como `polling-<carimbo>.json`, `events-<carimbo>.json` e `compare-<carimbo>.json`. Cada registro traz a própria validade e o motivo quando inválido.
7. **Contêiner endurecido:** usuário sem privilégios (`K6_UID`, `K6_GID`), sistema de arquivos somente leitura (exceto `/tmp` em `tmpfs` e `/results`), `cap_drop: [ALL]`, `no-new-privileges`, sem porta publicada, sem socket do Docker.
8. **Lógica pura testada em Node** (`k6/lib/*`, `node --test k6/test`, 14 testes: K6-001 a K6-014); o runtime do k6 e o Docker são cobertos por rodadas reais, indicativas (K6-SMOKE e K6-CARGA em `04`).
9. **Limites de segurança e de recursos, decididos em 30/11/2026 e medidos:** `WRITES_PER_SECOND` de 1 a 2.500 (o teto de pedido, decisão do dono; era 1 a 100), clientes até 2.000 e duração de 10 a 300 s; escrita em lote (`http.batch`) automática acima de 200/s, com a média igual ao pedido; estimativa de memória e de VUs que **recusa** o teste antes de qualquer requisição (`K6_MEM_BUDGET_MB`, padrão 1200; `K6_MAX_VUS`, padrão 3000); contêiner com `mem_limit` 1536m, `cpus` 3, `pids_limit` 1024 e `GOMEMLIMIT`; o registro traz a taxa pedida, a emitida e a **efetiva** (o que a API recebeu por segundo), e uma rodada com emitida ou efetiva abaixo de 99% do pedido é inválida. **O teto de pedido não é o que a máquina sustenta:** o teto prático válido medido foi de cerca de 2.450 escritas/s, saturado pela CPU da API; o pedido de 2.500/s deu rodada inválida (efetiva de 97,7%).
9. **`loadlab` e a tela `/carga` são descartados** (ver alternativas).

```mermaid
flowchart TD
  Q["Preciso rodar o mesmo teste de carga<br/>nos dois modos, sem privilégio"] --> A{"Onde roda o k6?"}
  A -- "Em um serviço acionado pela tela (loadlab)" --> R1["Descartado: mais um serviço e uma tela<br/>executando processos a pedido do navegador"]
  A -- "No host do usuário" --> R2["Descartado: exige instalar o k6"]
  A -- "Em um contêiner, por linha de comando" --> B{"Como medir a entrega no modo eventos?"}
  B -- "k6 com xk6-sse (compilar código de terceiros)" --> R3["Descartado por ora: não autorizado"]
  B -- "Gerar tudo no navegador" --> R4["Descartado: não executa o k6 nem mede com o mesmo script"]
  B -- "Deixar n/d no k6; medir no make bench e na tela" --> OK["Decisão: k6 e k6-compare no perfil tools,<br/>script fixo, deltas de /metrics, entrega só no polling"]
```

## Alternativas consideradas

| Alternativa | Motivo do descarte |
| --- | --- |
| **Serviço `loadlab` acionado por uma tela `/carga`** (a proposta original deste ADR: Node + Fastify + binário do k6, API própria com `POST /v1/runs`, progresso por SSE, cancelamento, limites e proxy pelo nginx) | O dono do projeto a cancelou em 30/11/2026. Entregaria a mesma comparação, mas ao custo de **um serviço novo e uma tela nova a manter**, e de uma superfície de ataque que o CLI não tem: um processo que executa o k6 a pedido de um cliente HTTP exigiria validação de origem e de faixas, uma execução por vez, cancelamento, proxy reverso e endurecimento do contêiner, tudo a ser testado. O ganho (clicar em vez de digitar um comando) não compensa para um laboratório cujo valor está em ser pequeno. A tela `/comparacao` e a carga de demonstração (ADR 0011) já dão ao avaliador algo para ver sem linha de comando |
| **k6 compilado com `xk6-sse`** | Mediria a entrega por evento dentro do próprio k6, mas exige baixar e compilar código de terceiros e manter um binário próprio. O dono **não autorizou** essa compilação. Fica em aberto (AD-02): só será reavaliada com autorização explícita. Até lá, "n/d" |
| **Gerar toda a carga no navegador** (como a carga de demonstração, ADR 0011) | Serve para dar vida ao painel, mas o navegador limita conexões por origem, não executa o k6, não mede os dois modos com o mesmo script e não produz um relatório comparável. Fica como complemento leve, com outro objetivo |
| **Disparar o serviço `bench` pela tela ou pela API** | Exigiria dar ao front ou à API acesso ao socket do Docker e ao papel administrativo do banco, e o `bench` apaga a tabela de tickets. Risco incompatível com um laboratório público |
| **Executar o k6 instalado no host do usuário** | Quebra o requisito de "qualquer pessoa executa só com Docker" (ADR 0010) |
| **Rodar polling e eventos ao mesmo tempo como padrão** | Os dois modos competiriam pela mesma API e pelo mesmo banco, e os números deixariam de ser comparáveis (ADR 0005). O `k6-compare` é sequencial |
| **Upload ou edição do script de teste** | Execução arbitrária de código a pedido de um cliente. O script é fixo e só os números variam |
| **Medir pela API do Prometheus em vez de ler `/metrics`** | Acoplaria o teste à stack de observabilidade e adicionaria uma dependência de rede e de tempo de varredura; o delta direto de `/metrics` é suficiente e não precisa do Prometheus no ar |

## Consequências

**Positivas**

- A tese do projeto pode ser testada por qualquer pessoa, com um comando e o mesmo script nos dois modos.
- Menos peças: nenhum serviço novo, nenhuma tela nova, nenhuma API de execução. A superfície de ataque do k6 é a do próprio contêiner.
- Menor privilégio que o `make bench`: sem socket do Docker, sem papel administrativo, sem porta publicada.
- A medição reaproveita o `kind` da API (ADR 0012) e os mesmos critérios de validade do benchmark.
- A lógica de comparação é pura e testada em Node, fora do runtime do k6.

**Negativas e riscos**

- Dois caminhos de medição (`make bench` e `k6-compare`) podem dar números diferentes; a saída e a documentação dizem qual é a referência.
- Sem a entrega no modo eventos, a tabela do k6 não compara latência de ponta a ponta entre os modos (só o polling a tem). A lacuna está declarada na própria tabela.
- É **uma repetição**: a variabilidade entre execuções não é medida. O `make bench` é quem faz repetições alternadas e intervalos.
- O k6 é, por natureza, uma fonte de negação de serviço contra uma API sem autenticação nem limite de taxa. Mitigação: faixas máximas validadas no script (`CLIENTS` até 2000, `WRITES_PER_SECOND` até 2500, `DURATION_SECONDS` até 300), recusa por orçamento de memória e de VUs e limites do contêiner (memória, CPU e processos); a 2.500 escritas/s a CPU da API chegou a 113% de um núcleo, execução manual e local, e o aviso de que o laboratório não é para exposição fora do `127.0.0.1` (`05`, T-17).
- As variáveis `CLIENTS`, `WRITES_PER_SECOND` e afins têm o mesmo nome das do benchmark: definir uma no `.env` afeta os dois (documentado em `03`, seção 8.5).
- Não há job de CI para o `k6` nem para o Compose da raiz (D-13, D-14 em `08`).
- Um teste grande em uma máquina com pouca memória pode degradar a própria medição; a rodada declara a validade.

## Referências

- `docs/01-visao-e-requisitos.md` (US-009, RF-016, RF-017, RN-009, RN-010), `docs/03-design-detalhado.md` (seção 8.5), `docs/04-estrategia-de-testes.md` (K6-001 a K6-014), `docs/05-seguranca-e-ameacas.md` (T-17, T-18).
- `k6/README.md`, `k6/compare.sh`, `k6/scenarios/compare.js`, `k6/lib/`, `infra/docker-compose.yml` (serviços `k6` e `k6-compare`).
- ADR 0005, ADR 0010, ADR 0011, ADR 0012.
