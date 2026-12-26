import { describe, expect, it } from "vitest";
import { createMailer, orderConfirmation, passwordReset } from "../src/shared/mail";
import type { MailMessage, MailTransport } from "../src/shared/mail";

// A transport that records what it was asked to send. Nothing leaves the process,
// so the test proves the app chose the right message, not that a network call works.
const recordingTransport = () => {
  const sent: MailMessage[] = [];
  const transport: MailTransport = {
    name: "recording",
    async send(message) {
      sent.push(message);
    },
  };
  return { sent, transport };
};

describe("mail module", () => {
  it("sends the order confirmation to the buyer with the order in the subject", async () => {
    const { sent, transport } = recordingTransport();
    const mailer = createMailer(transport);

    await mailer.sendOrderConfirmation("buyer@example.com", {
      orderId: 42,
      customerName: "Khaled",
      total: 500,
      lines: [{ name: "Test Phone", quantity: 2, price: 250 }],
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("buyer@example.com");
    expect(sent[0].subject).toBe("Order #42 confirmed");
    expect(sent[0].html).toContain("Test Phone");
    expect(sent[0].html).toContain("500.00 EGP");
    expect(sent[0].text).toContain("Order #42");
  });

  it("sends the password reset to the user who asked, with the reset link", async () => {
    const { sent, transport } = recordingTransport();
    const mailer = createMailer(transport);

    await mailer.sendPasswordReset("buyer@example.com", {
      name: "Khaled",
      resetUrl: "https://example.com/reset?token=abc",
      expiresInMinutes: 30,
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("buyer@example.com");
    expect(sent[0].subject).toBe("Reset your password");
    expect(sent[0].html).toContain("https://example.com/reset?token=abc");
    expect(sent[0].html).toContain("30 minutes");
  });

  it("keeps the templates provider-agnostic: the same message shape works for any transport", () => {
    const order = orderConfirmation({ orderId: 7, customerName: "Khaled", total: 10, lines: [] });
    const reset = passwordReset({ name: "Khaled", resetUrl: "https://example.com/r" });

    for (const template of [order, reset]) {
      expect(Object.keys(template).sort()).toEqual(["html", "subject", "text"]);
      expect(template.subject.length).toBeGreaterThan(0);
      expect(template.html).toContain("Khaled");
    }
  });
});
