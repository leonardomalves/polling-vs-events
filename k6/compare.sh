#!/bin/sh
# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        compare.sh
# @description Runs the same k6 test in polling mode and then in events mode and prints the side-by-side table (POSIX sh, runs inside the grafana/k6 image).
#
# Copyright (c) 2026 Leonardo Lima
#
# Parameters come from the environment (CLIENTS, WRITES_PER_SECOND, DURATION_SECONDS, POLL_INTERVAL_MS, ...);
# compare.js validates them and refuses values outside the safe ranges.
set -eu

SCRIPTS="${SCRIPTS_DIR:-/scripts}"
OUT_DIR="/results/k6"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
K6="k6 run --quiet --no-color --no-usage-report"
LOG="/tmp/k6-round.log"

mkdir -p "$OUT_DIR"

for MODE in polling events; do
  OUT="$OUT_DIR/$MODE-$STAMP.json"
  echo "== rodada $MODE =="
  rc=0
  # k6 logs one warning per SSE stream that ends by its (expected) timeout; those are filtered out, the rest is shown
  $K6 -e "MODE=$MODE" -e "OUT_FILE=$OUT" "$SCRIPTS/scenarios/compare.js" 2>"$LOG" || rc=$?
  grep -v 'msg="Request Failed" error="request timeout"' "$LOG" >&2 || true
  # 99 = a k6 threshold was crossed; the round record still exists and states its own validity
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 99 ]; then
    echo "a rodada $MODE falhou (código $rc); nenhuma comparação foi gerada" >&2
    [ "$rc" -eq 137 ] && echo "código 137: o k6 foi morto por falta de memória; reduza CLIENTS ou WRITES_PER_SECOND (ou aumente K6_MEM_LIMIT)" >&2
    exit "$rc"
  fi
  if [ ! -f "$OUT" ]; then
    echo "a rodada $MODE não gravou $OUT" >&2
    exit 1
  fi
  [ "$MODE" = "polling" ] && sleep 3
done

$K6 -e "POLLING_FILE=$OUT_DIR/polling-$STAMP.json" -e "EVENTS_FILE=$OUT_DIR/events-$STAMP.json" \
  -e "OUT_FILE=$OUT_DIR/compare-$STAMP.json" "$SCRIPTS/scenarios/table.js"
echo "Resultados em results/k6/ (polling-$STAMP.json, events-$STAMP.json, compare-$STAMP.json)"
