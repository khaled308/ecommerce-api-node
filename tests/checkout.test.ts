import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";

let app: any;
let db: any;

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
     VALUES ('Test Phone', 'A phone used by the tests', 250, 4, 'https://example.com/phone.png', 1, NOW(), NOW()),
            ('Test Case', 'A case used by the tests', 100, 10, 'https://example.com/case.png', 1, NOW(), NOW())`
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

async function addToCart(cookie: string, productId: number) {
  return request(app).post("/api/cart").set("Cookie", cookie).send({ productId });
}

function checkout(cookie: string, key?: string) {
  const req = request(app).post("/api/orders/from-cart").set("Cookie", cookie);
  if (key !== undefined) req.set("Idempotency-Key", key);

  return req.send({});
}

async function countOrders(): Promise<number> {
  const [rows]: any = await db.query("SELECT COUNT(*) AS total FROM orders");
  return Number(rows[0].total);
}

async function stockOf(productId: number): Promise<number> {
  const [rows]: any = await db.query("SELECT stock FROM products WHERE id = ?", {
    replacements: [productId],
  });
  return Number(rows[0].stock);
}

async function cartQuantities(cookie: string): Promise<Record<number, number>> {
  const res = await request(app).get("/api/cart").set("Cookie", cookie);
  const items = res.body?.cartItems || [];

  return items.reduce((all: Record<number, number>, item: any) => {
    all[Number(item.productId)] = Number(item.quantity);
    return all;
  }, {});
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

describe("checkout from the cart", () => {
  it("turns the cart into one order, takes the stock and empties the cart", async () => {
    const cookie = await signIn();

    await addToCart(cookie, 1);
    await addToCart(cookie, 1);
    await addToCart(cookie, 2);

    const res = await checkout(cookie, "cart-checkout-0001");

    expect(res.status).toBe(201);
    expect(Number(res.body.total)).toBe(600);
    expect(res.body.status).toBe("pending");

    const [items]: any = await db.query(
      "SELECT product_id, quantity, unit_price FROM order_items WHERE order_id = ? ORDER BY product_id",
      { replacements: [res.body.id] }
    );
    expect(items).toHaveLength(2);
    expect(Number(items[0].quantity)).toBe(2);
    expect(Number(items[0].unit_price)).toBe(250);
    expect(Number(items[1].quantity)).toBe(1);

    expect(await stockOf(1)).toBe(2);
    expect(await stockOf(2)).toBe(9);
    expect(await cartQuantities(cookie)).toEqual({});

    // One receipt, for the order that was actually committed.
    expect(sentOrderMails).toHaveLength(1);
    expect(sentOrderMails[0].orderId).toBe(res.body.id);
    expect(Number(sentOrderMails[0].total)).toBe(600);
  });

  it("returns the first order when the same Idempotency-Key is retried", async () => {
    const cookie = await signIn();
    await addToCart(cookie, 1);

    const first = await checkout(cookie, "cart-checkout-0002");

    // The cart is empty now, so a retry must replay instead of answering "empty".
    const second = await checkout(cookie, "cart-checkout-0002");

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(second.headers["idempotency-replayed"]).toBe("true");

    expect(await countOrders()).toBe(1);
    expect(await stockOf(1)).toBe(3);
    expect(sentOrderMails).toHaveLength(1);
  });

  it("places a new order for a different key once the cart has something in it", async () => {
    const cookie = await signIn();

    await addToCart(cookie, 1);
    const first = await checkout(cookie, "cart-checkout-0003");

    await addToCart(cookie, 2);
    const second = await checkout(cookie, "cart-checkout-0004");

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(await countOrders()).toBe(2);
  });

  it("refuses an empty cart with 400 and creates nothing", async () => {
    const cookie = await signIn();

    const res = await checkout(cookie, "cart-checkout-0005");

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("The cart is empty");
    expect(await countOrders()).toBe(0);
  });

  it("keeps the cart and the stock when there is not enough stock", async () => {
    const cookie = await signIn();

    await addToCart(cookie, 1);
    await request(app)
      .put("/api/cart/1")
      .set("Cookie", cookie)
      .send({ quantity: 99 });

    const res = await checkout(cookie, "cart-checkout-0006");

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("stock");

    expect(await countOrders()).toBe(0);
    expect(await stockOf(1)).toBe(4);
    expect(await cartQuantities(cookie)).toEqual({ 1: 99 });
  });

  it("refuses the checkout without a session", async () => {
    const res = await request(app).post("/api/orders/from-cart").send({});

    expect(res.status).toBe(401);
  });
});
