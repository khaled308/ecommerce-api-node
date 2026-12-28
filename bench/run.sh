#!/usr/bin/env bash
# Measures the same endpoints against the same database twice: once with the
# cache off (the behaviour before this branch) and once with Redis in front of
# the reads. Both runs get the same warm-up, duration and concurrency.
#
#   bench/run.sh [--concurrency 20] [--duration 10]
#
set -euo pipefail

CONCURRENCY="${CONCURRENCY:-20}"
DURATION="${DURATION:-10}"
WARMUP="${WARMUP:-5}"
PORT="${PORT:-8099}"
BASE_URL="http://127.0.0.1:${PORT}"
REDIS_TARGET="${REDIS_URL:-redis://127.0.0.1:6379}"
OUT_DIR="${OUT_DIR:-/tmp/bench}"
DB="${BENCH_DATABASE:-ecommerce_bench}"

mkdir -p "$OUT_DIR"

export MYSQL_HOST=127.0.0.1
export MYSQL_PORT=3306
export MYSQL_USER=root
export MYSQL_PASSWORD=""
export MYSQL_DATABASE="$DB"
export PORT="$PORT"
export JWT_SECRET=bench-secret
export WEBSITE_URL="$BASE_URL"
export BENCH_PRODUCTS="${BENCH_PRODUCTS:-3000}"

echo "== preparing the bench database =="
node bench/prepare-bench-db.js

wait_for_api() {
  for _ in $(seq 1 60); do
    if curl -sf -m 2 "$BASE_URL/api/health" > /dev/null; then return 0; fi
    sleep 0.5
  done
  echo "the API did not come up on $BASE_URL" >&2
  return 1
}

start_api() {
  node dist/app.js > "$OUT_DIR/app-$1.log" 2>&1 &
  API_PID=$!
  wait_for_api
}

stop_api() {
  kill "$API_PID" 2>/dev/null || true
  wait "$API_PID" 2>/dev/null || true
}

run_config() {
  local name="$1"
  local runs="$2"

  start_api "$name"

  # Warm-up: the cache has to be filled before it can be measured, and the
  # database needs its first pages in the buffer pool.
  node bench/loadtest.mjs --base-url "$BASE_URL" --concurrency "$CONCURRENCY" --duration "$WARMUP" --label "$name-warmup" > "$OUT_DIR/$name-warmup.txt"

  local stats_before=""
  if [ "$name" = "cached" ]; then
    stats_before=$(redis-cli -u "$REDIS_TARGET" info stats | grep -E '^keyspace_(hits|misses):')
  fi

  for run in $(seq 1 "$runs"); do
    node bench/loadtest.mjs --base-url "$BASE_URL" --concurrency "$CONCURRENCY" --duration "$DURATION" --label "$name-$run" --out "$OUT_DIR/$name-$run.json" > /dev/null
    echo "  $name run $run: $(jq -c '{rps: .requestsPerSecond, p50: .latencyMs.p50, p95: .latencyMs.p95, errors: .errors}' "$OUT_DIR/$name-$run.json")"
  done

  if [ "$name" = "cached" ]; then
    local stats_after
    stats_after=$(redis-cli -u "$REDIS_TARGET" info stats | grep -E '^keyspace_(hits|misses):')
    echo "  redis stats before: $stats_before"
    echo "  redis stats after:  $stats_after"

    local token
    token=$(curl -s -X POST "$BASE_URL/api/auth/login" -H 'Content-Type: application/json' \
      -d '{"email":"admin@bench.local","password":"bench-pass"}' -c "$OUT_DIR/cookies.txt" -o /dev/null -w '%{http_code}')
    echo "  admin login: $token"
    curl -s -b "$OUT_DIR/cookies.txt" "$BASE_URL/api/admin/cache/stats" > "$OUT_DIR/cache-stats.json" || true
    echo "  app cache stats: $(cat "$OUT_DIR/cache-stats.json")"
  fi

  stop_api
}

echo "== baseline: no cache =="
export CACHE_ENABLED=false
unset REDIS_URL
run_config baseline 2

echo "== cached: Redis cache-aside =="
export CACHE_ENABLED=true
export REDIS_URL="$REDIS_TARGET"
redis-cli -u "$REDIS_TARGET" flushall > /dev/null
run_config cached 2

echo
echo "== summary =="
for name in baseline cached; do
  for run in 1 2; do
    if [ -f "$OUT_DIR/$name-$run.json" ]; then
      jq -c --arg n "$name-$run" '{run: $n, rps: .requestsPerSecond, p50: .latencyMs.p50, p95: .latencyMs.p95, p99: .latencyMs.p99, errors: .errors, errorRate: .errorRate}' "$OUT_DIR/$name-$run.json"
    fi
  done
done
