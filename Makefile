# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        Makefile
# @description Developer and benchmark shortcuts for the polling-vs-events lab.
#
# Copyright (c) 2026 Leonardo Lima

SHELL := bash
.DEFAULT_GOAL := help

COMPOSE := docker compose --env-file .env -f infra/docker-compose.yml

.PHONY: help setup env up down logs ps seed dev lint format typecheck test test-unit test-integration \
        contract build test-e2e bench bench-ci bench-crosscheck chaos report clean

help: ## Lista os alvos
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-18s %s\n", $$1, $$2}'

env:
	@[ -f .env ] || cp .env.example .env

setup: env ## Instala dependências e cria .env
	pnpm install --frozen-lockfile

up: env ## Sobe a stack (Postgres, Redis, API, web, Prometheus, Grafana) e espera ficar saudável
	$(COMPOSE) up -d --build --wait
	@echo "Painel:     http://localhost:8090/polling  e  /events"
	@echo "API:        http://localhost:3000"
	@echo "Grafana:    http://localhost:3001  (dashboard 'Polling vs Events')"
	@echo "Prometheus: http://localhost:9090"

down: env ## Para a stack (mantém volumes)
	$(COMPOSE) down

clean: env ## Para a stack e remove volumes e resultados gerados
	$(COMPOSE) --profile bench down -v --remove-orphans
	rm -rf results/report.md results/report.json results/raw

logs: env ## Segue os logs da API
	$(COMPOSE) logs -f api

ps: env ## Estado dos serviços
	$(COMPOSE) ps

seed: ## Semeia 200 tickets sintéticos (determinístico)
	pnpm --filter @pve/api run seed

dev: ## API e web em modo desenvolvimento (precisa de Postgres e Redis no ar)
	$(COMPOSE) up -d --wait postgres redis
	pnpm -r --parallel --filter @pve/api --filter @pve/web run dev

lint: ## ESLint e Prettier (check)
	pnpm run lint

format: ## Formata o código
	pnpm run format

typecheck: ## tsc --noEmit em todos os pacotes
	pnpm -r run typecheck

test-unit: ## Unitários e de propriedade, com cobertura
	pnpm -r run test:unit

test-integration: ## Integração (Testcontainers; precisa de Docker)
	pnpm -r run test:integration

contract: ## Lint do OpenAPI e testes de contrato
	pnpm exec redocly lint apps/api/openapi.yaml
	pnpm --filter @pve/api run test:contract

test: test-unit test-integration contract ## Todos os testes exceto E2E e bench

build: ## Build dos pacotes
	pnpm -r run build

test-e2e: up ## Playwright contra a stack em compose
	pnpm --filter @pve/e2e run test

bench: env ## Benchmark completo; escreve results/report.md
	./scripts/bench.sh

bench-ci: env ## Benchmark reduzido (o mesmo do CI)
	BENCH_PROFILE=ci ./scripts/bench.sh

bench-crosscheck: up ## Valida o harness de polling com k6 (até 1000 VUs)
	$(COMPOSE) --profile bench run --rm --entrypoint k6 bench run /app/bench/k6/polling-clients.js

chaos: env ## Cenários de caos CH-001 a CH-003
	BENCH_SCENARIO=chaos ./scripts/bench.sh

report: ## Mostra o último relatório
	@cat results/report.md
