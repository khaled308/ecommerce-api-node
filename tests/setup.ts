import fs from "fs";
import path from "path";
import { Sequelize } from "sequelize";

const TEST_HOST = process.env.MYSQL_TEST_HOST || process.env.MYSQL_HOST;
const TEST_PORT = Number(process.env.MYSQL_TEST_PORT || process.env.MYSQL_PORT);
const TEST_USER = process.env.MYSQL_TEST_USER || process.env.MYSQL_USER;
const TEST_PASSWORD = process.env.MYSQL_TEST_PASSWORD || process.env.MYSQL_PASSWORD;
const TEST_DB = process.env.MYSQL_TEST_DATABASE || "ecommerce_test";

process.env.NODE_ENV = "test";
process.env.MYSQL_HOST = TEST_HOST as string;
process.env.MYSQL_PORT = String(TEST_PORT);
process.env.MYSQL_USER = TEST_USER as string;
process.env.MYSQL_PASSWORD = TEST_PASSWORD as string;
process.env.MYSQL_DATABASE = TEST_DB;
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.PAYMOB_HMAC_SECRET = process.env.PAYMOB_HMAC_SECRET || "test-hmac-secret";

const TABLES = [
  "idempotency_keys",
  "payment_events",
  "order_items",
  "orders",
  "cart_items",
  "carts",
  "wishlist_items",
  "wishlists",
  "reviews",
  "coupons",
  "products",
  "categories",
  "users",
];

// The tests run against their own database so the demo data is never touched.
// Point MYSQL_TEST_* at that database; MYSQL_* is used when they are not set.
export async function prepareDatabase(): Promise<Sequelize> {
  const { default: appDb } = await import("../src/db");
  const db = appDb as unknown as Sequelize;

  await db.authenticate();
  await dropAll(db);

  const queryInterface = db.getQueryInterface();
  const components = ["category", "product", "user", "review", "wishlist", "coupon", "cart", "order", "payment"];

  for (const component of components) {
    const dir = path.join(__dirname, "..", "src", "components", component, "database", "migrations");
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).sort()) {
      const migration = require(path.join(dir, file));
      await migration.up(queryInterface, Sequelize);
    }
  }

  return db;
}

export async function dropAll(db: Sequelize) {
  await db.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const table of TABLES) {
    await db.query(`DROP TABLE IF EXISTS \`${table}\``);
  }
  await db.query("SET FOREIGN_KEY_CHECKS = 1");
}

export async function truncateAll(db: Sequelize) {
  await db.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const table of TABLES) {
    await db.query(`TRUNCATE TABLE \`${table}\``);
  }
  await db.query("SET FOREIGN_KEY_CHECKS = 1");
}
