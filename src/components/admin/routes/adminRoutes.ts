import { Router } from "express";
import adminController from "../controllers/adminController";
import { validateAdmin } from "../../auth/middlewares/authMiddleware";

const adminRoutes = Router();

adminRoutes.use(validateAdmin);

adminRoutes.get("/analytics/summary", adminController.summary);
adminRoutes.get("/analytics/users", adminController.usersPerDay);
adminRoutes.get("/analytics/carts", adminController.cartsPerDay);
adminRoutes.get("/analytics/top-wishlisted", adminController.topWishlisted);

adminRoutes.get("/users", adminController.getUsers);
adminRoutes.patch("/users/:id", adminController.updateUser);

adminRoutes.get("/products", adminController.getProducts);
adminRoutes.patch("/products/:id", adminController.updateProduct);

adminRoutes.get("/cache/stats", adminController.cacheStats);
adminRoutes.get("/coupons", adminController.getCoupons);
adminRoutes.get("/reviews", adminController.getReviews);

export default adminRoutes;
