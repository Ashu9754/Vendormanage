"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, PasswordInput } from "@/components/ui/form";
import { api, type FieldErrors } from "@/lib/client/api";
import { authPanel } from "@/components/ui/layout";

export function ResetForm({ token, setup }: { token: string; setup: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});

  if (!token)
    return (
      <div className={`space-y-4 ${authPanel}`}>
        <Alert title="Invalid link">This password link is missing its token. Request a new one.</Alert>
        <Link href="/forgot-password" className="text-sm font-medium text-brand-600">Request a new link</Link>
      </div>
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const r = await api("POST", "/api/auth/reset-password", { token, password, confirmPassword });
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      return;
    }
    router.replace("/login?reset=1");
  };

  return (
    <div className={authPanel}>
      <h2 className="text-2xl font-semibold tracking-tight">{setup ? "Set up your account" : "Choose a new password"}</h2>
      <p className="mt-1 text-sm text-slate-500">At least 8 characters, including a letter and a number.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="New password" error={fe.password}>
          <PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!fe.password} />
        </Field>
        <Field label="Confirm password" error={fe.confirmPassword}>
          <PasswordInput autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirm(e.target.value)} invalid={!!fe.confirmPassword} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {setup ? "Set password" : "Update password"}
        </Button>
      </form>
    </div>
  );
}
