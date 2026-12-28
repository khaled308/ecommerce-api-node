# Load test: reads with and without the cache

The numbers on this page come from running the same endpoints against the same database twice: once with the cache off (`CACHE_ENABLED=false`, the behaviour before this branch) and once with Redis in front of the reads.

## Run it

```bash
npm run build
bench/run.sh                       # 20 clients, 10 s runs, 5 s warm-up
DB_POOL_MAX=10 bench/run.sh        # same thing with a ten-connection pool
```

`bench/prepare-bench-db.js` builds `ecommerce_bench` with the real migrations and a catalogue of 3,000 products in 40 categories. The load generator (`bench/loadtest.mjs`) is a closed loop of 20 workers over the mix a browsing user produces: 60 % product lists (100 pages deep, with and without a price sort), 25 % single product pages, 15 % the category list. Latency is measured per request, and p50/p95/p99 come from the sorted sample. Each configuration gets a 5 s warm-up first, so the cache is populated and MySQL's buffer pool is warm before anything is measured.

## Environment

- 2 vCPU, 2 GB RAM, one machine: MySQL 8.0.40, Redis 7.2.5, the API (Node 22.24, built with `npm run build`) and the load generator all on the same box
- MySQL and Redis on localhost, no network in the path
- 3,000 products, 40 categories
- 20 concurrent clients, 10 s per run, two runs per configuration

## Results

Default pool of one connection (what the deployed serverless function uses):

| Run | Throughput | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- |
| no cache | 542 req/s | 36.0 ms | 48.5 ms | 56.0 ms | 0 |
| no cache | 559 req/s | 34.9 ms | 46.7 ms | 57.3 ms | 0 |
| cache | 5,706 req/s | 2.87 ms | 6.23 ms | 15.5 ms | 0 |
| cache | 6,319 req/s | 2.67 ms | 4.63 ms | 14.6 ms | 0 |

With a ten-connection pool, so the database is no longer the only bottleneck:

| Run | Throughput | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- |
| no cache | 780 req/s | 25.2 ms | 35.0 ms | 43.2 ms | 0 |
| no cache | 831 req/s | 23.4 ms | 33.4 ms | 40.9 ms | 0 |
| cache | 5,901 req/s | 2.80 ms | 5.99 ms | 15.3 ms | 0 |
| cache | 6,429 req/s | 2.71 ms | 3.95 ms | 14.6 ms | 0 |

Cache hit rate over the measured runs: **97.5 %** (130,640 hits against 3,331 misses, from `GET /api/admin/cache/stats`). MySQL queries per HTTP request, measured from `SHOW GLOBAL STATUS LIKE 'Questions'` around a 10 s run: **1.75 without the cache, 0.014 with it** (14,573 queries for 8,317 requests, then 831 queries for 59,473 requests).

## What the numbers do and do not say

- The cached configuration saturated the machine. At ~6,000 req/s the load generator and the API share the same two cores, so the cached figures are a floor set by the test box, not a ceiling of the API.
- The hit rate is high because the working set is small: 3,000 product ids and about 300 list keys, hit repeatedly by 20 clients for 10 s. A longer run with more varied pages would move it, and the miss path (one MySQL read, then a fill) is the same work the API did before.
- The baseline is the API as it is configured today, including its single-connection pool. The ten-connection table is there so the cache's gain is not confused with "the pool was the problem".
- Nothing here is a claim about a different machine or a different catalogue size.
