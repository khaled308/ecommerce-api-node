# E-Commerce REST API

A REST API for an online store, written in TypeScript with Express and Sequelize on MySQL. It covers products, categories, reviews, carts, coupons and wishlists, with JWT authentication and an OpenAPI document that the application serves itself.

**Live demo:** [ecommerce-api-node-five.vercel.app](https://ecommerce-api-node-five.vercel.app)
**API documentation:** [/api-docs/](https://ecommerce-api-node-five.vercel.app/api-docs/)

The first request after a quiet spell can take a few seconds while the database connection opens. After that it answers in under a second.

## Stack

- TypeScript, Node.js, Express 4
- Sequelize and sequelize-typescript on MySQL 8
- Zod for request validation
- JWT in an httpOnly cookie, with role-based admin routes
- Swagger UI serving `swagger.yaml` at `/api-docs`
- Cloudinary for product images, Nodemailer for the password reset email

## Run it locally

You need Node 18 or newer and a MySQL 8 server.

```bash
git clone https://github.com/khaled308/ecommerce-api-node.git
cd ecommerce-api-node
npm install
```

The migration and seed scripts read a JSON config file, so create it from the example and fill in your database details:

```bash
cp config/config.example.json config/config.json
```

The application itself reads `.env`, so create that too and keep the credentials the same:

```
PORT=8000
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=ecommerce
JWT_SECRET=change-this
WEBSITE_URL=http://localhost:8000
```

The Cloudinary and mail settings in `.env.example` are only needed for image upload and the password reset email. The API runs without them.

Create the tables, then load the sample data:

```bash
npm run migrate
npm run seed
```

Build and start:

```bash
npm run build
node dist/app.js
```

During development, `npm run dev` runs the same app with nodemon and ts-node.

The API is now on `http://localhost:8000`. Interactive docs are at `http://localhost:8000/api-docs`, and `http://localhost:8000/api/health` answers when the process is up.

## Endpoints

The OpenAPI document covers 13 paths:

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/api/categories` | Create a category (admin) |
| GET | `/api/categories` | List categories |
| GET | `/api/categories/:id` | Read one category |
| PUT | `/api/categories/:id` | Update a category (admin) |
| DELETE | `/api/categories/:id` | Delete a category (admin) |
| POST | `/api/products` | Create a product, image included (admin, multipart) |
| GET | `/api/products` | List products with filtering, sorting and pagination |
| GET | `/api/products/:id` | Read one product |
| PUT | `/api/products/:id` | Update a product (admin) |
| DELETE | `/api/products/:id` | Delete a product (admin) |
| POST | `/api/auth/register` | Create an account |
| POST | `/api/auth/login` | Sign in and set the `access_token` cookie |
| POST | `/api/auth/create-reset-password-token` | Email a password reset link |
| POST | `/api/auth/reset-password` | Set a new password using the token |
| POST | `/api/reviews` | Review a product |
| GET | `/api/reviews/product/:id` | List the reviews of a product |
| PUT | `/api/reviews/:id` | Update a review |
| DELETE | `/api/reviews/:id` | Delete a review |
| GET | `/api/wishlist` | The signed-in user's wishlist |
| POST | `/api/wishlist` | Add a product to the wishlist |
| DELETE | `/api/wishlist/:productId` | Remove one product from the wishlist |
| DELETE | `/api/wishlist` | Clear the wishlist |
| GET | `/api/health` | Process health check |

`GET /` redirects to `/api-docs/`, so the bare host opens the documentation.

Two more modules are implemented and mounted but not yet part of the OpenAPI document:

| Method | Path | What it does |
| --- | --- | --- |
| GET, POST, DELETE | `/api/cart`, `/api/cart/:productId` | Read the cart, add a product, change a quantity, remove a product, clear it |
| GET, POST, PUT, DELETE | `/api/coupons`, `/api/coupons/:id` | Coupon management, admin only |

Authentication is a JWT stored in an httpOnly cookie. Admin routes check the role on the user record, so a normal account gets a 401 rather than a hidden button.

### Admin endpoints

Every route below requires the `access_token` cookie of a user whose `role` is `admin`. A normal account gets 401.

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/admin/analytics/summary` | Totals for users, products, reviews, carts and coupons |
| GET | `/api/admin/analytics/users?days=30` | Registrations per day |
| GET | `/api/admin/analytics/carts?days=30` | Carts created per day |
| GET | `/api/admin/analytics/top-wishlisted` | The ten products saved most often |
| GET | `/api/admin/users` | Users, filterable by `role` and `status` |
| PATCH | `/api/admin/users/:id` | Change a user's role or status |
| GET | `/api/admin/products` | Products with their stock |
| PATCH | `/api/admin/products/:id` | Change price or stock |
| GET | `/api/admin/coupons` | Coupons |
| GET | `/api/admin/reviews` | Reviews, newest first |

## Tests

The suite is integration tests with Supertest against the real Express app and a real MySQL database. It never touches the demo data: point `MYSQL_TEST_*` at a separate database and the tests create the schema themselves on every run.

```bash
MYSQL_TEST_HOST=127.0.0.1 MYSQL_TEST_PORT=3306 \
MYSQL_TEST_USER=root MYSQL_TEST_PASSWORD= \
MYSQL_TEST_DATABASE=ecommerce_test npm test
```

Result on 26 December 2026, against a remote MySQL instance: 14 tests, 14 passed, 87 seconds.

The tests assert what they are named for: that a login response carries no password hash and the stored hash is really a bcrypt hash, that a wrong password is rejected with 400, that a missing token gets 401 on the cart and on every admin route, that a non-admin session is refused by the admin routes, that a product that does not exist returns 404, that an admin price update changes the row in the database, and that the user list ships without hashes.

## What is not built yet

- **No orders and no checkout.** Carts exist, but nothing turns a cart into an order, so there is no order history, no payment and no revenue to report.
- **No CI.** The tests run locally; nothing runs them on push yet.
- **Product images need Cloudinary credentials.** Without them, creating a product with an image fails; products without an image work fine. Uploads are limited to 4 MB and to JPEG, PNG or WebP; anything else is refused with a 400 before it reaches storage. On the hosted demo the platform caps a request body at 4.5 MB, so a very large upload is refused by the host before the application sees it.
- **Password reset returns the token in the response.** No mail provider is wired up yet, so `POST /api/auth/create-reset-password-token` hands the token back in the JSON body instead of only emailing it. That means the reset flow does not prove the requester owns the inbox. With SMTP configured, the token would go out by email and never appear in a response.
