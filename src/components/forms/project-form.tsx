"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type FieldErrors } from "@/lib/client/api";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { ChipSelect, Field, MultiSelect, FormSection, Input, Select, Textarea } from "../ui/form";

type Opt = { id: string; name: string };
export interface ProjectFormValues {
  name: string;
  clientId: string;
  platformId: string;
  category: string;
  description: string;
  instructions: string;
  languageIds: string[];
  workTypeIds: string[];
  startDate: string;
  endDate: string;
  currency: string;
  candidateRate: string;
  vendorRate: string;
  clientBillingRate: string;
  managerIds: string[];
  status: "DRAFT" | "ACTIVE";
}

const empty: ProjectFormValues = {
  name: "", clientId: "", platformId: "", category: "", description: "", instructions: "", languageIds: [], workTypeIds: [],
  startDate: "", endDate: "", currency: "INR", candidateRate: "", vendorRate: "", clientBillingRate: "", managerIds: [], status: "DRAFT",
};

export function ProjectForm({
  mode, id, initial, clients, platforms, languages, workTypes, managers, lockedManagerId, showBilling = false,
}: {
  mode: "create" | "edit"; id?: string; initial?: Partial<ProjectFormValues>;
  clients: Opt[]; platforms: Opt[]; languages: Opt[]; workTypes: Opt[]; managers: Opt[]; lockedManagerId?: string;
  /** Only the Super Admin sees and sets the client billing rate. */
  showBilling?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState<ProjectFormValues>({ ...empty, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const set = <K extends keyof ProjectFormValues>(k: K, val: ProjectFormValues[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setFe((f) => (f[k as string] ? { ...f, [k]: undefined } : f)); // clear a field's error once edited
  };

  const margin = Number(v.clientBillingRate) - Number(v.vendorRate);
  const showMarginWarning = showBilling && v.clientBillingRate !== "" && v.vendorRate !== "" && margin < 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const { status, clientBillingRate, ...rest } = v;
    const payload = { ...rest, ...(showBilling ? { clientBillingRate } : {}), platformId: v.platformId || null, ...(mode === "create" ? { status } : {}) };
    const r = await api<{ id: string }>(mode === "create" ? "POST" : "PATCH", mode === "create" ? "/api/projects" : `/api/projects/${id}`, payload);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    router.push(`/projects/${r.data.id}`);
    router.refresh();
  };

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="mb-6"><Alert>{error}</Alert></div>}
      <FormSection title="Overview" description="What the project is and who it's for. A permanent TSB-PRJ ID is assigned on creation.">
        <Field label="Project name" required error={fe.name} className="sm:col-span-2">
          <Input value={v.name} onChange={(e) => set("name", e.target.value)} invalid={!!fe.name} />
        </Field>
        <Field label="Client" required error={fe.clientId} hint={clients.length === 0 ? "No clients yet — an admin can add them under Master Data." : undefined}>
          <Select value={v.clientId} onChange={(e) => set("clientId", e.target.value)} invalid={!!fe.clientId}>
            <option value="">Select client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="External platform" error={fe.platformId}>
          <Select value={v.platformId} onChange={(e) => set("platformId", e.target.value)}>
            <option value="">None</option>
            {platforms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Category" required error={fe.category}>
          <Input value={v.category} onChange={(e) => set("category", e.target.value)} invalid={!!fe.category} placeholder="e.g. Speech, Vision, NLP" />
        </Field>
        {mode === "create" && (
          <Field label="Initial status" error={fe.status}>
            <Select value={v.status} onChange={(e) => set("status", e.target.value as "DRAFT" | "ACTIVE")}>
              <option value="DRAFT">Draft</option>
              <option value="ACTIVE">Active</option>
            </Select>
          </Field>
        )}
        <Field label="Description" error={fe.description} className="sm:col-span-2">
          <Textarea rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
      </FormSection>

      <FormSection title="Scope" description="Languages and work types covered. Multiple selections allowed.">
        <Field label="Languages" required error={fe.languageIds} className="sm:col-span-2">
          <MultiSelect options={languages} value={v.languageIds} onChange={(x) => set("languageIds", x)} invalid={!!fe.languageIds} placeholder="Select languages" />
        </Field>
        <Field label="Work types" required error={fe.workTypeIds} className="sm:col-span-2">
          <ChipSelect options={workTypes} value={v.workTypeIds} onChange={(x) => set("workTypeIds", x)} invalid={!!fe.workTypeIds} />
        </Field>
        <Field label="Start date" error={fe.startDate}>
          <Input type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} invalid={!!fe.startDate} />
        </Field>
        <Field label="End date" error={fe.endDate}>
          <Input type="date" value={v.endDate} onChange={(e) => set("endDate", e.target.value)} invalid={!!fe.endDate} min={v.startDate || undefined} />
        </Field>
        <Field label="Instructions" error={fe.instructions} hint="Shown to assigned vendors and candidates." className="sm:col-span-2">
          <Textarea rows={6} value={v.instructions} onChange={(e) => set("instructions", e.target.value)} />
        </Field>
      </FormSection>

      <FormSection title="Rates" description={showBilling ? "Per-unit rates. Candidates see only the candidate rate; vendors also see the vendor rate. Only the Super Admin sees the client billing rate." : "Per-unit rates. Candidates see only the candidate rate; vendors also see the vendor rate."}>
        <Field label="Currency" error={fe.currency}>
          <Select value={v.currency} onChange={(e) => set("currency", e.target.value)}>
            {["INR", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <div className="hidden sm:block" />
        <Field label="Candidate rate" required error={fe.candidateRate}>
          <Input type="number" min={0} step="0.01" inputMode="decimal" value={v.candidateRate} onChange={(e) => set("candidateRate", e.target.value)} invalid={!!fe.candidateRate} />
        </Field>
        <Field label="Vendor rate" required error={fe.vendorRate}>
          <Input type="number" min={0} step="0.01" inputMode="decimal" value={v.vendorRate} onChange={(e) => set("vendorRate", e.target.value)} invalid={!!fe.vendorRate} />
        </Field>
        {showBilling && (
          <Field label="Client billing rate" required error={fe.clientBillingRate}>
            <Input type="number" min={0} step="0.01" inputMode="decimal" value={v.clientBillingRate} onChange={(e) => set("clientBillingRate", e.target.value)} invalid={!!fe.clientBillingRate} />
          </Field>
        )}
        {showMarginWarning && <div className="sm:col-span-2"><Alert tone="warning">Client billing rate is lower than the vendor rate — this project would run at a loss.</Alert></div>}
      </FormSection>

      <FormSection title="Project managers" description="The first selected manager is the primary PM. Managers can edit the project and manage assignments.">
        <Field label="Managers" required error={fe.managerIds} className="sm:col-span-2">
          <ChipSelect
            options={managers}
            value={v.managerIds}
            onChange={(x) => set("managerIds", lockedManagerId && !x.includes(lockedManagerId) ? [lockedManagerId, ...x] : x)}
            invalid={!!fe.managerIds}
          />
        </Field>
      </FormSection>

      <div className="flex justify-end gap-2 pt-6">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={busy}>Cancel</Button>
        <Button type="submit" loading={busy}>{mode === "create" ? "Create project" : "Save changes"}</Button>
      </div>
    </form>
  );
}
