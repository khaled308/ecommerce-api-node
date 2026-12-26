import type { MailMessage, MailTransport } from "./types";

const ENDPOINT = "https://api.resend.com/emails";

// Resend delivers only to the account owner's own address until a domain is
// verified on the account. See the README for what that means in practice.
export const resendTransport = (apiKey: string, from: string): MailTransport => ({
  name: "resend",
  async send(message: MailMessage) {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Resend rejected the message (${response.status}): ${detail}`);
    }
  },
});
