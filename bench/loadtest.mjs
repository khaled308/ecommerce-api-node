// A small closed-loop load generator: N concurrent workers, each sending one
// request at a time for a fixed duration, over the three read endpoints the
// cache covers. Latency is measured per request and reported as p50/p95/p99.
//
//   node bench/loadtest.mjs --base-url http://127.0.0.1:8099 --duration 15 --concurrency 20 --out /tmp/run.json
//
import http from "node:http";
import fs from "node:fs";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : process.argv[index + 1];
}

const baseUrl = new URL(arg("base-url", "http://127.0.0.1:8099"));
const durationMs = Number(arg("duration", 15)) * 1000;
const concurrency = Number(arg("concurrency", 20));
const label = arg("label", "run");
const out = arg("out", "");

const PRODUCTS = Number(process.env.BENCH_PRODUCTS || 3000);

// The mix a browsing user produces: mostly product lists, then single product
// pages, then the category menu.
const MIX = [
  { weight: 60, path: productList },
  { weight: 25, path: () => `/api/products/${1 + Math.floor(Math.random() * PRODUCTS)}` },
  { weight: 15, path: () => `/api/categories?page=1&limit=10` },
];

// 100 pages deep, with the two sort orders the storefront offers, so the cache
// holds a working set of list keys rather than a single hot entry.
function productList() {
  const page = 1 + Math.floor(Math.random() * 100);
  const sort = Math.random() < 0.3 ? `&sort=${Math.random() < 0.5 ? "-price" : "price"}` : "";
  return `/api/products?page=${page}&limit=10${sort}`;
}
const TOTAL_WEIGHT = MIX.reduce((sum, entry) => sum + entry.weight, 0);

function pickPath() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const entry of MIX) {
    roll -= entry.weight;
    if (roll <= 0) return entry.path();
  }
  return MIX[0].path();
}

const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency });

function request(path) {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    const req = http.request(
      { host: baseUrl.hostname, port: baseUrl.port, path, method: "GET", agent },
      (res) => {
        res.resume();
        res.on("end", () => {
          const ms = Number(process.hrtime.bigint() - started) / 1e6;
          resolve({ ms, status: res.statusCode });
        });
      }
    );
    req.on("error", () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      resolve({ ms, status: 0 });
    });
    req.end();
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[index].toFixed(2));
}

async function worker(deadline, latencies, statuses) {
  while (Date.now() < deadline) {
    const { ms, status } = await request(pickPath());
    latencies.push(ms);
    statuses[status] = (statuses[status] || 0) + 1;
  }
}

const latencies = [];
const statuses = {};
const startedAt = Date.now();
const deadline = startedAt + durationMs;

await Promise.all(Array.from({ length: concurrency }, () => worker(deadline, latencies, statuses)));

const elapsedSeconds = (Date.now() - startedAt) / 1000;
const sorted = [...latencies].sort((a, b) => a - b);
const errors = Object.entries(statuses)
  .filter(([status]) => status !== "200")
  .reduce((sum, [, count]) => sum + count, 0);

const summary = {
  label,
  baseUrl: baseUrl.href,
  concurrency,
  durationSeconds: Number(elapsedSeconds.toFixed(2)),
  requests: latencies.length,
  requestsPerSecond: Number((latencies.length / elapsedSeconds).toFixed(1)),
  latencyMs: {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: Number((sorted[sorted.length - 1] || 0).toFixed(2)),
  },
  statuses,
  errors,
  errorRate: Number(((errors / Math.max(latencies.length, 1)) * 100).toFixed(2)),
};

agent.destroy();

console.log(JSON.stringify(summary, null, 2));
if (out) fs.writeFileSync(out, JSON.stringify(summary, null, 2));
