import crypto from "crypto";
import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";

let app: any;
let db: any;

const BUYER = { email: "payer@test.local", password: "secret123" };
const HMAC_SECRET = "test-hmac-secret";

// Independent of the implementation: the fields and order are the ones Paymob
// documents for the acceptance callback, joined with no separator.
function sign(obj: any): string {
  const fields = [
    obj.amount_cents,
    obj.created_at,
    obj.currency,
    obj.error_occured,
    obj.has_parent_transaction,
    obj.id,
    obj.integration_id,
    obj.is_3d_secure,
    obj.is_auth,
    obj.is_capture,
    obj.is_refunded,
    obj.is_standalone_payment,
    obj.is_voided,
    obj.order?.id,
    obj.owner,
    obj.pending,
    obj.source_data?.pan,
    obj.source_data?.sub_type,
    obj.source_data?.type,
    obj.success,
  ];
  return crypto
    .createHmac("sha512", HMAC_SECRET)
    .update(fields.map((value) => String(value)).join(""))
    .digest("hex");
}

function callbackBody(overrides: Record<string, unknown> = {}) {
  return {
    amount_cents: 50000,
    created_at: "2026-12-26T13:00:00.000000",
    currency: "EGP",
    error_occured: false,
    has_parent_transaction: false,
    id: 900001,
    integration_id: 12345,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 777001 },
    owner: 4242,
    pending: false,
    source_data: { pan: "2346", sub_type: "MasterCard", type: "card" },
    success: true,
    ...overrides,
  };
}

async function seedFixtures() {
  await truncateAll(db);
  await db.query("INSERT INTO categories (name, created_at, updated_at) VALUES ('Phones', NOW(), NOW())");
  await db.query(
    `INSERT INTO products (name, description, price, stock, image, category_id, created_at, updated_at)
     VALUES ('Test Phone', 'A phone used by the tests', 250, 10, 'https://example.com/phone.png', 1, NOW(), NOW())`
  );
  const hash = bcrypt.hashSync(BUYER.password, 10);
  await db.query(
    `INSERT INTO users (name, email, password, role, status, created_at, updated_at)
     VALUES ('Payer', ?, ?, 'user', 'active', NOW(), NOW())`,
    { replacements: [BUYER.email, hash] }
  );
}

async function signIn() {
  const res = await request(app).post("/api/auth/login").send(BUYER);
  const cookie = res.headers["set-cookie"];
  return Array.isArray(cookie) ? cookie[0] : cookie;
}

// What the app writes when a payment is started, so the callback has a reference
// to find. The provider order id is the value its signature covers.
async function startPayment(orderId: number, providerOrderId = 777001, amountCents = 50000) {
  await db.query(
    `INSERT INTO payment_events (provider, provider_order_id, provider_transaction_id, order_id, amount_cents, status, created_at, updated_at)
     VALUES ('paymob', ?, NULL, ?, ?, 'initiated', NOW(), NOW())`,
    { replacements: [String(providerOrderId), orderId, amountCents] }
  );
}

async function createOrder(cookie: string) {
  const res = await request(app)
    .post("/api/orders")
    .set("Cookie", cookie)
    .send({ items: [{ productId: 1, quantity: 2 }] });
  return res.body;
}

beforeAll(async () => {
  db = await prepareDatabase();
  const server = await import("../src/server");
  app = server.default;
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await seedFixtures();
});

describe("paymob webhook", () => {
  it("marks the order paid when the callback signature is valid", async () => {
    const cookie = await signIn();
    const order = await createOrder(cookie);
    expect(order.total).toBe(500);
    await startPayment(order.id);

    const body = callbackBody();
    const res = await request(app)
      .post("/api/payments/paymob/webhook")
      .query({ hmac: sign(body) })
      .send({ obj: body });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("paid");

    const [orders]: any = await db.query("SELECT status FROM orders WHERE id = ?", {
      replacements: [order.id],
    });
    expect(orders[0].status).toBe("paid");
  });

  it("rejects a callback whose signature does not match and leaves the order alone", async () => {
    const cookie = await signIn();
    const order = await createOrder(cookie);
    await startPayment(order.id);

    const body = callbackBody();
    const tampered = sign(body).replace(/.$/, (c) => (c === "0" ? "1" : "0"));

    const res = await request(app)
      .post("/api/payments/paymob/webhook")
      .query({ hmac: tampered })
      .send({ obj: body });

    expect(res.status).toBe(401);

    const [orders]: any = await db.query("SELECT status FROM orders WHERE id = ?", {
      replacements: [order.id],
    });
    expect(orders[0].status).toBe("pending");
  });

  it("does not apply a replayed callback twice", async () => {
    const cookie = await signIn();
    const order = await createOrder(cookie);
    await startPayment(order.id);

    const body = callbackBody();
    const hmac = sign(body);

    const first = await request(app).post("/api/payments/paymob/webhook").query({ hmac }).send({ obj: body });
    const second = await request(app).post("/api/payments/paymob/webhook").query({ hmac }).send({ obj: body });

    expect(first.status).toBe(200);
    expect(first.body.status).toBe("paid");
    expect(second.status).toBe(200);
    expect(second.body.status).toBe("already processed");

    const [rows]: any = await db.query(
      "SELECT COUNT(*) AS total FROM payment_events WHERE provider_transaction_id = ?",
      { replacements: ["900001"] }
    );
    expect(Number(rows[0].total)).toBe(1);
  });

  it("refuses to start a payment without a session", async () => {
    const res = await request(app).post("/api/payments/orders/1/pay").send({});

    expect(res.status).toBe(401);
  });

  it("refuses a callback for an order reference it never started", async () => {
    const body = callbackBody({ order: { id: 555555 } });

    const res = await request(app)
      .post("/api/payments/paymob/webhook")
      .query({ hmac: sign(body) })
      .send({ obj: body });

    expect(res.status).toBe(404);
    expect(res.body.message).toContain("Unknown order reference");
  });

  it("refuses a callback whose amount differs from the payment that was started", async () => {
    const cookie = await signIn();
    const order = await createOrder(cookie);
    await startPayment(order.id, 777001, 100);

    const body = callbackBody();
    const res = await request(app)
      .post("/api/payments/paymob/webhook")
      .query({ hmac: sign(body) })
      .send({ obj: body });

    expect(res.status).toBe(400);
  });
});
