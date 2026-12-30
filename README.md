# E-Commerce REST API

A REST API for an online store, written in TypeScript with Express and Sequelize on MySQL. It covers the catalogue (products, categories), the shopping flow (cart, wishlist, coupons, orders), customer accounts (JWT authentication, reviews) and an admin surface for stock, users and analytics. The API serves its own OpenAPI document, so the whole contract is browsable and executable at `/api-docs`.

**Live:** https://ecommerce-api-node-five.vercel.app/api-docs/

The first request after a quiet period can take a few seconds while the database connection opens.

## What it does

A storefront needs a backend that stays correct under real conditions: two people buying the last item, a customer double-clicking checkout on a slow connection, an admin changing a price while someone is ordering. This project is that backend, built to practise exactly those problems — transactional stock, idempotent order creation, role-based access, and a documented contract a frontend team could build against.

## Architecture

```
client
  │  HTTP + access_token cookie (JWT)
  ▼
Express app (src/server.ts)
  │  routes → controllers → services
  ▼
Sequelize models ──► MySQL 8
  │
  ├── cache layer (Redis, or in-process memory store)
  ├── mail module (SMTP, or Resend)
  ├── payment provider (Paymob adapter + signed webhook)
  └── Cloudinary (product images)
```

| Layer | Responsibility | Where |
| --- | --- | --- |
| Routes | HTTP surface, middleware per route | `src/components/*/routes` |
| Controllers | Request parsing, response shape | `src/components/*/controllers` |
| Services | Business rules, transactions, cache | `src/components/*/services` |
| Models | Sequelize models and associations | `src/components/*/models` |
| Migrations / seeders | Schema and sample data | `src/components/*/database` |
| Shared | Cache, mail, payments, uploads, pagination | `src/shared` |

Modules: `admin`, `auth`, `cart`, `category`, `coupon`, `order`, `payment`, `product`, `review`, `user`, `wishlist`.

## Stack

- TypeScript, Node.js, Express 4
- Sequelize 6 with `sequelize-typescript` on MySQL 8
- JWT in a cookie, with role-based admin routes
- OpenAPI 2.0 document (`src/swagger.yaml`, compiled to `src/swagger.json`) served through Swagger UI at `/api-docs`
- Cache-aside layer with a Redis store or an in-process memory store
- Mail through SMTP or Resend
- Paymob payment adapter with an HMAC-signed webhook
- Cloudinary for product images, or `public/uploads` served at `/uploads` when it is not configured
- Vitest + Supertest integration tests against a real MySQL database

## Run it locally

You need Node 18 or newer and a MySQL 8 server.

```bash
git clone https://github.com/khaled308/ecommerce-api-node.git
cd ecommerce-api-node
npm install
```

The migration and seed scripts read `config/config.json`; the application reads `.env`.

```bash
cp config/config.example.json config/config.json   # set host/user/password/database
```

```bash
# .env
PORT=8000
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=ecommerce
JWT_SECRET=change-this
WEBSITE_URL=http://localhost:8000
```

Create the schema, then load the sample data (two users, five categories, five products):

```bash
npm run migrate
npm run seed
```

`npm run migrate` covers category, product, user, review, wishlist, coupon and cart. The order and payment tables are migrated separately:

```bash
npx sequelize db:migrate --migrations-path src/components/order/database/migrations
npx sequelize db:migrate --migrations-path src/components/payment/database/migrations
```

Compile and start:

```bash
npx tsc
node dist/app.js
```

The API is on `http://localhost:8000`. The interactive docs are at `http://localhost:8000/api-docs/` (base path `/api`), and `http://localhost:8000/api/health` answers when the process is up.

Seeded accounts: `user1@example.com` / `123456` (role `user`) and `admin@example.com` / `123456` (role `admin`).

## API surface

The OpenAPI document covers 14 paths.

| Area | Endpoints |
| --- | --- |
| Categories | `POST /api/categories` (admin), `GET /api/categories`, `GET /api/categories/:id`, `PUT /api/categories/:id` (admin), `DELETE /api/categories/:id` (admin) |
| Products | `POST /api/products` (admin, multipart image), `GET /api/products` (filter, sort, paginate), `GET /api/products/:id`, `PUT /api/products/:id` (admin), `DELETE /api/products/:id` (admin) |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/create-reset-password-token`, `POST /api/auth/reset-password` |
| Reviews | `POST /api/reviews`, `GET /api/reviews/product/:id`, `PUT /api/reviews/:id`, `DELETE /api/reviews/:id` |
| Wishlist | `GET /api/wishlist`, `POST /api/wishlist`, `DELETE /api/wishlist/:productId`, `DELETE /api/wishlist` |
| Cart | `GET /api/cart`, `POST /api/cart`, `PUT /api/cart/:productId`, `DELETE /api/cart/:productId`, `DELETE /api/cart` |
| Coupons | `GET /api/coupons`, `POST /api/coupons`, `PUT /api/coupons/:id`, `DELETE /api/coupons/:id` (admin) |
| Orders | `POST /api/orders` with an `Idempotency-Key` header, `POST /api/orders/from-cart` (checkout), `GET /api/orders`, `GET /api/orders/:id`, `PATCH /api/orders/:id/status` (admin) |
| Payments | `POST /api/payments/orders/:id/pay`, `POST /api/payments/paymob/webhook` (HMAC verified) |
| Admin | `GET /api/admin/analytics/summary`, `/analytics/users`, `/analytics/carts`, `/analytics/top-wishlisted`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/products`, `PATCH /api/admin/products/:id`, `GET /api/admin/coupons`, `GET /api/admin/reviews` |
| Health | `GET /api/health` |

Cart, coupon, order and payment routes are implemented and mounted; of those, only `POST /api/orders/from-cart` is in the OpenAPI document so far.

### Order creation

`POST /api/orders` takes an `Idempotency-Key` header (8–255 characters of letters, digits, `.`, `-`, `_`, `:`). The order, its items and the stock decrement happen in one transaction with the product rows locked, and the response is stored against the key. A retry with the same key and the same body returns the stored response instead of creating a second order; the same key with a different body returns 409.

`POST /api/orders/from-cart` is the same flow with the lines taken from the caller's cart instead of the request body: the cart row is locked, its items become the order, stock is taken with the product rows locked, and the cart is emptied, all in one transaction. It takes the same `Idempotency-Key`. Because a successful checkout empties the cart, the key is fingerprinted on the buyer alone, so a retry replays the first order instead of answering that the cart is empty.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (8000 locally) |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Database connection |
| `JWT_SECRET` | Signing key for the access token |
| `WEBSITE_URL` | Base URL used in links sent by mail |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET` | Product image upload; without them, products with an image cannot be created |
| `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_ENCRYPTION`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | SMTP settings |
| `RESEND_API_KEY` | Send through Resend instead of SMTP |
| `PAYMOB_API_KEY`, `PAYMOB_INTEGRATION_ID`, `PAYMOB_IFRAME_ID`, `PAYMOB_HMAC_SECRET` | Paymob payment provider and webhook verification |
| `REDIS_URL`, `CACHE_STORE`, `CACHE_ENABLED`, `CACHE_TTL_PRODUCTS`, `CACHE_TTL_CATEGORIES` | Cache layer; without Redis the API reads straight from MySQL, and `CACHE_STORE=memory` keeps the cache in-process |
| `DB_POOL_MAX` | Connection pool size per process (1 suits a serverless function) |

## Tests

Integration tests with Supertest against the real Express app and a real MySQL database. They never touch the demo data: point `MYSQL_TEST_*` at a separate database and the suite builds the schema itself.

```bash
MYSQL_TEST_HOST=127.0.0.1 MYSQL_TEST_PORT=3306 \
MYSQL_TEST_USER=root MYSQL_TEST_PASSWORD= \
MYSQL_TEST_DATABASE=ecommerce_test npx vitest run
```

The suite covers authentication (no password hash in responses, bcrypt hashes stored, wrong password rejected), authorisation (401 without a token, 401 for a non-admin on admin routes), product 404s, admin price updates reaching the database, the cache layer, idempotent order creation, checkout from the cart (stock taken, cart emptied, replay, insufficient stock), the image fallback without Cloudinary, the password reset response, the mail module and the payment flow.

CI runs on every push and pull request: MySQL 8 service, install, `npm run build`, `npm test`, then a deploy to Vercel on `main`. The workflow file is `.github/workflows/ci.yml`; it expects `build` and `test` scripts in `package.json`.

## Known gaps

- No frontend: this is an API only, and checkout is an endpoint rather than a page.
- No refund path. An order can be created from a list of items or from the cart, both take the stock inside one transaction, and a payment can be started for a pending order; nothing refunds a payment.
- The reset email needs a mail provider. `POST /api/auth/create-reset-password-token` never returns the token and answers the same way whether or not the address has an account; with SMTP or Resend configured the link goes out by email, and without either the token is written to the server log only.
- Product images work without Cloudinary: without `CLOUDINARY_*` the file is written to `public/uploads` and served from `/uploads`, and a product can be created with a plain `image` URL or no image at all. Uploads are limited to 4 MB and to JPEG, PNG or WebP. A serverless host has no writable disk, so the hosted demo needs the Cloudinary keys to accept an upload, and that host caps a request body at 4.5 MB.

## What I learned

- **Correctness lives in the transaction.** The interesting bug in a shop is not "does it save" but "what happens when two requests arrive at once". Locking the product rows and decrementing stock inside the same transaction as the order is what makes the second request safe.
- **A retry is a design case, not an edge case.** Idempotency keys turned a vague worry about double orders into a table, a fingerprint and a stored response — testable, and obvious to the next reader.
- **The contract is part of the product.** Keeping the OpenAPI document next to the routes, and serving it from the app, means the docs cannot quietly drift away from what the code does.
