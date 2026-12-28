import Redis from "ioredis";
import { CacheStore } from "./types";

// Redis-backed store.
//
// Two options do the work of keeping an outage harmless:
//   - enableOfflineQueue: false makes every command fail immediately while the
//     connection is down instead of queueing it until Redis comes back, so a
//     dead cache never turns into a slow API.
//   - maxRetriesPerRequest: 1 bounds a single command to one attempt.
// The client keeps reconnecting in the background with a capped backoff, so the
// cache comes back by itself once Redis does.
export class RedisStore implements CacheStore {
  readonly name = "redis";

  private client: Redis;
  private loggedOutage = false;

  constructor(url: string) {
    this.client = new Redis(url, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      retryStrategy: (attempt) => Math.min(attempt * 200, 3000),
    });

    // ioredis emits "error" on every failed reconnect; without a listener Node
    // would treat that as an unhandled error and crash the process.
    this.client.on("error", (error: Error) => {
      if (!this.loggedOutage) {
        console.error(`cache: redis unavailable (${error.message}); serving from the database`);
        this.loggedOutage = true;
      }
    });

    this.client.on("ready", () => {
      if (this.loggedOutage) {
        console.log("cache: redis is back; reads are cached again");
        this.loggedOutage = false;
      }
    });
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, "EX", ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async incr(key: string): Promise<number> {
    return this.client.incr(key);
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

export default RedisStore;
