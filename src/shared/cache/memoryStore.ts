import { CacheStore } from "./types";

interface Entry {
  value: string;
  expiresAt: number;
}

// A single-process store with the same TTL behaviour as Redis. It is what the
// tests and a local run without Redis use; it is never shared between
// instances, so it is not a production cache.
export class MemoryStore implements CacheStore {
  readonly name = "memory";

  private entries = new Map<string, Entry>();

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;

    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }

    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async incr(key: string): Promise<number> {
    const entry = this.entries.get(key);
    const current = entry && entry.expiresAt > Date.now() ? Number(entry.value) || 0 : 0;
    const next = current + 1;

    // Version keys live until they are bumped again, exactly like Redis INCR.
    this.entries.set(key, { value: String(next), expiresAt: Number.MAX_SAFE_INTEGER });
    return next;
  }

  async close(): Promise<void> {
    this.entries.clear();
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export default MemoryStore;
