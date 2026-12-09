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
      <h2 className="font-display text-[30px] font-bold leading-tight tracking-tight text-[#102a56] sm:text-[32px] tiny:sm:text-[28px]">Sign In</h2>
      <p className="mt-2 text-[15px] text-[#526581]">Welcome back! Sign in to continue to your dashboard.</p>
      <form onSubmit={submit} className="mt-7 space-y-5 short:mt-5 short:space-y-4" noValidate>
        {reset && <Alert tone="success">Your password was updated. Sign in with your new password.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" error={fe.email}>
          <Input icon="mail" type="email" autoComplete="email" placeholder="Enter your email" value={email} onChange={(e) => setEmail(e.target.value)} required invalid={!!fe.email} className={big} />
        </Field>
        <div>
          <Field label="Password" error={fe.password}>
            <PasswordInput icon="lockRound" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={!!fe.password} className={big} />
          </Field>
          <div className="mt-2 flex justify-end">
            <Link href="/forgot-password" className="rounded text-sm font-semibold text-[#0878e8] transition-colors hover:text-[#0662bf] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0878e8]">
              Forgot password?
            </Link>
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-[#ff8500] to-[#f36b00] font-display text-base font-semibold text-[#102a56] shadow-[0_10px_24px_-10px_rgb(243_107_0/0.65)] transition-[filter,box-shadow,transform] hover:brightness-105 hover:shadow-[0_14px_28px_-10px_rgb(243_107_0/0.7)] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f36b00] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
          {busy ? "Signing in…" : "Sign In"}
        </button>
      </form>
      <div className="my-6 flex items-center gap-4 text-xs font-semibold tracking-wider text-[#8a9bb4] short:my-4" aria-hidden>
        <span className="h-px flex-1 bg-[#dce7f5]" />OR<span className="h-px flex-1 bg-[#dce7f5]" />
      </div>
      <Link
        href="/register"
        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#f5f9ff] px-3 text-sm font-semibold sm:px-4 sm:text-[15px] text-[#0878e8] ring-1 ring-inset ring-[#0878e8]/45 transition-colors hover:bg-[#eaf4ff] hover:ring-[#0878e8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0878e8]"
      >
        <Icon name="userPlus" className="size-5 shrink-0" />
        Register as a Vendor or Candidate
      </Link>
    </div>
  );
}
