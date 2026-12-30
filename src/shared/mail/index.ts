import config from "../../config";
import { orderConfirmation, passwordReset } from "./templates";
import type { OrderConfirmationData, PasswordResetData } from "./templates";
import type { MailTransport } from "./types";

export type { MailMessage, MailTransport } from "./types";
export type { OrderConfirmationData, PasswordResetData } from "./templates";
export { orderConfirmation, passwordReset } from "./templates";
export { resendTransport } from "./resend";

export type Mailer = {
  transport: MailTransport;
  sendOrderConfirmation(to: string, data: OrderConfirmationData): Promise<void>;
  sendPasswordReset(to: string, data: PasswordResetData): Promise<void>;
};

// Whether this machine has a provider that can actually deliver mail. Without
// one the password reset token goes to the server log instead of an inbox.
export const mailIsConfigured = (): boolean =>
  Boolean(
    config.resendApiKey ||
      (config.mailHost && config.mailUsername && config.mailPassword)
  );

// The rest of the app talks to this, never to a provider directly.
export const createMailer = (transport: MailTransport): Mailer => {
  const send = (to: string, template: { subject: string; html: string; text?: string }) =>
    transport.send({ to, subject: template.subject, html: template.html, text: template.text });

  return {
    transport,
    sendOrderConfirmation: (to, data) => send(to, orderConfirmation(data)),
    sendPasswordReset: (to, data) => send(to, passwordReset(data)),
  };
};
