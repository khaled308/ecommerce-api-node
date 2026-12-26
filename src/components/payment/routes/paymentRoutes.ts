import { Router } from "express";
import paymentController from "../controllers/paymentController";

const paymentRoutes = Router();

// Public by design: the provider calls it, and the signature is the authentication.
paymentRoutes.post("/paymob/webhook", paymentController.webhook);

export default paymentRoutes;
