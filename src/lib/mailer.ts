import nodemailer from "nodemailer";

export function emailConfigured(): boolean {
  return !!process.env.SMTP_HOST;
}

export interface MailResult {
  delivered: boolean;
  /** Present only in non-production when SMTP is not configured, so admins can hand the link over manually. */
  devLink?: string;
}

/**
 * Sends a transactional email. When SMTP is not configured (local development)
 * the message is written to the server log and `delivered` is false — callers
 * must not claim the email was sent in that case.
 */
export async function sendMail(to: string, subject: string, text: string, link?: string): Promise<MailResult> {
  if (!emailConfigured()) {
    if (process.env.NODE_ENV === "production") {
      console.error(`[mailer] SMTP not configured; could not send "${subject}" to ${to}`);
      return { delivered: false };
    }
    if (process.env.NODE_ENV !== "test") console.info(`\n[mailer:dev] To: ${to}\n[mailer:dev] Subject: ${subject}\n${text}\n`);
    return { delivered: false, devLink: link };
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
  return { delivered: true };
}

export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
