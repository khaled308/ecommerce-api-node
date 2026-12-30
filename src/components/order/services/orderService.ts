import sequelize from "../../../db";
import Product from "../../product/models/Product";
import Cart from "../../cart/models/Cart";
import CartItem from "../../cart/models/CartItem";
import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import { invalidate } from "../../../shared/cache";

export const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  pending: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

export interface OrderLine {
  productId: number;
  quantity: number;
}

class OrderService {
  // The total is never taken from the client and stock is decremented inside
  // the same transaction that creates the order, with the product row locked,
  // so two buyers cannot take the same last unit.
  async createOrder(userId: number, lines: OrderLine[]) {
    const result = await sequelize.transaction((transaction) =>
      this.place(userId, lines, transaction)
    );

    // Stock changed, so the cached product reads are stale. This runs after the
    // transaction commits: bumping earlier could let a read fill the cache from
    // the pre-commit snapshot.
    await invalidate("products");

    return result;
  }

  // Checkout from the cart. The lines are whatever the buyer already put in the
  // cart, and the cart is emptied in the same transaction that takes the stock:
  // a failure leaves the cart exactly as it was, with no order and no stock gone.
  async createOrderFromCart(userId: number) {
    const result = await sequelize.transaction(async (transaction) => {
      // Locking the cart row is what stops two checkouts of the same cart from
      // both reading the same items.
      const cart = await Cart.findOne({
        where: { userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const cartId = cart ? Number(cart.get("id")) : null;

      const cartItems =
        cartId === null
          ? []
          : await CartItem.findAll({ where: { cartId }, transaction });

      if (cartItems.length === 0) {
        const error: any = new Error("The cart is empty");
        error.statusCode = 400;
        throw error;
      }

      const lines: OrderLine[] = cartItems.map((item) => ({
        productId: Number(item.get("productId")),
        quantity: Number(item.get("quantity")),
      }));

      const placed = await this.place(userId, lines, transaction);

      await CartItem.destroy({ where: { cartId }, transaction });

      return placed;
    });

    await invalidate("products");

    return result;
  }

  // One order is written here, whether the lines came from the request or from
  // the cart, so both paths take stock the same way.
  private async place(
    userId: number,
    lines: OrderLine[],
    transaction: any
  ) {
    let total = 0;
    const items: { productId: number; quantity: number; unitPrice: number }[] = [];
    const names: Record<number, string> = {};

    for (const line of lines) {
      const product = await Product.findByPk(line.productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!product) {
        const error: any = new Error(`Product ${line.productId} not found`);
        error.statusCode = 404;
        throw error;
      }

      // Read through get(): the model declares class fields that shadow the
      // Sequelize getters, so product.stock and product.price come back
      // undefined on an instance fetched here.
      const stock = Number(product.get("stock"));
      const price = Number(product.get("price"));

      if (stock < line.quantity) {
        const error: any = new Error(`Not enough stock for ${product.get("name")}`);
        error.statusCode = 400;
        throw error;
      }

      const unitPrice = price;
      total += unitPrice * line.quantity;

      await product.update({ stock: stock - line.quantity }, { transaction });

      const productId = Number(product.get("id"));
      names[productId] = String(product.get("name"));
      items.push({ productId, quantity: line.quantity, unitPrice });
    }

    const order = await Order.create(
      { userId, status: "pending", total: Number(total.toFixed(2)) },
      { transaction }
    );

    await OrderItem.bulkCreate(
      items.map((item) => ({ ...item, orderId: order.id })),
      { transaction }
    );

    // The controller needs the readable lines to build the confirmation mail,
    // so the committed order travels with them.
    return {
      order,
      lines: items.map((item) => ({
        name: names[item.productId],
        quantity: item.quantity,
        price: item.unitPrice,
      })),
    };
  }

  async listForUser(userId: number) {
    return Order.findAll({
      where: { userId },
      include: [{ model: OrderItem, as: "items" }],
      order: [["createdAt", "DESC"]],
    });
  }

  async getForUser(userId: number, id: number) {
    return Order.findOne({
      where: { id, userId },
      include: [{ model: OrderItem, as: "items" }],
    });
  }

  async changeStatus(id: number, status: string) {
    const order = await Order.findByPk(id);
    if (!order) return { error: "not_found" as const };

    const allowed = ALLOWED_TRANSITIONS[order.status] || [];
    if (!allowed.includes(status)) {
      return { error: "invalid_transition" as const, allowed };
    }

    order.set("status", status);
    await order.save();

    return { order };
  }
}

export default new OrderService();
