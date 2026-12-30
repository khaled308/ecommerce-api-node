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

const BUYER = { email: "buyer@test.local", password: "secret123" };

async function seedFixtures() {
  await truncateAll(db);

  const hash = bcrypt.hashSync(BUYER.password, 10);
  await db.query(
    `INSERT INTO users (name, email, password, role, status, created_at, updated_at)
     VALUES ('Buyer', ?, ?, 'user', 'active', NOW(), NOW())`,
    { replacements: [BUYER.email, hash] }
  );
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

describe("password reset request", () => {
  it("never puts the reset token in the response", async () => {
    const res = await request(app)
      .post("/api/auth/create-reset-password-token")
      .send({ email: BUYER.email });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["message"]);
    expect(JSON.stringify(res.body)).not.toMatch(/[0-9a-f]{32}/);

    // The token still exists, on the user row, where only the mail can carry it.
    const [rows]: any = await db.query(
      "SELECT `resetPasswordToken` FROM users WHERE email = ?",
      { replacements: [BUYER.email] }
    );
    expect(rows[0].resetPasswordToken).toHaveLength(64);
  });

  it("answers the same way for an address that has no account", async () => {
    const known = await request(app)
      .post("/api/auth/create-reset-password-token")
      .send({ email: BUYER.email });

    const unknown = await request(app)
      .post("/api/auth/create-reset-password-token")
      .send({ email: "nobody@test.local" });

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });

  it("still resets the password with a token that was issued", async () => {
    await request(app)
      .post("/api/auth/create-reset-password-token")
      .send({ email: BUYER.email });

    const [rows]: any = await db.query(
      "SELECT `resetPasswordToken` FROM users WHERE email = ?",
      { replacements: [BUYER.email] }
    );

    const res = await request(app)
      .post("/api/auth/reset-password")
      .send({ token: rows[0].resetPasswordToken, password: "new-secret-123" });

    expect(res.status).toBe(200);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: BUYER.email, password: "new-secret-123" });

    expect(login.status).toBe(200);
  });
});
