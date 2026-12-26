import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";

let app: any;
let db: any;

// The order flow sends a receipt through the mail module. Recording what it was
// asked to send proves the app chose the right message; nothing leaves the process.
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

const ADMIN = { email: "admin@test.local", password: "secret123" };
const BUYER = { email: "buyer@test.local", password: "secret123" };

// Fixtures go in with plain SQL and the assertions read the API, so a test can
// never pass because two copies of the same model agree with each other.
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

beforeEach(async () => {
  await seedFixtures();
});

afterAll(async () => {
  await db.close();
});

describe("auth", () => {
  it("registers a user and never returns the password hash", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "New", email: "new@test.local", password: "secret123" });

    expect(res.status).toBe(200);
    expect(res.body.email).toBe("new@test.local");
    expect(res.body.password).toBeUndefined();

    const [rows]: any = await db.query("SELECT password FROM users WHERE email = 'new@test.local'");
    expect(rows[0].password).not.toBe("secret123");
    expect(rows[0].password.startsWith("$2")).toBe(true);
  });

  it("signs a user in and sets an access_token cookie without leaking the hash", async () => {
    const res = await request(app).post("/api/auth/login").send(BUYER);

    expect(res.status).toBe(200);
    expect(res.body.email).toBe(BUYER.email);
    expect(res.body.password).toBeUndefined();
    expect(String(res.headers["set-cookie"])).toContain("access_token=");
  });

  it("rejects a wrong password", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: BUYER.email, password: "wrong-password" });

    expect(res.status).toBe(400);
    expect(res.body.message).toBeDefined();
  });
});

describe("products", () => {
  it("lists the products that exist", async () => {
    const res = await request(app).get("/api/products");

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("Test Phone");
  });

  it("returns one product by id", async () => {
    const res = await request(app).get("/api/products/1");

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
    expect(Number(res.body.price)).toBe(250);
  });

  it("answers 404 for a product that does not exist", async () => {
    const res = await request(app).get("/api/products/999999");

    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Product not found");
  });

  it("refuses an image larger than 4 MB", async () => {
    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const big = Buffer.alloc(6 * 1024 * 1024, 1);

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "Big")
      .field("description", "too large")
      .field("price", "10")
      .field("categoryId", "1")
      .attach("image", big, "big.png");

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("4 MB");
  });

  it("refuses a file that is not an image", async () => {
    const cookie = await signIn(ADMIN.email, ADMIN.password);

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "Script")
      .field("description", "not an image")
      .field("price", "10")
      .field("categoryId", "1")
      .attach("image", Buffer.from("#!/bin/sh\necho hi"), "payload.sh");

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("JPEG");
  });

  it("refuses to create a product without an admin session", async () => {
    const res = await request(app)
      .post("/api/products")
      .send({ name: "Nope", description: "no", price: 1, categoryId: 1 });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Unauthorized");
  });
});

describe("protected routes", () => {
  it("refuses the cart without a token", async () => {
    const res = await request(app).get("/api/cart");

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Unauthorized");
  });

  it("serves the cart to a signed-in user", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);
    const res = await request(app).get("/api/cart").set("Cookie", cookie);

    expect(res.status).toBe(200);
  });
});

describe("admin", () => {
  it("refuses admin analytics without a session", async () => {
    const res = await request(app).get("/api/admin/analytics/summary");

    expect(res.status).toBe(401);
  });

  it("refuses admin analytics to a non-admin session", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);
    const res = await request(app).get("/api/admin/analytics/summary").set("Cookie", cookie);

    expect(res.status).toBe(401);
  });

  it("reports counts to an admin session", async () => {
    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const res = await request(app).get("/api/admin/analytics/summary").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body.products).toBe(1);
    expect(res.body.users).toBe(2);
  });

  it("updates a product price and stock as admin", async () => {
    const cookie = await signIn(ADMIN.email, ADMIN.password);

    const res = await request(app)
      .patch("/api/admin/products/1")
      .set("Cookie", cookie)
      .send({ price: 199, stock: 9 });

    expect(res.status).toBe(200);
    expect(Number(res.body.price)).toBe(199);

    const [rows]: any = await db.query("SELECT price, stock FROM products WHERE id = 1");
    expect(Number(rows[0].price)).toBe(199);
    expect(Number(rows[0].stock)).toBe(9);
  });

  it("lists users without a password hash", async () => {
    const cookie = await signIn(ADMIN.email, ADMIN.password);
    const res = await request(app).get("/api/admin/users").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(2);
    expect(res.body.data[0].password).toBeUndefined();
  });
});

describe("orders", () => {
  it("creates an order with a server-computed total and decrements stock", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);

    const res = await request(app)
      .post("/api/orders")
      .set("Cookie", cookie)
      .send({ items: [{ productId: 1, quantity: 2 }], total: 1 });

    expect(res.status).toBe(201);
    expect(Number(res.body.total)).toBe(500);

    const [products]: any = await db.query("SELECT stock FROM products WHERE id = 1");
    expect(Number(products[0].stock)).toBe(2);

    const [items]: any = await db.query("SELECT quantity, unit_price FROM order_items WHERE order_id = ?", {
      replacements: [res.body.id],
    });
    expect(items).toHaveLength(1);
    expect(Number(items[0].quantity)).toBe(2);
    expect(Number(items[0].unit_price)).toBe(250);
  });

  it("emails the buyer a confirmation for the order that was committed", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);
    sentOrderMails.length = 0;

    const res = await request(app)
      .post("/api/orders")
      .set("Cookie", cookie)
      .send({ items: [{ productId: 1, quantity: 2 }] });

    expect(res.status).toBe(201);
    expect(sentOrderMails).toHaveLength(1);
    expect(sentOrderMails[0].to).toBe(BUYER.email);
    expect(sentOrderMails[0].orderId).toBe(res.body.id);
    expect(Number(sentOrderMails[0].total)).toBe(500);
    expect(sentOrderMails[0].lines).toEqual([{ name: "Test Phone", quantity: 2, price: 250 }]);
  });

  it("refuses an order for more units than exist and creates nothing", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);

    const res = await request(app)
      .post("/api/orders")
      .set("Cookie", cookie)
      .send({ items: [{ productId: 1, quantity: 99 }] });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("stock");

    const [orders]: any = await db.query("SELECT COUNT(*) AS total FROM orders");
    expect(Number(orders[0].total)).toBe(0);

    const [products]: any = await db.query("SELECT stock FROM products WHERE id = 1");
    expect(Number(products[0].stock)).toBe(4);
  });

  it("lets only one of two simultaneous buyers take the last unit", async () => {
    await db.query("UPDATE products SET stock = 1 WHERE id = 1");
    const cookie = await signIn(BUYER.email, BUYER.password);

    const place = () =>
      request(app)
        .post("/api/orders")
        .set("Cookie", cookie)
        .send({ items: [{ productId: 1, quantity: 1 }] });

    const [first, second] = await Promise.all([place(), place()]);
    const statuses = [first.status, second.status].sort();

    expect(statuses).toEqual([201, 400]);

    const [products]: any = await db.query("SELECT stock FROM products WHERE id = 1");
    expect(Number(products[0].stock)).toBe(0);

    const [orders]: any = await db.query("SELECT COUNT(*) AS total FROM orders");
    expect(Number(orders[0].total)).toBe(1);
  });

  it("refuses an order without a session", async () => {
    const res = await request(app)
      .post("/api/orders")
      .send({ items: [{ productId: 1, quantity: 1 }] });

    expect(res.status).toBe(401);
  });

  it("rejects an order line with a zero quantity", async () => {
    const cookie = await signIn(BUYER.email, BUYER.password);
    const res = await request(app)
      .post("/api/orders")
      .set("Cookie", cookie)
      .send({ items: [{ productId: 1, quantity: 0 }] });

    expect(res.status).toBe(400);
  });

  it("moves an order through a valid transition and refuses an invalid one", async () => {
    const buyerCookie = await signIn(BUYER.email, BUYER.password);
    const created = await request(app)
      .post("/api/orders")
      .set("Cookie", buyerCookie)
      .send({ items: [{ productId: 1, quantity: 1 }] });

    const adminCookie = await signIn(ADMIN.email, ADMIN.password);

    const paid = await request(app)
      .patch(`/api/orders/${created.body.id}/status`)
      .set("Cookie", adminCookie)
      .send({ status: "paid" });

    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe("paid");

    const backwards = await request(app)
      .patch(`/api/orders/${created.body.id}/status`)
      .set("Cookie", adminCookie)
      .send({ status: "pending" });

    expect(backwards.status).toBe(400);
  });

  it("shows a buyer only their own orders", async () => {
    const buyerCookie = await signIn(BUYER.email, BUYER.password);
    const adminCookie = await signIn(ADMIN.email, ADMIN.password);

    await request(app)
      .post("/api/orders")
      .set("Cookie", buyerCookie)
      .send({ items: [{ productId: 1, quantity: 1 }] });

    const asBuyer = await request(app).get("/api/orders").set("Cookie", buyerCookie);
    const asAdmin = await request(app).get("/api/orders").set("Cookie", adminCookie);

    expect(asBuyer.body.data).toHaveLength(1);
    expect(asAdmin.body.data).toHaveLength(0);
  });
});
