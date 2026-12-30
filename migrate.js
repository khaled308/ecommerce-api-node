const { execSync } = require("child_process");

const base = __dirname + "/src/components";

// Order matters: order_items references products and users, and payment_events
// references orders, so those two run last.
const modules = [
  "category",
  "product",
  "user",
  "review",
  "wishlist",
  "coupon",
  "cart",
  "order",
  "payment",
];

const migration = async () => {
  for (const migrationPath of modules.map(
    (module) => `${base}/${module}/database/migrations`
  )) {
    try {
      console.log(`Running migration: ${migrationPath}`);
      execSync(`sequelize db:migrate --migrations-path ${migrationPath}`, {
        stdio: "inherit",
      });
    } catch (error) {
      console.error(
        `Error running migration ${migrationPath}: ${error.message}`
      );
      process.exit(1);
    }
  }

  console.log("All migrations have been executed successfully.");
};

migration();
