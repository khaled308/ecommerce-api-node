import { Request, Response } from "express";
import orderService, { OrderLine } from "../services/orderService";
import idempotencyService, { StoredResponse } from "../services/idempotencyService";
import User from "../../user/models/User";
import defaultMailer from "../../../shared/mail/defaultMailer";

const IDEMPOTENCY_HEADER = "Idempotency-Key";
// 8 characters is short enough to type by hand and long enough that a client
// generating keys at random will not collide; anything longer is truncated by
// the column anyway.
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,255}$/;

// Sending the receipt is a courtesy after the money-side work is committed:
// a mail failure is logged and never rolls the order back.
async function sendConfirmation(
  userId: number,
  order: any,
  lines: { name: string; quantity: number; price: number }[]
) {
  try {
    const user = await User.findByPk(userId);
    if (!user) return;
    const email = String(user.get("email") || "");
    if (!email) return;

    await defaultMailer.sendOrderConfirmation(email, {
      orderId: Number(order.get("id")),
      customerName: String(user.get("name") || "there"),
      total: Number(order.get("total")),
      lines,
    });
  } catch (error) {
    console.error("order confirmation mail failed:", (error as Error).message);
  }
}

class OrderController {
  async create(req: Request, res: Response) {
    const userId = Number((req.body as any).userId);
    const items = (req.body as any).items;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "An order needs at least one item" });
    }

    const lines: OrderLine[] = [];
    for (const item of items) {
      const productId = Number(item.productId);
      const quantity = Number(item.quantity);

      if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ message: "Each item needs a valid productId" });
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return res.status(400).json({ message: "Each item needs a quantity of at least 1" });
      }

      lines.push({ productId, quantity });
    }

    return idempotent(
      req,
      res,
      idempotencyService.fingerprint(userId, lines),
      () => placeOrder(userId, lines)
    );
  }

  // Checkout: everything in the caller's cart becomes one order and the cart is
  // emptied. The lines are read from the cart inside the transaction, so the
  // request body carries nothing to trust.
  async createFromCart(req: Request, res: Response) {
    const userId = Number((req.body as any).userId);

    return idempotent(
      req,
      res,
      idempotencyService.cartFingerprint(userId),
      () => placeCartOrder(userId)
    );
  }

  async list(req: Request, res: Response) {
    const userId = (req.body as any).userId;
    const orders = await orderService.listForUser(userId);

    return res.json({ data: orders });
  }

  async get(req: Request, res: Response) {
    const userId = (req.body as any).userId;
    const order = await orderService.getForUser(userId, +req.params.id);

    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.json(order);
  }

  async updateStatus(req: Request, res: Response) {
    const { status } = req.body;

    if (!status) return res.status(400).json({ message: "A status is required" });

    const result = await orderService.changeStatus(+req.params.id, status);

    if (result.error === "not_found") {
      return res.status(404).json({ message: "Order not found" });
    }

    if (result.error === "invalid_transition") {
      return res.status(400).json({
        message: `Cannot change the status to ${status}`,
        allowed: result.allowed,
      });
    }

    return res.json(result.order);
  }
}

// The claim/replay/release dance lives in one place so both ways of placing an
// order treat the Idempotency-Key the same. The request hash is computed before
// the claim, because the insert is what takes the lock.
async function idempotent(
  req: Request,
  res: Response,
  requestHash: string,
  work: () => Promise<StoredResponse>
) {
  const userId = Number((req.body as any).userId);
  const key = req.header(IDEMPOTENCY_HEADER);

  // Without the header the endpoint keeps its old contract: one call, one order.
  if (!key) {
    return respond(res, await work());
  }

  if (!IDEMPOTENCY_KEY_PATTERN.test(key)) {
    return res.status(400).json({
      message:
        "Idempotency-Key must be 8 to 255 characters of letters, digits, dot, dash, underscore or colon",
    });
  }

  // The key is claimed before any work starts. The insert is the lock, so a
  // retry that arrives while the first request is still running cannot create
  // a second order even though it reached this line at the same moment.
  const claim = await idempotencyService.begin(userId, key, requestHash);

  if (claim.state === "mismatch") {
    return res.status(422).json({
      message: "This Idempotency-Key was already used for a different request",
    });
  }

  if (claim.state === "in_flight") {
    res.set("Retry-After", "1");
    return res.status(409).json({
      message: "A request with this Idempotency-Key is still in progress",
    });
  }

  if (claim.state === "replay") {
    res.set("Idempotency-Replayed", "true");
    return res.status(claim.response.statusCode).json(claim.response.body);
  }

  const result = await work();

  if (result.statusCode < 300) {
    await idempotencyService.complete(userId, key, result);
  } else {
    // Nothing was created, so the key is handed back: the client's retry gets
    // a real attempt instead of a replay of the failure.
    await idempotencyService.release(userId, key);
  }

  return respond(res, result);
}

// The one place an order is created. It answers with the status and body instead
// of writing them, so the same result can be stored and replayed later.
async function place(
  userId: number,
  create: () => Promise<{
    order: any;
    lines: { name: string; quantity: number; price: number }[];
  }>
): Promise<StoredResponse> {
  try {
    const { order, lines } = await create();
    await sendConfirmation(userId, order, lines);

    return { statusCode: 201, body: order.toJSON() };
  } catch (err) {
    const { message = "something went wrong", statusCode = 500 } = err as {
      message?: string;
      statusCode?: number;
    };

    return { statusCode, body: { message } };
  }
}

const placeOrder = (userId: number, lines: OrderLine[]) =>
  place(userId, () => orderService.createOrder(userId, lines));

const placeCartOrder = (userId: number) =>
  place(userId, () => orderService.createOrderFromCart(userId));

function respond(res: Response, result: StoredResponse) {
  return res.status(result.statusCode).json(result.body);
}

export default new OrderController();
