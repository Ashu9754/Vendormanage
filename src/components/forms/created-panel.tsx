"use client";
import { LinkButton } from "../ui/button";
import { Alert } from "../ui/feedback";

export interface MailResult {
  delivered: boolean;
  devLink?: string;
}

/** Honest post-create summary: shows the real permanent ID and whether the setup email actually went out. */
export function CreatedPanel({ title, code, mail, viewHref, newHref, email }: { title: string; code: string; mail: MailResult; viewHref: string; newHref: string; email: string }) {
  return (
    <div className="space-y-4">
      <Alert tone="success" title={title}>
        Permanent ID <span className="font-mono font-semibold">{code}</span> has been assigned.
      </Alert>
      {mail.delivered ? (
        <Alert tone="info">An account setup email was sent to {email}.</Alert>
      ) : (
        <Alert tone="warning" title="Setup email was not sent">
          Email delivery (SMTP) is not configured on this server.
          {mail.devLink ? (
            <>
              {" "}Share this one-time setup link with the user (valid 72 hours):
              <code className="mt-2 block select-all break-all rounded bg-white/70 p-2 font-mono text-[11px]">{mail.devLink}</code>
            </>
          ) : (
            " Ask an administrator to configure SMTP, then resend the setup link from the Users page."
          )}
        </Alert>
      )}
      <div className="flex gap-2">
        <LinkButton href={viewHref}>View record</LinkButton>
        <LinkButton href={newHref} variant="secondary">Add another</LinkButton>
      </div>
    </div>
  );
}
