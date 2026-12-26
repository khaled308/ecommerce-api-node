import { Request, Response } from "express";
import PaymentEvent from "../models/PaymentEvent";
import Order from "../../order/models/Order";
import { ALLOWED_TRANSITIONS } from "../../order/services/orderService";
import { defaultPaymentProvider } from "../../../shared/payments";

const provider = defaultPaymentProvider;

class PaymentController {
  // Starts a payment for an order the caller owns. The amount comes from the
  // stored order, never from the request.
  async start(req: Request, res: Response) {
    const userId = Number((req.body as any).userId);
    const orderId = Number(req.params.id);

    const order = await Order.findByPk(orderId);
    if (!order || Number(order.get("userId")) !== userId) {
      return res.status(404).json({ message: "Order not found" });
    }

    const status = String(order.get("status"));
    if (status !== "pending") {
      return res.status(409).json({ message: `An order that is ${status} cannot be paid` });
    }

    const total = Number(order.get("total"));
    const amountCents = Math.round(total * 100);

    try {
      const intent = await provider.createIntent({
        orderId,
        amountCents,
        currency: "EGP",
        customer: {
          firstName: String((req.body as any).firstName || "Customer"),
          lastName: String((req.body as any).lastName || "Name"),
          email: String((req.body as any).email || ""),
          phone: String((req.body as any).phone || ""),
        },
        items: [{ name: `Order ${orderId}`, amountCents, quantity: 1 }],
      });

      await PaymentEvent.create({
        provider: provider.name,
        providerOrderId: intent.providerOrderId,
        providerTransactionId: null,
        orderId,
        amountCents,
        status: "initiated",
      });

      return res.status(201).json({
        provider: provider.name,
        providerOrderId: intent.providerOrderId,
        iframeUrl: intent.iframeUrl,
      });
    } catch (error) {
      // No keys configured, or the provider refused: say so plainly instead of
      // pretending a payment exists.
      return res.status(502).json({
        message: "The payment provider could not start this payment",
        detail: (error as Error).message,
      });
    }
  }

  // Paymob calls this. Nothing here trusts the body: the signature is checked
  // first, and the order it refers to is found by the provider order id that the
  // signature covers, never by a value the caller could edit freely.
  async webhook(req: Request, res: Response) {
    const payload = (req.body && (req.body as any).obj) || req.body;
    const signature =
      (req.query.hmac as string) || (req.body && (req.body as any).hmac) || undefined;

    const result = provider.parseCallback(payload, signature);

    if (!result.ok) {
      return res.status(401).json({ message: result.reason });
    }

    const initiated = await PaymentEvent.findOne({
      where: { provider: provider.name, providerOrderId: result.providerOrderId },
    });

    if (!initiated) {
      return res.status(404).json({ message: "Unknown order reference" });
    }

    const expectedCents = Math.round(Number(initiated.get("amountCents")));
    if (result.amountCents !== expectedCents) {
      return res.status(400).json({ message: "Amount does not match the payment that was started" });
    }

    // findOrCreate on the unique (provider, transaction) pair is what makes a
    // replayed callback a no-op instead of a second state change.
    const [event, created] = await PaymentEvent.findOrCreate({
      where: {
        provider: provider.name,
        providerTransactionId: result.providerTransactionId,
      },
      defaults: {
        provider: provider.name,
        providerOrderId: result.providerOrderId,
        providerTransactionId: result.providerTransactionId,
        orderId: Number(initiated.get("orderId")),
        amountCents: result.amountCents,
        status: result.success ? "paid" : "failed",
      },
    });

    if (!created) {
      return res.json({ status: "already processed" });
    }

    if (!result.success) {
      await initiated.update({ status: "failed" });
      return res.json({ status: "failed" });
    }

    const order = await Order.findByPk(Number(event.get("orderId")));
    if (!order) {
      return res.status(404).json({ message: "Unknown order reference" });
    }

    const current = String(order.get("status"));
    if (current === "paid") {
      return res.json({ status: "already paid" });
    }

    const allowed = ALLOWED_TRANSITIONS[current] || [];
    if (!allowed.includes("paid")) {
      return res.status(409).json({ message: `An order that is ${current} cannot be marked paid` });
    }

    await order.update({ status: "paid" });
    await initiated.update({ status: "paid" });

    return res.json({ status: "paid" });
  }
}

export default new PaymentController();
