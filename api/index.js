// Loaded explicitly so the bundler traces the MySQL driver that Sequelize
// resolves at runtime.
require("mysql2");

const path = require("path");
const server = require(path.join(__dirname, "..", "dist", "server.js"));

const app = server.default;

// The spec is compiled to JSON so it travels with the function. Reading
// swagger.yaml at runtime returned the path string, not the document, and the
// UI rendered empty.
const swaggerDocument = require(path.join(__dirname, "..", "dist", "swagger.json"));

app.get("/", (req, res) => res.redirect("/api-docs/"));

app.get("/api-docs/swagger.json", (req, res) => res.json(swaggerDocument));

// swagger-ui-dist's static files are not part of the deployed function, so the
// page loads the UI from a CDN and the spec from this app.
app.get(["/api-docs", "/api-docs/"], (req, res) => {
  res.type("html").send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ecommerce-api docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
    <style>body { margin: 0; background: #fafafa; }</style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
    <script>
      window.onload = function () {
        window.ui = SwaggerUIBundle({
          url: "/api-docs/swagger.json",
          dom_id: "#swagger-ui",
          presets: [SwaggerUIBundle.presets.apis],
          layout: "BaseLayout",
        });
      };
    </script>
  </body>
</html>`);
});

server.handelAppError();

module.exports = app;
