import crypto from "crypto";
import config from "../../config";
import MemoryStore from "./memoryStore";
import RedisStore from "./redisStore";
import { CacheNamespace, CacheStats, CacheStore } from "./types";

// Cache-aside for the read endpoints, with a version namespace per entity type.
//
// Keys look like  <prefix>:<namespace>:v<version>:<what>
// A write does not hunt for keys to delete: it increments
// <prefix>:version:<namespace>, which makes every key built on the old version
// unreachable in one round trip. That also closes the classic stale-repopulation
// race - a read that loaded the old version and is about to fill the cache when
// the write lands stores its value under a version nobody reads any more.
//
// Old entries are not deleted; they simply expire on their TTL.

const PREFIX = process.env.CACHE_PREFIX || "ecom:cache:v1";

const TTL_SECONDS: Record<CacheNamespace, number> = {
  products: config.cacheTtlProducts,
  categories: config.cacheTtlCategories,
};

const counters = { hits: 0, misses: 0, errors: 0, invalidations: 0 };

// undefined means "not resolved yet": the store is picked on first use so the
// environment is already read, and tests can inject their own store.
let store: CacheStore | null | undefined;

function resolveStore(): CacheStore | null {
  if (store !== undefined) return store;

  if (!config.cacheEnabled) {
    store = null;
  } else if (config.redisUrl) {
    store = new RedisStore(config.redisUrl);
  } else if (config.cacheStore === "memory") {
    store = new MemoryStore();
  } else {
    store = null;
  }

  if (store) {
    console.log(`cache: ${store.name} store enabled (prefix ${PREFIX})`);
  } else {
    console.log("cache: disabled, every read goes to the database");
  }

  return store;
}

function versionKey(namespace: CacheNamespace): string {
  return `${PREFIX}:version:${namespace}`;
}

async function currentVersion(target: CacheStore, namespace: CacheNamespace): Promise<string> {
  const version = await target.get(versionKey(namespace));
  if (version !== null) return version;

  // Nothing cached yet: INCR creates the key at 1.
  return String(await target.incr(versionKey(namespace)));
}

function dataKey(namespace: CacheNamespace, version: string, parts: string[]): string {
  return `${PREFIX}:${namespace}:v${version}:${parts.join(":")}`;
}

// The query string is part of the key, so /products?page=2 and /products?page=3
// can never share an entry. Keys are sorted and hashed to keep them short and
// stable whatever order the client sent the parameters in.
export function queryKey(query: Record<string, unknown>): string {
  const pairs = Object.keys(query)
    .sort()
    .map((key) => [key, query[key]]);

  return crypto.createHash("sha1").update(JSON.stringify(pairs)).digest("hex");
}

export async function cacheAside<T>(
  namespace: CacheNamespace,
  parts: string[],
  loader: () => Promise<T>
): Promise<T> {
  const target = resolveStore();
  if (!target) return loader();

  let key: string;
  try {
    key = dataKey(namespace, await currentVersion(target, namespace), parts);
  } catch {
    counters.errors += 1;
    return loader();
  }

  try {
    const cached = await target.get(key);
    if (cached !== null) {
      counters.hits += 1;
      return JSON.parse(cached) as T;
    }
  } catch {
    // A failed read is a miss, never an error for the caller.
    counters.errors += 1;
  }

  counters.misses += 1;
  const value = await loader();

  // Nothing to cache for a missing row (a 404 stays a database lookup).
  if (value !== null && value !== undefined) {
    try {
      await target.set(key, JSON.stringify(value), TTL_SECONDS[namespace]);
    } catch {
      counters.errors += 1;
    }
  }

  return value;
}

// Called after a write commits. It never throws: an unreachable cache means the
// next read repopulates from the database, and the TTL bounds the staleness.
export async function invalidate(namespace: CacheNamespace): Promise<void> {
  const target = resolveStore();
  if (!target) return;

  try {
    await target.incr(versionKey(namespace));
    counters.invalidations += 1;
  } catch {
    counters.errors += 1;
  }
}

export function cacheStats(): CacheStats {
  const target = resolveStore();
  const lookups = counters.hits + counters.misses;

  return {
    enabled: Boolean(target),
    store: target ? target.name : "none",
    hits: counters.hits,
    misses: counters.misses,
    errors: counters.errors,
    invalidations: counters.invalidations,
    hitRate: lookups === 0 ? 0 : Number((counters.hits / lookups).toFixed(4)),
  };
}

export function resetCacheStats(): void {
  counters.hits = 0;
  counters.misses = 0;
  counters.errors = 0;
  counters.invalidations = 0;
}

// Tests and scripts swap the store here; the application resolves it from the
// environment on first use.
export function configureCache(next: CacheStore | null): void {
  store = next;
}

export async function closeCache(): Promise<void> {
  const target = store;
  store = undefined;
  if (target) await target.close();
}
