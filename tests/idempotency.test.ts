import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";

let app: any;
let db: any;

// The receipt is recorded instead of sent, so the tests can prove a replayed
// request does not email the buyer twice.
const { sentOrderMails } = vi.hoisted(() => ({ sentOrderMails: [] as any[] }));

vi.mock("../src/shared/mail/defaultMailer", () => ({
  default: {
    transport: { name: "recording", send: async () => {} },
    sendOrderConfirmation: async (to: string, data: any) => {
      sentOrderMails.push({ to, ...data });
    },
    sendPasswordReset: async () => {},
  },
}));

const BUYER = { email: "buyer@test.local", password: "secret123" };

async function seedFixtures() {
  await truncateAll(db);

  await db.query("INSERT INTO categories (name, created_at, updated_at) VALUES ('Phones', NOW(), NOW())");
  await db.query(
    `INSERT INTO products (name, description, price, stock, image, category_id, created_at, updated_at)
     VALUES ('Test Phone', 'A phone used by the tests', 250, 4, 'https://example.com/phone.png', 1, NOW(), NOW())`
  );

  const hash = bcrypt.hashSync(BUYER.password, 10);
  await db.query(
    `INSERT INTO users (name, email, password, role, status, created_at, updated_at)
     VALUES ('Buyer', ?, ?, 'user', 'active', NOW(), NOW())`,
    { replacements: [BUYER.email, hash] }
  );
}

async function signIn() {
  const res = await request(app).post("/api/auth/login").send(BUYER);
  const cookie = res.headers["set-cookie"];
  return Array.isArray(cookie) ? cookie[0] : cookie;
}

function place(cookie: string, key: string | undefined, body: any = { items: [{ productId: 1, quantity: 2 }] }) {
  const req = request(app).post("/api/orders").set("Cookie", cookie);
  if (key !== undefined) req.set("Idempotency-Key", key);

  return req.send(body);
}

async function countOrders(): Promise<number> {
  const [rows]: any = await db.query("SELECT COUNT(*) AS total FROM orders");
  return Number(rows[0].total);
}

async function stockOf(productId = 1): Promise<number> {
  const [rows]: any = await db.query("SELECT stock FROM products WHERE id = ?", {
    replacements: [productId],
  });
  return Number(rows[0].stock);
}

beforeAll(async () => {
  db = await prepareDatabase();

  const server = await import("../src/server");
  app = server.default;
  server.handelAppError();
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await seedFixtures();
  sentOrderMails.length = 0;
});

describe("idempotent order creation", () => {
  it("creates one order when the same key is retried and returns the same body", async () => {
    const cookie = await signIn();
    const key = "order-retry-0001";

    const first = await place(cookie, key);
    const second = await place(cookie, key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(second.headers["idempotency-replayed"]).toBe("true");
    expect(first.headers["idempotency-replayed"]).toBeUndefined();

    expect(await countOrders()).toBe(1);
    expect(await stockOf()).toBe(2);
    expect(sentOrderMails).toHaveLength(1);
  });

  it("creates a second order when the key is different", async () => {
    const cookie = await signIn();

    const first = await place(cookie, "order-retry-0002");
    const second = await place(cookie, "order-retry-0003");

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(await countOrders()).toBe(2);
    expect(await stockOf()).toBe(0);
  });

  it("refuses the same key with a different body instead of replaying the first order", async () => {
    const cookie = await signIn();
    const key = "order-retry-0004";

    const first = await place(cookie, key);
    expect(first.status).toBe(201);

    const changed = await place(cookie, key, { items: [{ productId: 1, quantity: 1 }] });

    expect(changed.status).toBe(422);
    expect(changed.body.message).toContain("different request");
    expect(await countOrders()).toBe(1);
    expect(await stockOf()).toBe(2);
  });

  it("lets only one order through when the same key arrives twice at once", async () => {
    const cookie = await signIn();
    const key = "order-retry-0005";

    const [first, second] = await Promise.all([place(cookie, key), place(cookie, key)]);

    // Both answers describe the same order: one of them created it, the other
    // waited for that response instead of racing it.
    expect([first.status, second.status].sort()).toEqual([201, 201]);
    expect(second.body.id).toBe(first.body.id);

    expect(await countOrders()).toBe(1);
    expect(await stockOf()).toBe(2);
    expect(sentOrderMails).toHaveLength(1);
  });

  it("hands the key back after a failed request so the retry can succeed", async () => {
    const cookie = await signIn();
    const key = "order-retry-0006";

    const tooMany = await place(cookie, key, { items: [{ productId: 1, quantity: 99 }] });
    expect(tooMany.status).toBe(400);
    expect(await countOrders()).toBe(0);

    // Stock arrives; the same key must now be able to place the order.
    await db.query("UPDATE products SET stock = 4 WHERE id = 1");

    const retry = await place(cookie, key, { items: [{ productId: 1, quantity: 2 }] });
    expect(retry.status).toBe(201);
    expect(await countOrders()).toBe(1);
  });

  it("does not deduplicate requests that carry no key", async () => {
    const cookie = await signIn();

    const first = await place(cookie, undefined);
    const second = await place(cookie, undefined);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(await countOrders()).toBe(2);
  });

  it("rejects a key that is too short to be safe", async () => {
    const cookie = await signIn();

    const res = await place(cookie, "short");

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("Idempotency-Key");
    expect(await countOrders()).toBe(0);
  });
});
