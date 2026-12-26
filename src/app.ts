import app, { handelAppError } from "./server";
import sequelize from "./db";
import config from "./config";
import transporter from "./shared/utils/mailer";

// api documentation
// Imported as JSON so the spec is compiled into dist and ships with the
// function; reading swagger.yaml at runtime broke once the file was not traced.
import swaggerDocument from "./swagger.json";

// The swagger-ui static bundle is not part of the deployed function, so the page
// loads the UI from a CDN and the spec from this app. Serving the UI from the
// package's own files left the page blank on Vercel.
app.get("/api-docs/swagger.json", (_req, res) => res.json(swaggerDocument));

app.get(["/api-docs", "/api-docs/"], (_req, res) => {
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

handelAppError();
app.listen(config.port, () => {
  console.log(`Server listening on port ${config.port}`);

  sequelize
    .authenticate()
    .then(() => {
      console.log("Connected to database");
    })
    .catch((err) => {
      console.log("Unable to connect to database");
      console.log(err);
    });

  transporter.verify(function (error, success) {
    if (error) {
      console.log(error);
    } else {
      console.log("Server is ready to take our messages");
    }
  });
});
