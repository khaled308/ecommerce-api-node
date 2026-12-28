# Cache benchmark results

The numbers the cache claim rests on. `bench/run.sh` produces them: it builds the
bench database, starts the API, and runs the same read mix twice, once with
`CACHE_ENABLED=false` and once with Redis in front of the reads. `bench/README.md`
describes the method.

**These are local measurements, not production numbers.** Everything ran on one
2 vCPU / 2 GB machine: MySQL 8.0.40, Redis 7.2.5, the API (Node 22.24) and the load
generator all on the same box. 3,000 products in 40 categories, 20 concurrent
clients, 10 s per run after a 5 s warm-up, two runs per configuration.

Mix: 60 % product lists (100 pages deep, with and without a price sort), 25 % single
product pages, 15 % category list.

| Pool | Configuration | Throughput | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| 1 (default) | no cache | 542 req/s | 36.0 ms | 48.5 ms | 56.0 ms | 0 |
| 1 (default) | no cache | 559 req/s | 34.9 ms | 46.7 ms | 57.3 ms | 0 |
| 1 (default) | cache | 5,706 req/s | 2.87 ms | 6.23 ms | 15.5 ms | 0 |
| 1 (default) | cache | 6,319 req/s | 2.67 ms | 4.63 ms | 14.6 ms | 0 |
| 10 | no cache | 780 req/s | 25.2 ms | 35.0 ms | 43.2 ms | 0 |
| 10 | no cache | 831 req/s | 23.4 ms | 33.4 ms | 40.9 ms | 0 |
| 10 | cache | 5,901 req/s | 2.80 ms | 5.99 ms | 15.3 ms | 0 |
| 10 | cache | 6,429 req/s | 2.71 ms | 3.95 ms | 14.6 ms | 0 |

Headline, on the pool the deployed function uses (one connection):
p95 **47 ms → 5 ms**, throughput **~550 → ~6,000 req/s**.

- Cache hit rate over the measured runs: **97.5 %** (130,640 hits, 3,331 misses,
  read from `GET /api/admin/cache/stats`).
- MySQL queries per HTTP request: **1.75 without the cache, 0.014 with it**
  (14,573 queries for 8,317 requests, then 831 queries for 59,473 requests,
  measured from `SHOW GLOBAL STATUS LIKE 'Questions'` around a 10 s run).

## What these numbers do not say

- The cached runs saturated the test machine: at ~6,000 req/s the generator and the
  API share the same two cores, so the cached figures are a floor set by the box,
  not a ceiling of the API.
- The hit rate is high because the working set is small and hot: 3,000 product ids
  and about 300 list keys, hammered by 20 clients for 10 s. A longer run with more
  varied pages would move it. The miss path is the same MySQL read the API did
  before, plus a fill.
- The baseline is the API as it is configured today, including its single-connection
  pool. The ten-connection rows are there so the cache's gain is not confused with
  "the pool was the problem".
- Nothing here is a claim about another machine or a larger catalogue.

## Reproduce

```bash
npm run build
bench/run.sh                     # 20 clients, 10 s runs, 5 s warm-up
DB_POOL_MAX=10 bench/run.sh      # the same with a ten-connection pool
```
