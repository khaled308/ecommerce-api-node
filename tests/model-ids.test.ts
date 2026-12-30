import request from "supertest";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDatabase, truncateAll } from "./setup";

let app: any;
let db: any;

vi.mock("../src/shared/mail/defaultMailer", () => ({
  default: {
    transport: { name: "recording", send: async () => {} },
    sendOrderConfirmation: async () => {},
    sendPasswordReset: async () => {},
  },
}));

const ADMIN = { email: "admin@test.local", password: "secret123" };

async function seedFixtures() {
  await truncateAll(db);

  await db.query("INSERT INTO categories (name, created_at, updated_at) VALUES ('Phones', NOW(), NOW())");

  const hash = bcrypt.hashSync(ADMIN.password, 10);
  await db.query(
    `INSERT INTO users (name, email, password, role, status, created_at, updated_at)
     VALUES ('Admin', ?, ?, 'admin', 'active', NOW(), NOW())`,
    { replacements: [ADMIN.email, hash] }
  );
}

async function signIn() {
  const res = await request(app).post("/api/auth/login").send(ADMIN);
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
  await db.close();
});

beforeEach(async () => {
  await seedFixtures();
});

// A create answers with the row it just wrote. These tests pin the id in that
// answer to the id the database actually assigned, which is what a client needs
// to follow up on the thing it created.
describe("a create response carries the saved id", () => {
  it("returns the id of the user it registered", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "New", email: "new@test.local", password: "secret123" });

    expect(res.status).toBe(200);

    const [rows]: any = await db.query("SELECT id FROM users WHERE email = 'new@test.local'");
    expect(rows[0].id).toBeDefined();
    expect(res.body.id).toBe(rows[0].id);
  });

  it("returns the id of the category it created", async () => {
    const cookie = await signIn();

    const res = await request(app)
      .post("/api/categories")
      .set("Cookie", cookie)
      .send({ name: "Laptops" });

    expect(res.status).toBe(200);

    const [rows]: any = await db.query("SELECT id FROM categories WHERE name = 'Laptops'");
    expect(rows[0].id).toBeDefined();
    expect(res.body.id).toBe(rows[0].id);
  });

  it("returns the id of the product it created", async () => {
    const cookie = await signIn();

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "Identified Product")
      .field("description", "created to check the id")
      .field("price", "10")
      .field("categoryId", "1");

    expect(res.status).toBe(200);

    const [rows]: any = await db.query(
      "SELECT id, name, stock FROM products WHERE name = 'Identified Product'"
    );
    expect(rows[0].id).toBeDefined();
    expect(res.body.id).toBe(rows[0].id);
    expect(res.body.stock).toBe(rows[0].stock);
  });
});
