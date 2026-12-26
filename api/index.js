// Loaded explicitly so the bundler traces the MySQL driver that Sequelize
// resolves at runtime.
require("mysql2");

const path = require("path");
const swaggerUi = require("swagger-ui-express");
const yaml = require("yamljs");
const server = require(path.join(__dirname, "..", "dist", "server.js"));

const app = server.default;
const swaggerDocument = yaml.load(path.join(__dirname, "..", "swagger.yaml"));

app.get("/", (req, res) => {
  return res.json({
    name: "e-commerce-api",
    version: "1.0.0",
    documentation: "/api-docs/",
    health: "/api/health",
    endpoints: {
      products: "/api/products",
      categories: "/api/categories",
      reviews: "/api/reviews/product/:id",
      auth: "/api/auth/login",
    },
  });
});

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
server.handelAppError();

module.exports = app;
