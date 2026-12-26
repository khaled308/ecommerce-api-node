import crypto from "crypto";
import type {
  CallbackResult,
  CreateIntentInput,
  PaymentIntent,
  PaymentProvider,
} from "./types";

const BASE_URL = "https://accept.paymob.com/api";

export type PaymobConfig = {
  apiKey: string;
  integrationId: number;
  iframeId: string;
  hmacSecret: string;
};

// Paymob signs the callback over these fields, in this exact order, joined with
// no separator. The list comes from their acceptance callback documentation.
const signedFields = (obj: any): unknown[] => [
  obj?.amount_cents,
  obj?.created_at,
  obj?.currency,
  obj?.error_occured,
  obj?.has_parent_transaction,
  obj?.id,
  obj?.integration_id,
  obj?.is_3d_secure,
  obj?.is_auth,
  obj?.is_capture,
  obj?.is_refunded,
  obj?.is_standalone_payment,
  obj?.is_voided,
  obj?.order?.id,
  obj?.owner,
  obj?.pending,
  obj?.source_data?.pan,
  obj?.source_data?.sub_type,
  obj?.source_data?.type,
  obj?.success,
];

export const computeHmac = (obj: any, secret: string): string =>
  crypto
    .createHmac("sha512", secret)
    .update(signedFields(obj).map((value) => String(value)).join(""))
    .digest("hex");

export const paymobProvider = (config: PaymobConfig): PaymentProvider => {
  const post = async (path: string, body: Record<string, unknown>) => {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Paymob rejected ${path} (${response.status}): ${detail}`);
    }

    return (await response.json()) as any;
  };

  return {
    name: "paymob",

    async createIntent(input: CreateIntentInput): Promise<PaymentIntent> {
      const auth = await post("/auth/tokens", { api_key: config.apiKey });

      const order = await post("/ecommerce/orders", {
        auth_token: auth.token,
        delivery_needed: false,
        amount_cents: input.amountCents,
        currency: input.currency,
        merchant_order_id: `order-${input.orderId}`,
        items: input.items.map((item) => ({
          name: item.name,
          amount_cents: item.amountCents,
          quantity: item.quantity,
        })),
      });

      const paymentKey = await post("/acceptance/payment_keys", {
        auth_token: auth.token,
        amount_cents: input.amountCents,
        expiration: 3600,
        order_id: order.id,
        currency: input.currency,
        integration_id: config.integrationId,
        billing_data: {
          first_name: input.customer.firstName,
          last_name: input.customer.lastName,
          email: input.customer.email,
          phone_number: input.customer.phone,
        },
      });

      return {
        providerOrderId: String(order.id),
        paymentKey: paymentKey.token,
        iframeUrl: `https://accept.paymob.com/api/acceptance/iframes/${config.iframeId}?payment_token=${paymentKey.token}`,
      };
    },

    parseCallback(payload: any, signature?: string): CallbackResult {
      if (!signature) return { ok: false, reason: "Missing signature" };

      const expected = computeHmac(payload, config.hmacSecret);
      const given = String(signature).toLowerCase();

      const sameLength = expected.length === given.length;
      const matches =
        sameLength &&
        crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(given, "utf8"));

      if (!matches) return { ok: false, reason: "Signature does not match the payload" };

      const providerOrderId = payload?.order?.id;
      const providerTransactionId = payload?.id;

      if (!providerOrderId || !providerTransactionId) {
        return { ok: false, reason: "Callback is missing the order or transaction reference" };
      }

      return {
        ok: true,
        providerOrderId: String(providerOrderId),
        providerTransactionId: String(providerTransactionId),
        amountCents: Number(payload.amount_cents),
        success: payload.success === true || payload.success === "true",
      };
    },
  };
};
