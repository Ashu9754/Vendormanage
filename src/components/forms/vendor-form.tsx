"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type FieldErrors } from "@/lib/client/api";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { Field, FormSection, Input, PasswordInput, Textarea } from "../ui/form";
import { CreatedPanel, type MailResult } from "./created-panel";

export interface VendorFormValues {
  name: string;
  contactPerson: string;
  email: string;
  mobile: string;
  address: string;
  gstin: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  password: string;
}

const empty: VendorFormValues = { name: "", contactPerson: "", email: "", mobile: "", address: "", gstin: "", bankAccountName: "", bankAccountNumber: "", bankIfsc: "", bankName: "", password: "" };

export function VendorForm({ mode, id, initial }: { mode: "register" | "create" | "edit" | "self"; id?: string; initial?: Partial<VendorFormValues> }) {
  const router = useRouter();
  const [v, setV] = useState<VendorFormValues>({ ...empty, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [created, setCreated] = useState<{ id: string; code: string; mail: MailResult } | null>(null);
  const set = <K extends keyof VendorFormValues>(k: K, val: VendorFormValues[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setFe((f) => (f[k as string] ? { ...f, [k]: undefined } : f)); // clear a field's error once edited
  };
  const self = mode === "self";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const payload: Record<string, unknown> = {
      contactPerson: v.contactPerson, mobile: v.mobile, address: v.address,
      bankAccountName: v.bankAccountName, bankAccountNumber: v.bankAccountNumber, bankIfsc: v.bankIfsc, bankName: v.bankName,
    };
    if (!self) Object.assign(payload, { name: v.name, email: v.email, gstin: v.gstin });
    if (mode === "register") payload.password = v.password;
    const url = mode === "register" ? "/api/auth/register/vendor" : mode === "create" ? "/api/vendors" : `/api/vendors/${id}`;
    const r = await api<{ vendor?: { id: string; code: string }; mail?: MailResult }>(mode === "register" || mode === "create" ? "POST" : "PATCH", url, payload);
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
    } else if (mode === "create" && r.data.vendor && r.data.mail) setCreated({ id: r.data.vendor.id, code: r.data.vendor.code, mail: r.data.mail });
    else {
      router.push(`/vendors/${id}`);
      router.refresh();
    }
  };

  if (created) return <CreatedPanel title="Vendor created" code={created.code} mail={created.mail} email={v.email} viewHref={`/vendors/${created.id}`} newHref="/vendors/new" />;

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="mb-6"><Alert>{error}</Alert></div>}
      <FormSection title="Company" description={self ? "Company name, email and GSTIN can only be changed by TSB admins." : "Legal and tax details of the vendor partner."}>
        <Field label="Vendor name" required error={fe.name}>
          <Input value={v.name} onChange={(e) => set("name", e.target.value)} disabled={self} invalid={!!fe.name} autoComplete="organization" />
        </Field>
        <Field label="GSTIN" error={fe.gstin} hint="Optional; 15 characters where applicable.">
          <Input value={v.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} disabled={self} invalid={!!fe.gstin} maxLength={15} />
        </Field>
        <Field label="Address" required error={fe.address} className="sm:col-span-2">
          <Textarea rows={2} value={v.address} onChange={(e) => set("address", e.target.value)} invalid={!!fe.address} autoComplete="street-address" />
        </Field>
      </FormSection>
      <FormSection title="Primary contact" description="This person signs in to the vendor account.">
        <Field label="Contact person" required error={fe.contactPerson}>
          <Input value={v.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} invalid={!!fe.contactPerson} autoComplete="name" />
        </Field>
        <Field label="Email" required error={fe.email}>
          <Input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} disabled={self} invalid={!!fe.email} autoComplete="email" />
        </Field>
        <Field label="Mobile" required error={fe.mobile}>
          <Input type="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} invalid={!!fe.mobile} autoComplete="tel" />
        </Field>
      </FormSection>
      <FormSection title="Bank details" description="Used for vendor payouts. Visible only to the vendor, Admin and Finance.">
        <Field label="Account holder name" error={fe.bankAccountName}>
          <Input value={v.bankAccountName} onChange={(e) => set("bankAccountName", e.target.value)} />
        </Field>
        <Field label="Account number" error={fe.bankAccountNumber}>
          <Input inputMode="numeric" value={v.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value)} invalid={!!fe.bankAccountNumber} autoComplete="off" />
        </Field>
        <Field label="IFSC" error={fe.bankIfsc}>
          <Input value={v.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} invalid={!!fe.bankIfsc} />
        </Field>
        <Field label="Bank name" error={fe.bankName}>
          <Input value={v.bankName} onChange={(e) => set("bankName", e.target.value)} />
        </Field>
      </FormSection>
      {mode === "register" && (
        <FormSection title="Account" description="You'll sign in with the contact email and this password.">
          <Field label="Password" required error={fe.password} hint="Min 8 characters with a letter and a number." className="sm:col-span-2">
            <PasswordInput value={v.password} onChange={(e) => set("password", e.target.value)} invalid={!!fe.password} autoComplete="new-password" />
          </Field>
        </FormSection>
      )}
      <div className="flex justify-end gap-2 pt-6">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={busy}>Cancel</Button>
        <Button type="submit" loading={busy}>{mode === "register" ? "Submit registration" : mode === "create" ? "Create vendor" : "Save changes"}</Button>
      </div>
    </form>
  );
}
