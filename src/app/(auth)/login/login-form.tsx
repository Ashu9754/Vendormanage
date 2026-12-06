"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, PasswordInput } from "@/components/ui/form";
import { api, type FieldErrors } from "@/lib/client/api";
import { authPanel } from "@/components/ui/layout";

export function LoginForm({ reset }: { reset?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const r = await api("POST", "/api/auth/login", { email, password });
    if (!r.ok) {
      setBusy(false);
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  };

  return (
    <div className={authPanel}>
      <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
      <p className="mt-1 text-sm text-slate-500">Welcome back. Sign in to your annotation projects, QC queue and payouts.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        {reset && <Alert tone="success">Your password was updated. Sign in with your new password.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" error={fe.email}>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required invalid={!!fe.email} />
        </Field>
        <Field label="Password" error={fe.password}>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={!!fe.password} />
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-xs font-medium text-brand-600 hover:text-brand-800">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" loading={busy} className="w-full">
          Sign in
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-slate-500">
        New candidate or vendor partner?{" "}
        <Link href="/register" className="font-medium text-brand-600 hover:text-brand-800">
          Register here
        </Link>
      </p>
    </div>
  );
}
