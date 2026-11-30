# Política de segurança

`polling-vs-events` é um **laboratório local**. Foi feito para rodar na máquina de quem o avalia, com portas publicadas só em `127.0.0.1`, senhas de desenvolvimento públicas e uma API **sem autenticação e sem limite de taxa**. Não o exponha à internet nem a uma rede compartilhada sem antes trocar as credenciais e rever o modelo de ameaças em [`docs/05-seguranca-e-ameacas.md`](docs/05-seguranca-e-ameacas.md).

## O que é laboratório local (e por isso não é uma vulnerabilidade)

Os itens abaixo são limitações **conhecidas, documentadas e aceitas** para a v0.1.0. Relatá-los como vulnerabilidade não é necessário; propostas de melhoria são bem-vindas como issue normal.

- A API não tem autenticação, TLS nem limite de taxa por cliente (T-11, D-07). Quem alcança a porta `3000` pode criar e alterar tickets.
- As senhas do `compose.yaml` e do `.env.example` (`pve_app_dev`, `pve_admin_dev`, `pve_monitor_dev`, `admin`) são **valores de desenvolvimento públicos**, não segredos (T-19). O Grafana aceita visualizador anônimo, somente leitura.
- O teste de carga k6 (`k6-compare`) e o controle "Gerar carga" do painel geram carga real contra a própria API local. Os limites que eles têm (faixas do script, com teto de pedido de 2.500 escritas/s e memória limitada no contêiner; no navegador, teto de pedido de 2.500 escritas/s, 100.000 escritas e 60 s por execução) são guarda-corpos de quem gera a carga, não controles da API (T-17, T-20). Medido em 30/11/2026, a API satura a CPU de um núcleo perto de 2.200 a 2.500 escritas/s.
- O perfil `bench` monta o socket do Docker no contêiner do benchmark. É opt-in, só para máquina de desenvolvimento (T-12).
- Os tickets são sintéticos. **Não insira dados pessoais**: o dado vive só no volume local do Postgres.

## Como relatar uma vulnerabilidade

Não abra uma issue pública. Use o relato privado de vulnerabilidades do GitHub (aba **Security** → **Report a vulnerability**) do repositório.
`[A DEFINIR: Léo]` contato alternativo (por exemplo, um e-mail de segurança) e a confirmação de que o *Private vulnerability reporting* está habilitado, antes da `v0.1.0`.

Alvos de resposta, de um projeto mantido por uma pessoa, e não compromissos contratuais: confirmação em até 7 dias e plano de correção em até 30 dias. A divulgação é coordenada: a correção e o aviso saem juntos.

Ao relatar, inclua: a versão ou o commit, os passos para reproduzir, o resultado esperado e o obtido, e o impacto que você enxerga. Não inclua segredos reais nem dados pessoais.

## Escopo

**Dentro:** a API, o gateway SSE, o painel (front e o `nginx.conf`), os scripts (`scripts/`, `k6/`), a configuração de infraestrutura (`compose.yaml`, `infra/`), os workflows de `.github/` e o `.gitignore`. Exemplos de interesse: injeção de SQL ou de HTML, falha de validação de entrada ou de CORS, vazamento de segredo no repositório ou nas imagens, escape do contêiner do k6 ou de `/results`, violação da CSP, parâmetro do k6 que fure as faixas de segurança.

**Fora:**

- Vulnerabilidades em dependências já publicadas (relate ao projeto de origem; o repositório usa `pnpm audit` e o Dependabot).
- Resultados de benchmark e de k6: são indicativos e valem só para o hardware declarado.
- Ataques que exijam acesso local à máquina onde o laboratório roda, ao Docker ou a um volume já comprometido.
- A ausência de autenticação, TLS e limite de taxa (limitações da seção acima).
- Negação de serviço por carga volumétrica contra a API local não autenticada.

## Versões suportadas

Só a última versão publicada recebe correções. Enquanto a `v0.1.0` não for publicada, vale a `main`.
