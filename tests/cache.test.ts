import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";
import { cacheStats, configureCache, resetCacheStats } from "../src/shared/cache";
import MemoryStore from "../src/shared/cache/memoryStore";
import RedisStore from "../src/shared/cache/redisStore";
import { CacheStore } from "../src/shared/cache/types";

let app: any;
let db: any;
let store: MemoryStore;

const ADMIN = { email: "admin@test.local", password: "secret123" };
const BUYER = { email: "buyer@test.local", password: "secret123" };

async function seedFixtures() {
  await truncateAll(db);

  await db.query("INSERT INTO categories (name, created_at, updated_at) VALUES ('Phones', NOW(), NOW())");
  await db.query(
    `INSERT INTO products (name, description, price, stock, image, category_id, created_at, updated_at)
     VALUES ('Test Phone', 'A phone used by the tests', 250, 4, 'https://example.com/phone.png', 1, NOW(), NOW())`
  );

  const hash = bcrypt.hashSync(ADMIN.password, 10);
  await db.query(
    `INSERT INTO users (name, email, password, role, status, created_at, updated_at)
     VALUES ('Admin', ?, ?, 'admin', 'active', NOW(), NOW()), ('Buyer', ?, ?, 'user', 'active', NOW(), NOW())`,
    { replacements: [ADMIN.email, hash, BUYER.email, hash] }
  );
}

async function signIn(email: string, password: string) {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  const cookie = res.headers["set-cookie"];
  return Array.isArray(cookie) ? cookie[0] : cookie;
}

beforeAll(async () => {
  db = await prepareDatabase();

  const server = await import("../src/server");
  app = server.default;
  server.handelAppError();
});

afterAll(async () => {
  configureCache(null);
  await db.close();
});

beforeEach(async () => {
  await seedFixtures();
  store = new MemoryStore();
  configureCache(store);
  resetCacheStats();
});

describe("cache aside on product reads", () => {
  it("answers the second list request from the cache", async () => {
    const first = await request(app).get("/api/products");
    const second = await request(app).get("/api/products");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);

    const stats = cacheStats();
    expect(stats.misses).toBe(1);
    expect(stats.hits).toBe(1);
    expect(stats.hitRate).toBe(0.5);
  });

  it("serves the cached body even when the row changes behind the API", async () => {
    const cached = await request(app).get("/api/products");
    expect(Number(cached.body.data[0].price)).toBe(250);

    // Written straight to MySQL, so the API never hears about it: a second
    // request that still sees 250 can only have come from the cache.
    await db.query("UPDATE products SET price = 999 WHERE id = 1");

    const stillCached = await request(app).get("/api/products");
    expect(Number(stillCached.body.data[0].price)).toBe(250);
  });

  it("drops the cached product when an admin changes it", async () => {
    await request(app).get("/api/products/1");
    const cookie = await signIn(ADMIN.email, ADMIN.password);

    const patched = await request(app)
      .patch("/api/admin/products/1")
      .set("Cookie", cookie)
      .send({ price: 199, stock: 9 });

    expect(patched.status).toBe(200);

    const after = await request(app).get("/api/products/1");
    expect(Number(after.body.price)).toBe(199);
    expect(Number(after.body.stock)).toBe(9);

    const stats = cacheStats();
    expect(stats.invalidations).toBeGreaterThan(0);
    expect(stats.misses).toBe(2);
  });

  it("drops the cached product when an order takes stock", async () => {
    const before = await request(app).get("/api/products/1");
    expect(Number(before.body.stock)).toBe(4);

    const cookie = await signIn(BUYER.email, BUYER.password);
    const order = await request(app)
      .post("/api/orders")
      .set("Cookie", cookie)
      .send({ items: [{ productId: 1, quantity: 1 }] });

    expect(order.status).toBe(201);

    const after = await request(app).get("/api/products/1");
    expect(Number(after.body.stock)).toBe(3);
  });

  it("drops the cached product when a product is deleted", async () => {
    const listed = await request(app).get("/api/products");
    expect(listed.body.data).toHaveLength(1);

    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const deleted = await request(app).delete("/api/products/1").set("Cookie", cookie);
    expect(deleted.status).toBe(200);

    const after = await request(app).get("/api/products");
    expect(after.body.data).toHaveLength(0);
  });

  it("keeps a separate entry per query string", async () => {
    await db.query(
      `INSERT INTO products (name, description, price, stock, image, category_id, created_at, updated_at)
       VALUES ('Second Phone', 'Another phone', 90, 3, 'https://example.com/two.png', 1, NOW(), NOW())`
    );

    const pageOne = await request(app).get("/api/products?page=1&limit=1&sort=price");
    const pageTwo = await request(app).get("/api/products?page=2&limit=1&sort=price");

    expect(pageOne.body.data).toHaveLength(1);
    expect(pageTwo.body.data).toHaveLength(1);
    expect(pageOne.body.data[0].id).not.toBe(pageTwo.body.data[0].id);
    expect(pageOne.body.pagination.totalResults).toBe(2);

    // Both were misses: a shared key would have returned the same page twice.
    expect(cacheStats().misses).toBe(2);
    expect(cacheStats().hits).toBe(0);
  });
});

describe("cache aside on category reads", () => {
  it("answers the second category list from the cache and drops it on a write", async () => {
    const first = await request(app).get("/api/categories");
    const second = await request(app).get("/api/categories");

    expect(first.body.data).toHaveLength(1);
    expect(second.body).toEqual(first.body);
    expect(cacheStats().hits).toBe(1);

    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const created = await request(app)
      .post("/api/categories")
      .set("Cookie", cookie)
      .send({ name: "Laptops" });

    expect(created.status).toBe(200);

    const after = await request(app).get("/api/categories");
    expect(after.body.data).toHaveLength(2);
  });

  it("drops the cached category detail when it is renamed", async () => {
    await request(app).get("/api/categories/1");

    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const renamed = await request(app)
      .put("/api/categories/1")
      .set("Cookie", cookie)
      .send({ name: "Mobiles" });

    expect(renamed.status).toBe(200);

    const after = await request(app).get("/api/categories/1");
    expect(after.body.name).toBe("Mobiles");
  });
});

describe("cache failures never reach the client", () => {
  it("serves every read from MySQL when the cache throws on every call", async () => {
    const broken: CacheStore = {
      name: "broken",
      get: async () => {
        throw new Error("cache get failed");
      },
      set: async () => {
        throw new Error("cache set failed");
      },
      del: async () => {
        throw new Error("cache del failed");
      },
      incr: async () => {
        throw new Error("cache incr failed");
      },
      close: async () => {},
    };
    configureCache(broken);
    resetCacheStats();

    const list = await request(app).get("/api/products");
    const one = await request(app).get("/api/products/1");
    const categories = await request(app).get("/api/categories");

    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(Number(list.body.data[0].price)).toBe(250);
    expect(one.status).toBe(200);
    expect(one.body.name).toBe("Test Phone");
    expect(categories.status).toBe(200);

    const stats = cacheStats();
    expect(stats.errors).toBeGreaterThan(0);
    expect(stats.hits).toBe(0);
  });

  it("serves every read from MySQL when Redis is not running", async () => {
    // Nothing listens on this port: this is the outage the API has to survive.
    const deadRedis = new RedisStore("redis://127.0.0.1:6399");
    configureCache(deadRedis);
    resetCacheStats();

    try {
      const list = await request(app).get("/api/products");
      const one = await request(app).get("/api/products/1");

      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(one.status).toBe(200);
      expect(Number(one.body.price)).toBe(250);
      expect(cacheStats().errors).toBeGreaterThan(0);
    } finally {
      configureCache(null);
      await deadRedis.close();
    }
  });

  it("keeps the TTL on the in-memory store", async () => {
    const memory = new MemoryStore();
    await memory.set("key", "value", 1);
    expect(await memory.get("key")).toBe("value");

    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(await memory.get("key")).toBeNull();
  });
});
