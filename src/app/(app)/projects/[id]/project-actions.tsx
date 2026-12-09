"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CandidatePicker } from "@/components/forms/candidate-picker";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Icon } from "@/components/icons";
import { api, type FieldErrors } from "@/lib/client/api";
import { humanize } from "@/lib/format";

const VERB: Record<string, string> = { ACTIVE: "Activate", ON_HOLD: "Put on hold", COMPLETED: "Mark completed", CANCELLED: "Cancel project", ARCHIVED: "Archive" };

export function ProjectStatusActions({ id, name, transitions, canDelete }: { id: string; name: string; transitions: string[]; canDelete: boolean }) {
  return (
    <>
      {transitions.map((s) => (
        <ConfirmAction
          key={s}
          label={VERB[s] ?? humanize(s)}
          variant={s === "ACTIVE" ? "success" : s === "CANCELLED" ? "danger" : "secondary"}
          url={`/api/projects/${id}/status`}
          body={{ status: s }}
          title={`${VERB[s] ?? humanize(s)}: ${name}?`}
          description={
            s === "ARCHIVED" ? "Archived projects are read-only and cannot be reopened." : s === "CANCELLED" ? "Assignments can no longer be changed on a cancelled project." : `The project status will change to ${humanize(s)}.`
          }
          confirmLabel={VERB[s] ?? "Confirm"}
          confirmVariant={s === "CANCELLED" || s === "ARCHIVED" ? "danger" : "primary"}
        />
      ))}
      {canDelete && (
        <ConfirmAction label="Delete" icon={<Icon name="trash" className="size-3.5" />} variant="ghost" method="DELETE" url={`/api/projects/${id}`} redirectTo="/projects" title={`Delete draft ${name}?`} description="This draft has no assignments and will be permanently deleted. Its project ID will not be reused." confirmLabel="Delete" confirmVariant="danger" />
      )}
    </>
  );
}

export function AssignVendor({ projectId, vendors }: { projectId: string; vendors: { id: string; code: string; name: string }[] }) {
  const router = useRouter();
  const [vendorId, setVendorId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    const r = await api("POST", `/api/projects/${projectId}/vendors`, { vendorId });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setVendorId("");
    router.refresh();
  };
  return (
    <div className="space-y-2 border-b border-slate-100 p-4">
      <div className="flex gap-2">
        <Select value={vendorId} onChange={(e) => setVendorId(e.target.value)} aria-label="Vendor to assign" className="flex-1">
          <option value="">{vendors.length ? "Select an active vendor…" : "No more active vendors to assign"}</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.code})</option>)}
        </Select>
        <Button size="md" onClick={save} loading={busy} disabled={!vendorId}>Assign</Button>
      </div>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

type Opt = { id: string; name: string };

/**
 * Individual assignment: one candidate × language × work type, with its own
 * external platform ID and optional rate overrides. A candidate can receive
 * several assignments on the same project (e.g. Hindi and Bengali).
 */
export function AssignCandidate({ projectId, languages, workTypes, platforms, defaultPlatformId, showRates, showClientRate = false }: { projectId: string; languages: Opt[]; workTypes: Opt[]; platforms: Opt[]; defaultPlatformId: string | null; showRates: boolean; showClientRate?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Parameters<Parameters<typeof CandidatePicker>[0]["onChange"]>[0]>(null);
  const init = { languageId: languages.length === 1 ? languages[0].id : "", workTypeId: workTypes.length === 1 ? workTypes[0].id : "", platformId: defaultPlatformId ?? "", externalCandidateId: "", assignmentDate: new Date().toISOString().slice(0, 10), candidateRate: "", vendorRate: "", clientBillingRate: "" };
  const [v, setV] = useState(init);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const set = (k: keyof typeof init, val: string) => {
    setV((s) => ({ ...s, [k]: val }));
    setFe((f) => ({ ...f, [k]: undefined }));
  };
  if (!open) return <div className="border-b border-slate-100 p-4"><Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Icon name="plus" className="size-3.5" />Assign candidate</Button></div>;
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    setError(null);
    setFe({});
    const r = await api<{ code: string }>("POST", `/api/projects/${projectId}/candidates`, { candidateId: sel.id, ...v });
    setBusy(false);
    if (!r.ok) {
      setFe(r.error.fieldErrors ?? {});
      return setError(r.error.message);
    }
    setOpen(false);
    setSel(null);
    setV(init);
    router.refresh();
  };
  return (
    <div className="space-y-3 border-b border-slate-100 bg-slate-50/50 p-4">
      <Field label="Candidate" required error={fe.candidateId}>
        <CandidatePicker value={sel} onChange={setSel} placeholder="Search active candidates…" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Language" required error={fe.languageId}>
          <Select value={v.languageId} onChange={(e) => set("languageId", e.target.value)} invalid={!!fe.languageId}>
            <option value="">Select…</option>
            {languages.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="Work type" required error={fe.workTypeId}>
          <Select value={v.workTypeId} onChange={(e) => set("workTypeId", e.target.value)} invalid={!!fe.workTypeId}>
            <option value="">Select…</option>
            {workTypes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="External platform" required error={fe.platformId}>
          <Select value={v.platformId} onChange={(e) => set("platformId", e.target.value)} invalid={!!fe.platformId}>
            <option value="">Select…</option>
            {platforms.map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === defaultPlatformId ? " (project default)" : ""}</option>)}
          </Select>
        </Field>
        <Field label="External candidate ID" error={fe.externalCandidateId} hint="Optional. Saved exactly as you enter it; you can add it later.">
          <Input value={v.externalCandidateId} onChange={(e) => set("externalCandidateId", e.target.value)} invalid={!!fe.externalCandidateId} maxLength={64} />
        </Field>
        <Field label="Assignment date" error={fe.assignmentDate}>
          <Input type="date" value={v.assignmentDate} onChange={(e) => set("assignmentDate", e.target.value)} invalid={!!fe.assignmentDate} />
        </Field>
      </div>
      {showRates && (
        <details className="rounded-md bg-white p-3 ring-1 ring-slate-200">
          <summary className="cursor-pointer text-xs font-medium text-slate-600">Rate overrides (optional — leave blank to use the project rates)</summary>
          <div className={`mt-3 grid gap-3 ${showClientRate ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            {(showClientRate ? (["candidateRate", "vendorRate", "clientBillingRate"] as const) : (["candidateRate", "vendorRate"] as const)).map((k) => (
              <Field key={k} label={k === "candidateRate" ? "Candidate rate" : k === "vendorRate" ? "Vendor rate" : "Client billing rate"} error={fe[k]}>
                <Input type="number" min={0} step="0.01" value={v[k]} onChange={(e) => set(k, e.target.value)} invalid={!!fe[k]} />
              </Field>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">A vendor partner&apos;s team member is paid by their vendor at the vendor&apos;s own rate; the candidate rate does not apply to them.</p>
        </details>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => { setOpen(false); setError(null); setFe({}); }}>Cancel</Button>
        <Button size="sm" onClick={save} loading={busy} disabled={!sel}>Assign</Button>
      </div>
    </div>
  );
}

export function AssignmentStatus({ url, status, label }: { url: string; status: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (next: string) => {
    if (next === status) return;
    if (next === "REMOVED" && !window.confirm(`Remove ${label} from this project?`)) return;
    setBusy(true);
    setError(null);
    const r = await api("PATCH", url, { status: next });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  };
  return (
    <div>
      <select value={status} disabled={busy} onChange={(e) => change(e.target.value)} aria-label={`Status for ${label}`} className="h-8 rounded-[var(--radius-control)] border-0 py-0 pl-2 pr-7 text-xs ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none">
        {["ASSIGNED", "ACTIVE", "COMPLETED", "REMOVED"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
      </select>
      {error && <p className="mt-1 max-w-56 whitespace-normal text-xs text-red-600">{error}</p>}
    </div>
  );
}
