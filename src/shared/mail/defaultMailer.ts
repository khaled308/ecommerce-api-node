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

// Under test nothing leaves the process: an SMTP attempt there would only wait
// for a timeout the suite does not need.
const noopTransport: MailTransport = {
  name: "noop",
  async send() {},
};

const defaultMailer = process.env.NODE_ENV === "test"
  ? createMailer(noopTransport)
  : config.resendApiKey
    ? createMailer(resendTransport(config.resendApiKey, config.mailFrom || "onboarding@resend.dev"))
    : createMailer(smtpTransport);

export default defaultMailer;
