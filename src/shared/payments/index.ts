import config from "../../config";
import { paymobProvider } from "./paymob";
import type { PaymentProvider } from "./types";

export type { CallbackResult, CreateIntentInput, PaymentIntent, PaymentProvider } from "./types";
export { computeHmac, paymobProvider } from "./paymob";

// Paymob, not Stripe: Stripe does not operate in Egypt. With no keys configured
// the provider still exists, so the callback path can be exercised and swapping
// in real sandbox keys needs no code change.
export const defaultPaymentProvider: PaymentProvider = paymobProvider({
  apiKey: config.paymobApiKey || "",
  integrationId: Number(config.paymobIntegrationId || 0),
  iframeId: config.paymobIframeId || "",
  hmacSecret: config.paymobHmacSecret || "",
});
