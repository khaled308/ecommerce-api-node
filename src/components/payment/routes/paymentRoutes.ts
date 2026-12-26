import { Router } from "express";
import paymentController from "../controllers/paymentController";
import { validateToken } from "../../auth/middlewares/authMiddleware";

const paymentRoutes = Router();

// Public by design: the provider calls it, and the signature is the authentication.
paymentRoutes.post("/paymob/webhook", paymentController.webhook);

// Starting a payment needs a session; finishing it needs a valid signature.
paymentRoutes.post("/orders/:id/pay", validateToken, paymentController.start);

export default paymentRoutes;
