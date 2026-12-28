import { Request, Response } from "express";
import sequelize from "../../../db";
import User from "../../user/models/User";
import Product from "../../product/models/Product";
import Review from "../../review/models/Review";
import Coupon from "../../coupon/models/Coupon";
import Cart from "../../cart/models/Cart";
import { cacheStats, invalidate } from "../../../shared/cache";

class AdminController {
  async summary(req: Request, res: Response) {
    const [users, products, reviews, carts, coupons] = await Promise.all([
      User.count(),
      Product.count(),
      Review.count(),
      Cart.count(),
      Coupon.count(),
    ]);

    return res.json({ users, products, reviews, carts, coupons });
  }

  async usersPerDay(req: Request, res: Response) {
    const days = Math.min(Number(req.query.days) || 30, 365);
    const rows = await sequelize.query(
      `SELECT DATE(created_at) AS day, COUNT(*) AS total
       FROM users
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL :days DAY)
       GROUP BY DATE(created_at)
       ORDER BY day`,
      { replacements: { days }, type: "SELECT" as any }
    );

    return res.json({ days, data: rows });
  }

  async cartsPerDay(req: Request, res: Response) {
    const days = Math.min(Number(req.query.days) || 30, 365);
    const rows = await sequelize.query(
      `SELECT DATE(created_at) AS day, COUNT(*) AS total
       FROM carts
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL :days DAY)
       GROUP BY DATE(created_at)
       ORDER BY day`,
      { replacements: { days }, type: "SELECT" as any }
    );

    return res.json({ days, data: rows });
  }

  async topWishlisted(req: Request, res: Response) {
    const rows = await sequelize.query(
      `SELECT p.id, p.name, COUNT(w.id) AS saves
       FROM wishlist_items w
       JOIN products p ON p.id = w.product_id
       GROUP BY p.id, p.name
       ORDER BY saves DESC
       LIMIT 10`,
      { type: "SELECT" as any }
    );

    return res.json({ data: rows });
  }

  async getUsers(req: Request, res: Response) {
    const where: Record<string, unknown> = {};
    if (req.query.role) where.role = req.query.role;
    if (req.query.status) where.status = req.query.status;

    const users = await User.findAll({
      where,
      attributes: ["id", "name", "email", "role", "status", "createdAt"],
      order: [["createdAt", "DESC"]],
      limit: 100,
    });

    return res.json({ data: users });
  }

  async updateUser(req: Request, res: Response) {
    const { id } = req.params;
    const { role, status } = req.body;

    const user = await User.findByPk(+id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (role) user.set("role", role);
    if (status) user.set("status", status);
    await user.save();

    const { password: _pw, ...safeUser } = user.dataValues;
    return res.json(safeUser);
  }

  async getProducts(req: Request, res: Response) {
    const products = await Product.findAll({
      order: [["createdAt", "DESC"]],
      limit: 100,
    });

    return res.json({ data: products });
  }

  async updateProduct(req: Request, res: Response) {
    const { id } = req.params;
    const { price, stock } = req.body;

    const product = await Product.findByPk(+id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    if (price !== undefined) product.set("price", price);
    if (stock !== undefined) product.set("stock", stock);
    await product.save();
    await invalidate("products");

    return res.json(product);
  }

  // Hit and miss counters for the read cache, so a load test (or a bad day in
  // production) can say how much of the read traffic never reached MySQL.
  async cacheStats(_req: Request, res: Response) {
    return res.json(cacheStats());
  }

  async getCoupons(req: Request, res: Response) {
    const coupons = await Coupon.findAll({ order: [["id", "DESC"]] });
    return res.json({ data: coupons });
  }

  async getReviews(req: Request, res: Response) {
    const reviews = await Review.findAll({
      order: [["createdAt", "DESC"]],
      limit: 100,
    });

    return res.json({ data: reviews });
  }
}

export default new AdminController();
