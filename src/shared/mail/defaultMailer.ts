import config from "../../config";
import transporter from "../utils/mailer";
import { createMailer, resendTransport } from "./index";
import type { MailTransport } from "./types";

// SMTP keeps working for anyone who has MAIL_* set; RESEND_API_KEY switches the
// same mailer over to Resend without touching the call sites.
const smtpTransport: MailTransport = {
  name: "smtp",
  async send(message) {
    await transporter.sendMail({
      to: message.to,
      from: config.mailFrom,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  },
};

const defaultMailer = config.resendApiKey
  ? createMailer(resendTransport(config.resendApiKey, config.mailFrom || "onboarding@resend.dev"))
  : createMailer(smtpTransport);

export default defaultMailer;
