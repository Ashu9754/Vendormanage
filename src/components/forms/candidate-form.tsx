"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type FieldErrors } from "@/lib/client/api";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { Field, MultiSelect, FormSection, Input, PasswordInput, Select, TagInput } from "../ui/form";
import { CreatedPanel, type MailResult } from "./created-panel";

type Opt = { id: string; name: string };
export type CandidateFormMode = "register" | "create" | "edit" | "self";

export interface CandidateFormValues {
  fullName: string;
  email: string;
  mobile: string;
  state: string;
  city: string;
  languageIds: string[];
  skills: string[];
  experienceYears: string;
  vendorId: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  upiId: string;
  password: string;
}

const empty: CandidateFormValues = {
  fullName: "", email: "", mobile: "", state: "", city: "", languageIds: [], skills: [], experienceYears: "0",
  vendorId: "", bankAccountName: "", bankAccountNumber: "", bankIfsc: "", bankName: "", upiId: "", password: "",
};

export function CandidateForm({
  mode,
  id,
  initial,
  languages,
  vendors,
  showVendor = false,
}: {
  mode: CandidateFormMode;
  id?: string;
  initial?: Partial<CandidateFormValues>;
  languages: Opt[];
  vendors: { id: string; code: string; name: string }[];
  showVendor?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState<CandidateFormValues>({ ...empty, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [created, setCreated] = useState<{ id: string; code: string; mail: MailResult } | null>(null);
  const set = <K extends keyof CandidateFormValues>(k: K, val: CandidateFormValues[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setFe((f) => (f[k as string] ? { ...f, [k]: undefined } : f)); // clear a field's error once edited
  };

  const self = mode === "self";
  const editingIdentity = !self; // name/email editable by admin, on create and on register

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const payload: Record<string, unknown> = {
      fullName: v.fullName, mobile: v.mobile, state: v.state, city: v.city, languageIds: v.languageIds, skills: v.skills,
      experienceYears: v.experienceYears, bankAccountName: v.bankAccountName, bankAccountNumber: v.bankAccountNumber,
      bankIfsc: v.bankIfsc, bankName: v.bankName, upiId: v.upiId,
    };
    if (!self) payload.email = v.email;
    if (showVendor) payload.vendorId = v.vendorId || null;
    if (mode === "register") payload.password = v.password;

    const url = mode === "register" ? "/api/auth/register/candidate" : mode === "create" ? "/api/candidates" : `/api/candidates/${id}`;
    const r = await api<{ candidate?: { id: string; code: string }; mail?: MailResult; code?: string }>(
      mode === "register" || mode === "create" ? "POST" : "PATCH",
      url,
      payload,
    );
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (mode === "register") {
      router.replace("/dashboard");
      router.refresh();
    } else if (mode === "create" && r.data.candidate && r.data.mail) {
      setCreated({ id: r.data.candidate.id, code: r.data.candidate.code, mail: r.data.mail });
    } else {
      router.push(self ? "/profile" : `/candidates/${id}`);
      router.refresh();
    }
  };

  if (created)
    return <CreatedPanel title="Candidate created" code={created.code} mail={created.mail} email={v.email} viewHref={`/candidates/${created.id}`} newHref="/candidates/new" />;

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="mb-6"><Alert>{error}</Alert></div>}
      <FormSection title="Personal details" description="Basic identity and contact information.">
        <Field label="Full name" required error={fe.fullName}>
          <Input value={v.fullName} onChange={(e) => set("fullName", e.target.value)} invalid={!!fe.fullName} autoComplete="name" />
        </Field>
        <Field label="Email" required error={fe.email} hint={self ? "Contact an admin to change your email." : undefined}>
          <Input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} disabled={!editingIdentity} invalid={!!fe.email} autoComplete="email" />
        </Field>
        <Field label="Mobile number" required error={fe.mobile}>
          <Input type="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} invalid={!!fe.mobile} placeholder="+91 98765 43210" autoComplete="tel" />
        </Field>
        <Field label="Experience (years)" error={fe.experienceYears}>
          <Input type="number" min={0} max={60} step={0.5} value={v.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} invalid={!!fe.experienceYears} />
        </Field>
        <Field label="State" required error={fe.state}>
          <Input value={v.state} onChange={(e) => set("state", e.target.value)} invalid={!!fe.state} />
        </Field>
        <Field label="City" required error={fe.city}>
          <Input value={v.city} onChange={(e) => set("city", e.target.value)} invalid={!!fe.city} />
        </Field>
      </FormSection>

      <FormSection title="Skills & languages" description="Used to match candidates to projects.">
        <Field label="Preferred languages" required error={fe.languageIds} className="sm:col-span-2">
          <MultiSelect options={languages} value={v.languageIds} onChange={(x) => set("languageIds", x)} invalid={!!fe.languageIds} placeholder="Select languages" />
        </Field>
        <Field label="Skills" error={fe.skills} hint="Press Enter after each skill." className="sm:col-span-2">
          <TagInput value={v.skills} onChange={(x) => set("skills", x)} placeholder="e.g. Transcription, Annotation" />
        </Field>
        {showVendor && (
          <Field label="Vendor partner" error={fe.vendorId} hint="Leave empty if working directly with TSB." className="sm:col-span-2">
            <Select value={v.vendorId} onChange={(e) => set("vendorId", e.target.value)}>
              <option value="">Direct (no vendor)</option>
              {vendors.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </Select>
          </Field>
        )}
      </FormSection>

      <FormSection title="Payment details" description="Bank account or UPI for payouts. Visible only to you, Admin and Finance.">
        <Field label="Account holder name" error={fe.bankAccountName}>
          <Input value={v.bankAccountName} onChange={(e) => set("bankAccountName", e.target.value)} />
        </Field>
        <Field label="Account number" error={fe.bankAccountNumber}>
          <Input inputMode="numeric" value={v.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value)} invalid={!!fe.bankAccountNumber} autoComplete="off" />
        </Field>
        <Field label="IFSC" error={fe.bankIfsc}>
          <Input value={v.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} invalid={!!fe.bankIfsc} placeholder="HDFC0001234" />
        </Field>
        <Field label="Bank name" error={fe.bankName}>
          <Input value={v.bankName} onChange={(e) => set("bankName", e.target.value)} />
        </Field>
        <Field label="UPI ID" error={fe.upiId}>
          <Input value={v.upiId} onChange={(e) => set("upiId", e.target.value)} invalid={!!fe.upiId} placeholder="name@bank" />
        </Field>
      </FormSection>

      {mode === "register" && (
        <FormSection title="Account" description="You'll sign in with your email and this password.">
          <Field label="Password" required error={fe.password} hint="Min 8 characters with a letter and a number." className="sm:col-span-2">
            <PasswordInput value={v.password} onChange={(e) => set("password", e.target.value)} invalid={!!fe.password} autoComplete="new-password" />
          </Field>
        </FormSection>
      )}

      <div className="flex justify-end gap-2 pt-6">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {mode === "register" ? "Submit registration" : mode === "create" ? "Create candidate" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
