"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { api } from "@/lib/client/api";
import { authPanel } from "@/components/ui/layout";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ emailConfigured: boolean } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<{ emailConfigured: boolean }>("POST", "/api/auth/forgot-password", { email });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setDone(r.data);
  };

  return (
    <div className={authPanel}>
      <h2 className="text-2xl font-semibold tracking-tight">Reset your password</h2>
      <p className="mt-1 text-sm text-slate-500">Enter your account email and we&apos;ll send a reset link valid for one hour.</p>
      {done ? (
        <div className="mt-8 space-y-3">
          <Alert tone="success" title="Request received">
            If an active account exists for {email}, a password reset link has been issued.
          </Alert>
          {!done.emailConfigured && (
            <Alert tone="warning" title="Email delivery is not configured">
              This server has no SMTP settings, so no email was sent. In development the reset link is written to the server log.
            </Alert>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
          {error && <Alert>{error}</Alert>}
          <Field label="Email">
            <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-8 text-center text-sm">
        <Link href="/login" className="font-medium text-brand-600 hover:text-brand-800">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
