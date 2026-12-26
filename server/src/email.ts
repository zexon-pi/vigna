import nodemailer from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type EmailSender = (message: EmailMessage) => Promise<void>;

export const consoleEmailSender: EmailSender = async (message) => {
  console.log(
    `[email] to=${message.to} subject=${message.subject}\n${message.text}\n[email] end`
  );
};

/**
 * Uses SMTP when SMTP_URL is configured (any provider's SMTP endpoint works),
 * otherwise leaves account email delivery disabled.
 */
export function createEmailSender(): EmailSender {
  const url = process.env.SMTP_URL?.trim();
  if (!url) {
    return async () => {};
  }
  const from = process.env.MAIL_FROM || 'VIGNA <no-reply@localhost>';
  const transport = nodemailer.createTransport(url);
  return async (message) => {
    await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
  };
}

export function appBaseUrl(): string {
  const configured = process.env.APP_URL?.trim();
  return (configured || 'http://localhost:3000').replace(/\/+$/, '');
}
