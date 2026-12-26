import { Router } from "express";
import orderController from "../controllers/orderController";
import { validateAdmin, validateToken } from "../../auth/middlewares/authMiddleware";

const orderRoutes = Router();

orderRoutes.use(validateToken);

orderRoutes.route("/").post(orderController.create).get(orderController.list);
orderRoutes.route("/:id").get(orderController.get);
orderRoutes.patch("/:id/status", validateAdmin, orderController.updateStatus);

export default orderRoutes;
