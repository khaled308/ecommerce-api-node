import { Request, Response } from "express";
import orderService from "../services/orderService";

class OrderController {
  async create(req: Request, res: Response) {
    const userId = (req.body as any).userId;
    const items = (req.body as any).items;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "An order needs at least one item" });
    }

    const lines = [];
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

    try {
      const order = await orderService.createOrder(userId, lines);
      return res.status(201).json(order);
    } catch (err) {
      const { message = "something went wrong", statusCode = 500 } = err as {
        message?: string;
        statusCode?: number;
      };

      return res.status(statusCode).json({ message });
    }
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

export default new OrderController();
