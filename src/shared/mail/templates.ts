type OrderLine = { name: string; quantity: number; price: number };

export type OrderConfirmationData = {
  orderId: number;
  customerName: string;
  total: number;
  lines: OrderLine[];
  currency?: string;
};

export type PasswordResetData = {
  name: string;
  resetUrl: string;
  expiresInMinutes?: number;
};

const layout = (heading: string, body: string) => `
  <div style="font-family: Arial, Helvetica, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
    <h1 style="text-align: center;">${heading}</h1>
    ${body}
  </div>
`;

const money = (amount: number, currency = "EGP") => `${amount.toFixed(2)} ${currency}`;

export const orderConfirmation = (data: OrderConfirmationData) => {
  const rows = data.lines
    .map(
      (line) =>
        `<tr><td>${line.name}</td><td>${line.quantity}</td><td>${money(
          line.price * line.quantity,
          data.currency
        )}</td></tr>`
    )
    .join("");

  const body = `
    <p>Hi ${data.customerName},</p>
    <p>Your order #${data.orderId} is confirmed.</p>
    <table cellpadding="6" style="width:100%; border-collapse: collapse;">
      <thead>
        <tr><th align="left">Item</th><th align="left">Qty</th><th align="left">Total</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <p><strong>Order total: ${money(data.total, data.currency)}</strong></p>
  `;

  return {
    subject: `Order #${data.orderId} confirmed`,
    html: layout("Order confirmed", body),
    text: `Order #${data.orderId} confirmed. Total ${money(data.total, data.currency)}.`,
  };
};

export const passwordReset = (data: PasswordResetData) => {
  const minutes = data.expiresInMinutes ?? 60;
  const body = `
    <p>Hi ${data.name},</p>
    <p>Use the link below to set a new password. It works once and expires in ${minutes} minutes.</p>
    <p><a href="${data.resetUrl}">Reset my password</a></p>
    <p>If you did not ask for this, ignore this email and your password stays as it is.</p>
  `;

  return {
    subject: "Reset your password",
    html: layout("Reset your password", body),
    text: `Reset your password (expires in ${minutes} minutes): ${data.resetUrl}`,
  };
};
