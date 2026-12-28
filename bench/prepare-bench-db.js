// Builds the database the load test runs against: the real migrations, then a
// catalogue big enough that a read costs something (3,000 products in 40
// categories) plus one admin account for the cache counters.
//
//   node bench/prepare-bench-db.js
//
const { Sequelize } = require("sequelize");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");

const DB_NAME = process.env.BENCH_DATABASE || "ecommerce_bench";
const PRODUCTS = Number(process.env.BENCH_PRODUCTS || 3000);
const CATEGORIES = Number(process.env.BENCH_CATEGORIES || 40);

const TABLES = ["idempotency_keys", "payment_events", "order_items", "orders", "cart_items", "carts", "wishlist_items", "wishlists", "reviews", "coupons", "products", "categories", "users"];
const COMPONENTS = ["category", "product", "user", "review", "wishlist", "coupon", "cart", "order", "payment"];

(async () => {
  const root = new Sequelize({ dialect: "mysql", host: "127.0.0.1", port: 3306, username: "root", password: "", logging: false });
  await root.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
  await root.close();

  const db = new Sequelize({ dialect: "mysql", host: "127.0.0.1", port: 3306, username: "root", password: "", database: DB_NAME, logging: false, pool: { max: 1 } });

  // The project's migrations call createTable without awaiting it, so a table
  // can be created after the file that references it. Rebuild until every table
  // is there instead of failing the whole run on that race.
  let missing = [];
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await db.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const table of TABLES) await db.query(`DROP TABLE IF EXISTS \`${table}\``);
    await db.query("SET FOREIGN_KEY_CHECKS = 1");

    const queryInterface = db.getQueryInterface();
    for (const component of COMPONENTS) {
      const dir = path.join(__dirname, "..", "src", "components", component, "database", "migrations");
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir).sort()) {
        await require(path.join(dir, file)).up(queryInterface, Sequelize);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
    const [tables] = await db.query("SHOW TABLES");
    const present = tables.map((row) => Object.values(row)[0]);
    missing = TABLES.filter((table) => !present.includes(table));
    if (missing.length === 0) break;
    console.log(`attempt ${attempt}: missing ${missing.join(", ")}, rebuilding`);
  }

  if (missing.length > 0) throw new Error(`tables missing after four attempts: ${missing.join(", ")}`);

  const categoryRows = [];
  for (let i = 0; i < CATEGORIES; i += 1) {
    categoryRows.push([`Category ${i + 1}`, new Date(), new Date()]);
  }
  await db.query("INSERT INTO categories (name, created_at, updated_at) VALUES ?", { replacements: [categoryRows] });

  const productRows = [];
  for (let i = 0; i < PRODUCTS; i += 1) {
    productRows.push([
      `Product ${i + 1}`,
      `Description for product ${i + 1}`,
      Number((10 + (i % 500) * 1.5).toFixed(2)),
      5 + (i % 50),
      "https://example.com/image.png",
      (i % CATEGORIES) + 1,
      new Date(Date.now() - i * 1000),
      new Date(),
    ]);
  }
  await db.query(
    "INSERT INTO products (name, description, price, stock, image, category_id, created_at, updated_at) VALUES ?",
    { replacements: [productRows] }
  );

  const hash = bcrypt.hashSync("bench-pass", 10);
  await db.query(
    "INSERT INTO users (name, email, password, role, status, created_at, updated_at) VALUES ('Bench Admin','admin@bench.local',?,'admin','active',NOW(),NOW())",
    { replacements: [hash] }
  );

  const [counts] = await db.query("SELECT (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM categories) AS categories");
  console.log(`bench database ${DB_NAME}: ${counts[0].products} products, ${counts[0].categories} categories`);

  await db.close();
})().catch((error) => {
  console.error("bench database failed:", error.message);
  process.exit(1);
});
