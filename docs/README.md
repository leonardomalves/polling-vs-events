# Mapa da documentação

Versão 0.1 (30/11/2026) · Autor: Leonardo Lima. Este é o ponto de partida de `docs/`. O README da raiz ([inglês](../README.md), [português](../README.pt-BR.md)) é a porta de entrada; aqui está o que cada arquivo responde e em que ordem ler, por perfil.

## Por onde começar, por perfil

| Perfil | Ordem de leitura | Tempo estimado |
| --- | --- | --- |
| **Recrutador ou avaliador** | [README](../README.md) → [09 Guia do avaliador](09-guia-do-avaliador.md) → [relatório de referência](../results/example-report.md) → figuras de [02 Arquitetura](02-arquitetura.md) | 10 minutos para o guia; o resto sob demanda |
| **Engenheiro de software** | [01 Requisitos](01-visao-e-requisitos.md) → [02 Arquitetura](02-arquitetura.md) → [03 Design detalhado](03-design-detalhado.md) → [ADRs](adr/README.md) → [04 Testes](04-estrategia-de-testes.md) → [07 Desenvolvimento](07-guia-de-desenvolvimento.md) | Uma a duas horas |
| **SRE ou plataforma** | [06 Observabilidade e operação](06-observabilidade-e-operacao.md) → [02 Arquitetura, seção 6 (implantação)](02-arquitetura.md) → [05 Segurança](05-seguranca-e-ameacas.md) → [07, seção 12 (problemas)](07-guia-de-desenvolvimento.md) | Uma hora |
| **Quem vai contribuir** | [07 Desenvolvimento](07-guia-de-desenvolvimento.md) → [CONTRIBUTING](../.github/CONTRIBUTING.md) → [04 Testes](04-estrategia-de-testes.md) → [ADRs](adr/README.md) | 30 minutos |

## O que cada arquivo responde

| Arquivo | Pergunta que responde |
| --- | --- |
| [`01-visao-e-requisitos.md`](01-visao-e-requisitos.md) | Qual problema o projeto resolve, para quem, e o que ele promete (objetivos, requisitos funcionais e não funcionais, histórias e critérios de aceite)? |
| [`02-arquitetura.md`](02-arquitetura.md) | Como o sistema é feito? Contexto e contêineres (C4), componentes da API e do front, implantação, fluxos em sequência (escrita, reconexão, telemetria, k6), modelo de dados, falhas, evolução. |
| [`03-design-detalhado.md`](03-design-detalhado.md) | Quais são os contratos exatos? API HTTP, códigos de erro, protocolo SSE, esquemas, máquinas de estado, algoritmos e variáveis de ambiente. |
| [`04-estrategia-de-testes.md`](04-estrategia-de-testes.md) | O que é testado, em que camada, com que critério, e como cada requisito é rastreado até um teste? |
| [`05-seguranca-e-ameacas.md`](05-seguranca-e-ameacas.md) | Quais são as ameaças (STRIDE), os controles e o que mudaria para produção? |
| [`06-observabilidade-e-operacao.md`](06-observabilidade-e-operacao.md) | Como saber se está saudável e o que fazer quando não está? Métricas, logs, dashboards, alertas, runbooks e capacidade. |
| [`07-guia-de-desenvolvimento.md`](07-guia-de-desenvolvimento.md) | Como rodar, desenvolver, testar e contribuir? Estrutura do repositório, Makefile e equivalentes, convenções, CI, capturas, solução de problemas. |
| [`08-roadmap-e-riscos.md`](08-roadmap-e-riscos.md) | O que vem a seguir e quais são os riscos e dívidas conhecidos? |
| [`09-guia-do-avaliador.md`](09-guia-do-avaliador.md) | Em 10 minutos, o que mostra a qualidade do trabalho e onde está a evidência? |
| [`adr/`](adr/README.md) | Por que cada decisão de arquitetura foi tomada, quais alternativas foram descartadas e com que consequências? |
| [`governance/HISTORICO-E-DECISOES.md`](governance/HISTORICO-E-DECISOES.md) | Como o projeto chegou aqui? Linha do tempo, decisões, pendências e divergências. |
| [`img/`](img) | Capturas de tela reais do painel, geradas pelo [`screenshots.spec.ts`](../e2e/tests/screenshots.spec.ts) (documento 07, seção 9). |

Fora de `docs/`: [`../k6/README.md`](../k6/README.md) (teste de carga por linha de comando), [`../CHANGELOG.md`](../CHANGELOG.md), [`../.github/CONTRIBUTING.md`](../.github/CONTRIBUTING.md), [`../SECURITY.md`](../SECURITY.md), [`../results/example-report.md`](../results/example-report.md) (relatório de referência, não editado à mão).

## Como esta documentação é mantida

- **O código e as execuções reais são a fonte da verdade.** Um número só aparece com a origem (comando, relatório ou teste); o que não foi medido é dito "não medido" ou "a medir".
- **Idioma:** o README raiz tem versão em inglês e em português; o restante está em português do Brasil.
- **Diagramas:** Mermaid dentro do Markdown, com título e uma frase de leitura, renderizados pelo GitHub; os nomes dos nós são os nomes reais dos serviços do Compose, dos módulos e das métricas.
- **Decisões:** uma decisão vigente só é contrariada por um novo ADR que a substitua; o histórico é atualizado no mesmo commit da mudança.
- **Requisitos e testes:** os IDs (RF, RNF, US, RN, RISK, CH, E2E) são definidos em `01`, `04` e `08` e referenciados por número nos demais documentos.
- **Versão:** cada documento traz a versão e a data no topo. Datas no formato DD/MM/AAAA.
