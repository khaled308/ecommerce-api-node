import fs from "fs";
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

describe("product images without Cloudinary", () => {
  it("creates a product with no image at all", async () => {
    const cookie = await signIn();

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "No Image")
      .field("description", "created without a picture")
      .field("price", "10")
      .field("categoryId", "1");

    expect(res.status).toBe(200);
    expect(res.body.id).toBeDefined();
    expect(res.body.name).toBe("No Image");
  });

  it("accepts a plain image URL in the body", async () => {
    const cookie = await signIn();

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "Linked Image")
      .field("description", "image by url")
      .field("price", "10")
      .field("categoryId", "1")
      .field("image", "https://cdn.example.com/phone.png");

    expect(res.status).toBe(200);
    expect(res.body.image).toBe("https://cdn.example.com/phone.png");
  });

  it("keeps an uploaded file locally and serves it from /uploads", async () => {
    const cookie = await signIn();
    // A one pixel PNG is enough: the upload path only cares about the bytes.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    const res = await request(app)
      .post("/api/products")
      .set("Cookie", cookie)
      .field("name", "Local Image")
      .field("description", "uploaded with no cloudinary keys")
      .field("price", "10")
      .field("categoryId", "1")
      .attach("image", png, "pixel.png");

    expect(res.status).toBe(200);
    expect(String(res.body.image).startsWith("/uploads/")).toBe(true);

    const served = await request(app).get(res.body.image);
    expect(served.status).toBe(200);

    const stored = `${__dirname}/../public${res.body.image}`;
    if (fs.existsSync(stored)) fs.rmSync(stored);
  });
});
