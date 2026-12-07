"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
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

  const big = "h-12 text-[15px]";
  return (
    <div className={authPanel}>
      <h2 className="font-display text-[34px] font-semibold leading-tight tracking-tight sm:text-[38px] short:sm:text-[32px]">Sign in</h2>
      <p className="mt-2 text-base text-slate-600">Welcome back. Sign in to your projects, tasks and payouts.</p>
      <form onSubmit={submit} className="mt-8 space-y-5 short:mt-5 short:space-y-4" noValidate>
        {reset && <Alert tone="success">Your password was updated. Sign in with your new password.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" error={fe.email}>
          <Input icon="mail" type="email" autoComplete="email" placeholder="Enter your email" value={email} onChange={(e) => setEmail(e.target.value)} required invalid={!!fe.email} className={big} />
        </Field>
        <Field label="Password" error={fe.password}>
          <PasswordInput icon="lockRound" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={!!fe.password} className={big} />
        </Field>
        <div className="-mt-1 flex justify-end">
          <Link href="/forgot-password" className="text-sm font-semibold text-coral hover:text-brand-800">
            Forgot password?
          </Link>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-coral font-display text-lg font-semibold text-white shadow-[0_8px_24px_-8px_rgb(242_138_18/0.6)] hover:bg-[#ff9a26] active:bg-[#e07d0c] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
          Sign in
        </button>
      </form>
      <div className="my-6 short:my-4 flex items-center gap-4 text-xs font-medium text-slate-500" aria-hidden>
        <span className="h-px flex-1 bg-pearl/15" />OR<span className="h-px flex-1 bg-pearl/15" />
      </div>
      <Link href="/register" className="flex h-12 w-full items-center justify-center gap-3 rounded-lg px-4 text-[15px] text-pearl ring-1 ring-inset ring-pearl/25 hover:bg-pearl/[0.04] hover:ring-pearl/45">
        <Icon name="userPlus" className="size-5 shrink-0" />
        <span>
          New candidate or vendor partner? <span className="font-semibold text-coral">Register here</span>
        </span>
      </Link>
    </div>
  );
}
