export type MailMessage = {
  to: string;
  subject: string;
  html: string;
  text?: string;
};

// Every provider implements this, so swapping Resend for SMTP or anything else
// never touches the code that decides what to send.
export type MailTransport = {
  name: string;
  send(message: MailMessage): Promise<void>;
};
