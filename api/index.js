// Loaded explicitly so the bundler traces the MySQL driver that Sequelize
// resolves at runtime.
require("mysql2");

const path = require("path");
const swaggerUi = require("swagger-ui-express");
const yaml = require("yamljs");
const server = require(path.join(__dirname, "..", "dist", "server.js"));

const app = server.default;
const swaggerDocument = yaml.load(path.join(__dirname, "..", "swagger.yaml"));

app.get("/", (req, res) => res.redirect("/api-docs/"));

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
server.handelAppError();

module.exports = app;
