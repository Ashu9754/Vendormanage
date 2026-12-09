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

  const big = "h-14 rounded-xl text-base short:h-12 tiny:h-11";
  const label = "mb-2 text-base font-semibold text-[#102a56] short:mb-1.5 short:text-[15px]";
  return (
    <div className={authPanel}>
      <h2 className="font-display text-[32px] font-bold leading-tight tracking-tight text-[#102a56] sm:text-[44px] short:sm:text-[38px] tiny:sm:text-[34px]">Sign In</h2>
      <p className="mt-2 text-base text-[#3d5170] sm:text-lg short:sm:text-base">Welcome back! Sign in to continue to your dashboard.</p>
      <form onSubmit={submit} className="mt-7 space-y-5 sm:mt-9 short:sm:mt-6 short:space-y-4" noValidate>
        {reset && <Alert tone="success">Your password was updated. Sign in with your new password.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" error={fe.email} labelClassName={label}>
          <Input icon="mail" type="email" autoComplete="email" placeholder="Enter your email" value={email} onChange={(e) => setEmail(e.target.value)} required invalid={!!fe.email} className={big} />
        </Field>
        <div>
          <Field label="Password" error={fe.password} labelClassName={label}>
            <PasswordInput icon="lockRound" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={!!fe.password} className={big} />
          </Field>
          <div className="mt-3 flex justify-end short:mt-2">
            <Link href="/forgot-password" className="rounded text-base font-semibold text-[#0b4fc4] transition-colors hover:text-[#083b94] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0878e8]">
              Forgot password?
            </Link>
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="!mt-7 flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-linear-to-r from-[#ff8a00] to-[#e85d00] font-display text-xl font-semibold text-white shadow-[0_12px_26px_-12px_rgb(232_93_0/0.75)] transition-[filter,box-shadow,transform] hover:brightness-105 hover:shadow-[0_16px_30px_-12px_rgb(232_93_0/0.8)] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e85d00] disabled:cursor-not-allowed disabled:opacity-75 short:!mt-5 short:h-12 short:text-lg"
        >
          {busy ? <span className="size-5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden /> : null}
          {busy ? "Signing in…" : "Sign In"}
          {!busy && <Icon name="arrowRight" className="size-6" strokeWidth={2.2} />}
        </button>
      </form>
      <div className="my-7 flex items-center gap-5 text-sm font-medium text-[#526581] short:my-4" aria-hidden>
        <span className="h-px flex-1 bg-[#dce7f5]" />OR<span className="h-px flex-1 bg-[#dce7f5]" />
      </div>
      <Link
        href="/register"
        className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold sm:gap-3 text-[#0b2f6b] ring-[1.5px] ring-inset ring-[#0b62d6] transition-colors hover:bg-[#f5f9ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0878e8] sm:px-4 sm:text-lg short:h-12 short:sm:text-base"
      >
        <Icon name="userPlus" className="size-5 shrink-0 text-[#0b62d6] sm:size-6" />
        Register as a Vendor or Candidate
        <Icon name="arrowRight" className="hidden size-6 shrink-0 text-[#0b62d6] sm:block" strokeWidth={2.2} />
      </Link>
    </div>
  );
}
