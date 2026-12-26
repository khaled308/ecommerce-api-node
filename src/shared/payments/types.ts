export type PaymentCustomer = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};

export type PaymentItem = { name: string; amountCents: number; quantity: number };

export type CreateIntentInput = {
  orderId: number;
  amountCents: number;
  currency: string;
  customer: PaymentCustomer;
  items: PaymentItem[];
};

export type PaymentIntent = {
  providerOrderId: string;
  paymentKey: string;
  iframeUrl: string;
};

export type CallbackResult =
  | {
      ok: true;
      providerOrderId: string;
      providerTransactionId: string;
      amountCents: number;
      success: boolean;
    }
  | { ok: false; reason: string };

// Every provider implements this. The rest of the app never talks to Paymob,
// Stripe or anything else directly, so a new provider is a new file and one
// line of configuration.
export type PaymentProvider = {
  name: string;
  createIntent(input: CreateIntentInput): Promise<PaymentIntent>;
  // Verifies the provider's signature and returns only what the signature covers.
  parseCallback(payload: any, signature?: string): CallbackResult;
};
