"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { ZodObject, ZodRawShape } from "zod";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, MultiSelect, PasswordInput, Select, TagInput, Textarea } from "@/components/ui/form";
import { api, type FieldErrors } from "@/lib/client/api";
import { candidateRegisterSchema } from "@/lib/validation/candidate";
import { vendorRegisterSchema } from "@/lib/validation/vendor";

/*
 * Registration as a short step-by-step wizard. Each step is checked with the same zod
 * schema the server uses, so mistakes show on the step where they happen; the request
 * and endpoints are unchanged (/api/auth/register/candidate and /vendor).
 */

const LABEL = "mb-1.5 text-[15px] font-semibold text-[#102a56]";
const BIG = "h-12 rounded-xl text-[15px]";

type Step<K extends string> = { title: string; hint: string; keys: K[] };

function useWizard<V extends Record<string, unknown>>(initial: V, schema: ZodObject<ZodRawShape>, steps: Step<Extract<keyof V, string>>[]) {
  const [v, setV] = useState<V>(initial);
  const [step, setStep] = useState(0);
  const [fe, setFe] = useState<FieldErrors>({});
  const set = <K extends keyof V>(k: K, val: V[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setFe((f) => (f[k as string] ? { ...f, [k as string]: undefined } : f));
  };
  /** Validates one step with the server's own rules; returns true when it is clean. */
  const check = (i: number) => {
    const mask = Object.fromEntries(steps[i].keys.map((k) => [k, true as const]));
    const r = schema.pick(mask as never).safeParse(v);
    if (r.success) return true;
    const errs: FieldErrors = {};
    for (const issue of r.error.issues) {
      const k = String(issue.path[0]);
      (errs[k] ??= []).push(issue.message);
    }
    setFe(errs);
    return false;
  };
  /** Server errors: jump to the first step that has one. */
  const showServerErrors = (errs: FieldErrors) => {
    setFe(errs);
    const at = steps.findIndex((s) => s.keys.some((k) => errs[k]?.length));
    if (at >= 0) setStep(at);
  };
  return { v, set, step, setStep, fe, check, showServerErrors };
}

function Stepper({ steps, current }: { steps: { title: string }[]; current: number }) {
  return (
    <>
      <ol className="hidden items-center sm:flex" aria-label="Registration steps">
        {steps.map((s, i) => {
          const done = i < current, active = i === current;
          return (
            <li key={s.title} className={`flex items-center ${i < steps.length - 1 ? "flex-1" : ""}`} aria-current={active ? "step" : undefined}>
              <span className="flex items-center gap-2">
                <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors ${done ? "bg-[#16a765] text-white" : active ? "bg-linear-to-r from-[#ff8a00] to-[#e85d00] text-white shadow-[0_6px_14px_-6px_rgb(232_93_0/0.7)]" : "bg-[#eaf4ff] text-[#526581] ring-1 ring-[#dce7f5]"}`}>
                  {done ? <Icon name="check" className="size-4" strokeWidth={2.6} /> : i + 1}
                </span>
                <span className={`whitespace-nowrap text-sm font-semibold ${active ? "text-[#102a56]" : done ? "text-[#16a765]" : "text-[#8a9bb4]"}`}>{s.title}</span>
              </span>
              {i < steps.length - 1 && <span aria-hidden className={`mx-3 h-0.5 flex-1 rounded-full ${done ? "bg-[#16a765]" : "bg-[#dce7f5]"}`} />}
            </li>
          );
        })}
      </ol>
      <div className="sm:hidden">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-[#102a56]">{steps[current].title}</span>
          <span className="text-[#526581]">Step {current + 1} of {steps.length}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eaf4ff]">
          <div className="h-full rounded-full bg-linear-to-r from-[#ff8a00] to-[#e85d00] transition-[width]" style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
        </div>
      </div>
    </>
  );
}

function strength(pw: string) {
  if (!pw) return { score: 0, label: "", tone: "" };
  let s = 0;
  if (pw.length >= 8) s++;
  if (/[A-Za-z]/.test(pw) && /[0-9]/.test(pw)) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) s++;
  return [
    { score: 1, label: "Weak", tone: "bg-[#ef4444]" },
    { score: 1, label: "Weak", tone: "bg-[#ef4444]" },
    { score: 2, label: "Fair", tone: "bg-[#f59e0b]" },
    { score: 3, label: "Good", tone: "bg-[#0878e8]" },
    { score: 4, label: "Strong", tone: "bg-[#16a765]" },
  ][s];
}

function PasswordWithMeter({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string[] }) {
  const m = strength(value);
  return (
    <Field label="Create password" required error={error} labelClassName={LABEL}>
      <PasswordInput icon="lockRound" value={value} onChange={(e) => onChange(e.target.value)} invalid={!!error} autoComplete="new-password" placeholder="Min 8 characters, a letter and a number" className={BIG} />
      {value && (
        <span className="mt-2 flex items-center gap-3">
          <span className="flex flex-1 gap-1.5" aria-hidden>
            {[1, 2, 3, 4].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= m.score ? m.tone : "bg-[#dce7f5]"}`} />)}
          </span>
          <span className="w-12 text-right text-xs font-semibold text-[#526581]">{m.label}</span>
        </span>
      )}
    </Field>
  );
}

function Review({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="rounded-xl bg-[#f5f9ff] p-4 ring-1 ring-[#dce7f5]">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#526581]">Review your details</p>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([k, val]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-[#8a9bb4]">{k}</dt>
            <dd className="truncate font-medium text-[#102a56]">{val || <span className="text-[#8a9bb4]">—</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function StepHeader({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-5">
      <h3 className="font-display text-xl font-bold text-[#102a56]">{title}</h3>
      <p className="mt-0.5 text-sm text-[#526581]">{hint}</p>
    </div>
  );
}

function Nav({ step, last, busy, onBack, onNext }: { step: number; last: boolean; busy: boolean; onBack: () => void; onNext: () => void }) {
  return (
    <div className="mt-7 flex items-center gap-3">
      {step > 0 ? (
        <button type="button" onClick={onBack} disabled={busy} className="flex h-12 items-center gap-2 rounded-xl px-5 text-[15px] font-semibold text-[#0b2f6b] ring-[1.5px] ring-inset ring-[#c3d3e8] transition-colors hover:bg-[#f5f9ff] hover:ring-[#0b62d6] disabled:opacity-60">
          <Icon name="arrowRight" className="size-5 rotate-180" strokeWidth={2.2} />
          Back
        </button>
      ) : (
        <Link href="/login" className="flex h-12 items-center rounded-xl px-2 text-[15px] font-semibold text-[#0b4fc4] hover:underline">Cancel</Link>
      )}
      <button
        type={last ? "submit" : "button"}
        onClick={last ? undefined : onNext}
        disabled={busy}
        aria-busy={busy}
        className="ml-auto flex h-12 min-w-40 items-center justify-center gap-2 rounded-xl bg-linear-to-r from-[#ff8a00] to-[#e85d00] px-6 font-display text-base font-semibold text-white shadow-[0_10px_22px_-10px_rgb(232_93_0/0.75)] transition-[filter,transform] hover:brightness-105 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-75"
      >
        {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
        {last ? (busy ? "Creating account…" : "Create account") : "Continue"}
        {!busy && <Icon name="arrowRight" className="size-5" strokeWidth={2.2} />}
      </button>
    </div>
  );
}

const grid = "grid gap-x-4 gap-y-4 sm:grid-cols-2";

// ───────────────────────────── Candidate ─────────────────────────────

type CandidateValues = {
  fullName: string; email: string; mobile: string; experienceYears: string; state: string; city: string;
  languageIds: string[]; skills: string[]; vendorId: string;
  bankAccountName: string; bankAccountNumber: string; bankIfsc: string; bankName: string; upiId: string; password: string;
};
const CANDIDATE_STEPS: Step<keyof CandidateValues>[] = [
  { title: "Personal", hint: "Who you are and how TSB can reach you.", keys: ["fullName", "email", "mobile", "experienceYears", "state", "city"] },
  { title: "Skills", hint: "Used to match you to the right projects.", keys: ["languageIds", "skills", "vendorId"] },
  { title: "Payment", hint: "Optional now — you can add it later from your profile.", keys: ["bankAccountName", "bankAccountNumber", "bankIfsc", "bankName", "upiId"] },
  { title: "Account", hint: "You will sign in with your email and this password.", keys: ["password"] },
];

const CANDIDATE_TITLES = ["Personal details", "Skills & languages", "Payment details", "Secure your account"];

export function CandidateWizard({ languages, vendors }: { languages: { id: string; name: string }[]; vendors: { id: string; code: string; name: string }[] }) {
  const router = useRouter();
  const w = useWizard<CandidateValues>(
    { fullName: "", email: "", mobile: "", experienceYears: "0", state: "", city: "", languageIds: [], skills: [], vendorId: "", bankAccountName: "", bankAccountNumber: "", bankIfsc: "", bankName: "", upiId: "", password: "" },
    candidateRegisterSchema as unknown as ZodObject<ZodRawShape>,
    CANDIDATE_STEPS,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { v, set, fe, step } = w;
  const last = step === CANDIDATE_STEPS.length - 1;
  const next = () => w.check(step) && w.setStep(step + 1);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!last) return next();
    if (!w.check(step)) return;
    setBusy(true);
    setError(null);
    const r = await api("POST", "/api/auth/register/candidate", { ...v, vendorId: v.vendorId || null });
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      w.showServerErrors(r.error.fieldErrors ?? {});
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  };
  const vendor = vendors.find((x) => x.id === v.vendorId);

  return (
    <form onSubmit={submit} noValidate>
      <Stepper steps={CANDIDATE_STEPS} current={step} />
      <div className="mt-7">
        {error && <div className="mb-5"><Alert>{error}</Alert></div>}
        <StepHeader title={CANDIDATE_TITLES[step]} hint={CANDIDATE_STEPS[step].hint} />
        {step === 0 && (
          <div className={grid}>
            <Field label="Full name" required error={fe.fullName} labelClassName={LABEL}><Input icon="user" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} invalid={!!fe.fullName} autoComplete="name" placeholder="As on your bank account" className={BIG} /></Field>
            <Field label="Email" required error={fe.email} labelClassName={LABEL}><Input icon="mail" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} invalid={!!fe.email} autoComplete="email" placeholder="you@example.com" className={BIG} /></Field>
            <Field label="Mobile number" required error={fe.mobile} labelClassName={LABEL}><Input icon="phone" type="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} invalid={!!fe.mobile} autoComplete="tel" placeholder="+91 98765 43210" className={BIG} /></Field>
            <Field label="Experience (years)" error={fe.experienceYears} labelClassName={LABEL}><Input icon="briefcase" type="number" min={0} max={60} step={0.5} value={v.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} invalid={!!fe.experienceYears} className={BIG} /></Field>
            <Field label="State" required error={fe.state} labelClassName={LABEL}><Input icon="mapPin" value={v.state} onChange={(e) => set("state", e.target.value)} invalid={!!fe.state} autoComplete="address-level1" placeholder="e.g. Maharashtra" className={BIG} /></Field>
            <Field label="City" required error={fe.city} labelClassName={LABEL}><Input icon="mapPin" value={v.city} onChange={(e) => set("city", e.target.value)} invalid={!!fe.city} autoComplete="address-level2" placeholder="e.g. Pune" className={BIG} /></Field>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-4">
            <Field label="Preferred languages" required error={fe.languageIds} labelClassName={LABEL}><MultiSelect options={languages} value={v.languageIds} onChange={(x) => set("languageIds", x)} invalid={!!fe.languageIds} placeholder="Select the languages you work in" /></Field>
            <Field label="Skills" error={fe.skills} hint="Press Enter after each skill." labelClassName={LABEL}><TagInput value={v.skills} onChange={(x) => set("skills", x)} placeholder="e.g. Transcription, Annotation" /></Field>
            <Field label="Vendor partner" error={fe.vendorId} hint="Leave as Direct if you work with TSB yourself. If you choose a vendor, they set and pay your rate." labelClassName={LABEL}>
              <Select value={v.vendorId} onChange={(e) => set("vendorId", e.target.value)} className="h-12 rounded-xl">
                <option value="">Direct (no vendor)</option>
                {vendors.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
              </Select>
            </Field>
          </div>
        )}
        {step === 2 && (
          <div className={grid}>
            <Field label="Account holder name" error={fe.bankAccountName} labelClassName={LABEL}><Input icon="user" value={v.bankAccountName} onChange={(e) => set("bankAccountName", e.target.value)} className={BIG} /></Field>
            <Field label="Account number" error={fe.bankAccountNumber} labelClassName={LABEL}><Input icon="creditCard" inputMode="numeric" value={v.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value)} invalid={!!fe.bankAccountNumber} autoComplete="off" className={BIG} /></Field>
            <Field label="IFSC" error={fe.bankIfsc} labelClassName={LABEL}><Input icon="building" value={v.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} invalid={!!fe.bankIfsc} placeholder="HDFC0001234" className={BIG} /></Field>
            <Field label="Bank name" error={fe.bankName} labelClassName={LABEL}><Input icon="building" value={v.bankName} onChange={(e) => set("bankName", e.target.value)} className={BIG} /></Field>
            <Field label="UPI ID" error={fe.upiId} labelClassName={LABEL} className="sm:col-span-2"><Input icon="finance" value={v.upiId} onChange={(e) => set("upiId", e.target.value)} invalid={!!fe.upiId} placeholder="name@bank" className={BIG} /></Field>
            <p className="flex items-start gap-2 text-xs text-[#526581] sm:col-span-2"><Icon name="lock" className="mt-0.5 size-3.5 shrink-0 text-[#16a765]" />Visible only to you, TSB Finance and, if you have one, your vendor partner.</p>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-5">
            <PasswordWithMeter value={v.password} onChange={(x) => set("password", x)} error={fe.password} />
            <Review rows={[["Name", v.fullName], ["Email", v.email], ["Mobile", v.mobile], ["Location", [v.city, v.state].filter(Boolean).join(", ")], ["Languages", languages.filter((l) => v.languageIds.includes(l.id)).map((l) => l.name).join(", ")], ["Paid by", vendor ? vendor.name : "TSB (direct)"]]} />
          </div>
        )}
        <Nav step={step} last={last} busy={busy} onBack={() => w.setStep(step - 1)} onNext={next} />
      </div>
    </form>
  );
}

// ───────────────────────────── Vendor ─────────────────────────────

type VendorValues = { name: string; gstin: string; address: string; contactPerson: string; email: string; mobile: string; bankAccountName: string; bankAccountNumber: string; bankIfsc: string; bankName: string; password: string };
const VENDOR_STEPS: Step<keyof VendorValues>[] = [
  { title: "Company", hint: "Legal and tax details of your company.", keys: ["name", "gstin", "address"] },
  { title: "Contact", hint: "This person signs in to the vendor account.", keys: ["contactPerson", "email", "mobile"] },
  { title: "Bank", hint: "Optional now — TSB pays your company here.", keys: ["bankAccountName", "bankAccountNumber", "bankIfsc", "bankName"] },
  { title: "Account", hint: "You will sign in with the contact email and this password.", keys: ["password"] },
];
const VENDOR_TITLES = ["Company details", "Primary contact", "Bank details", "Secure your account"];

export function VendorWizard() {
  const router = useRouter();
  const w = useWizard<VendorValues>(
    { name: "", gstin: "", address: "", contactPerson: "", email: "", mobile: "", bankAccountName: "", bankAccountNumber: "", bankIfsc: "", bankName: "", password: "" },
    vendorRegisterSchema as unknown as ZodObject<ZodRawShape>,
    VENDOR_STEPS,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { v, set, fe, step } = w;
  const last = step === VENDOR_STEPS.length - 1;
  const next = () => w.check(step) && w.setStep(step + 1);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!last) return next();
    if (!w.check(step)) return;
    setBusy(true);
    setError(null);
    const r = await api("POST", "/api/auth/register/vendor", v);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      w.showServerErrors(r.error.fieldErrors ?? {});
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={submit} noValidate>
      <Stepper steps={VENDOR_STEPS} current={step} />
      <div className="mt-7">
        {error && <div className="mb-5"><Alert>{error}</Alert></div>}
        <StepHeader title={VENDOR_TITLES[step]} hint={VENDOR_STEPS[step].hint} />
        {step === 0 && (
          <div className={grid}>
            <Field label="Company name" required error={fe.name} labelClassName={LABEL}><Input icon="building" value={v.name} onChange={(e) => set("name", e.target.value)} invalid={!!fe.name} autoComplete="organization" className={BIG} /></Field>
            <Field label="GSTIN" error={fe.gstin} hint="Optional; 15 characters where applicable." labelClassName={LABEL}><Input icon="creditCard" value={v.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} invalid={!!fe.gstin} maxLength={15} className={BIG} /></Field>
            <Field label="Address" required error={fe.address} labelClassName={LABEL} className="sm:col-span-2"><Textarea rows={3} value={v.address} onChange={(e) => set("address", e.target.value)} invalid={!!fe.address} autoComplete="street-address" className="rounded-xl text-[15px]" /></Field>
          </div>
        )}
        {step === 1 && (
          <div className={grid}>
            <Field label="Contact person" required error={fe.contactPerson} labelClassName={LABEL} className="sm:col-span-2"><Input icon="user" value={v.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} invalid={!!fe.contactPerson} autoComplete="name" className={BIG} /></Field>
            <Field label="Email" required error={fe.email} labelClassName={LABEL}><Input icon="mail" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} invalid={!!fe.email} autoComplete="email" className={BIG} /></Field>
            <Field label="Mobile" required error={fe.mobile} labelClassName={LABEL}><Input icon="phone" type="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} invalid={!!fe.mobile} autoComplete="tel" className={BIG} /></Field>
          </div>
        )}
        {step === 2 && (
          <div className={grid}>
            <Field label="Account holder name" error={fe.bankAccountName} labelClassName={LABEL}><Input icon="user" value={v.bankAccountName} onChange={(e) => set("bankAccountName", e.target.value)} className={BIG} /></Field>
            <Field label="Account number" error={fe.bankAccountNumber} labelClassName={LABEL}><Input icon="creditCard" inputMode="numeric" value={v.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value)} invalid={!!fe.bankAccountNumber} autoComplete="off" className={BIG} /></Field>
            <Field label="IFSC" error={fe.bankIfsc} labelClassName={LABEL}><Input icon="building" value={v.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} invalid={!!fe.bankIfsc} placeholder="HDFC0001234" className={BIG} /></Field>
            <Field label="Bank name" error={fe.bankName} labelClassName={LABEL}><Input icon="building" value={v.bankName} onChange={(e) => set("bankName", e.target.value)} className={BIG} /></Field>
            <p className="flex items-start gap-2 text-xs text-[#526581] sm:col-span-2"><Icon name="lock" className="mt-0.5 size-3.5 shrink-0 text-[#16a765]" />Visible only to you and TSB Finance.</p>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-5">
            <PasswordWithMeter value={v.password} onChange={(x) => set("password", x)} error={fe.password} />
            <Review rows={[["Company", v.name], ["GSTIN", v.gstin], ["Contact", v.contactPerson], ["Email", v.email], ["Mobile", v.mobile], ["Bank", v.bankName]]} />
          </div>
        )}
        <Nav step={step} last={last} busy={busy} onBack={() => w.setStep(step - 1)} onNext={next} />
      </div>
    </form>
  );
}
