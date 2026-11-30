#!/usr/bin/env bash
# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        bench.sh
# @description Preflight, stack start and benchmark orchestrator run. Exit codes: 0 ok, 2 prerequisite, 3 verdict, 4 internal.
#
# Copyright (c) 2026 Leonardo Lima
set -u

fail() { echo "ERRO: $1" >&2; exit 2; }

command -v docker >/dev/null 2>&1 || fail "docker não encontrado no PATH. Instale o Docker e tente de novo."
docker info >/dev/null 2>&1       || fail "o Docker não está em execução. Inicie o Docker e rode o comando de novo."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 não encontrado ('docker compose version')."
[ -f .env ] || cp .env.example .env

GIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
export GIT_SHA

COMPOSE="docker compose --env-file .env -f infra/docker-compose.yml"

for port in 3000 8090 3001 9090; do
  if (command -v lsof >/dev/null 2>&1 && lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1) && ! $COMPOSE ps --status running | grep -q pve; then
    fail "a porta $port está ocupada por outro processo. Libere-a ou ajuste o mapeamento em infra/docker-compose.yml."
  fi
done

$COMPOSE up -d --build --wait || { echo "ERRO: a stack não subiu saudável. Veja: $COMPOSE logs" >&2; exit 4; }
$COMPOSE --profile bench run --rm --build bench
code=$?
case "$code" in
  0|3) exit "$code" ;;
  *)   echo "ERRO: falha interna do orquestrador (código $code)." >&2; exit 4 ;;
esac
