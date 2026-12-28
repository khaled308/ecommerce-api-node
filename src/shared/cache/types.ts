// The cache speaks to a tiny store interface instead of Redis directly, so the
// read-through logic is the same whether it is backed by Redis in production or
// by the in-process map used in tests and in local runs without Redis.
export interface CacheStore {
  readonly name: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
  close(): Promise<void>;
}

export type CacheNamespace = "products" | "categories";

export interface CacheStats {
  enabled: boolean;
  store: string;
  hits: number;
  misses: number;
  errors: number;
  invalidations: number;
  hitRate: number;
}
