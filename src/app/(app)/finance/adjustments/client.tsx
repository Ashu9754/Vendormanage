"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { Icon } from "@/components/icons";
import { api, type FieldErrors } from "@/lib/client/api";

const TYPES: [string, string, "neg" | "pos" | "either"][] = [
  ["REWORK", "Rework adjustment (adds)", "pos"],
  ["REJECTED_WORK", "Rejected work (subtracts)", "neg"],
  ["ADVANCE", "Advance already given (subtracts)", "neg"],
  ["DEDUCTION", "Deduction (subtracts)", "neg"],
  ["CORRECTION", "Correction", "either"],
  ["REFUND", "Refund from recipient (subtracts)", "neg"],
  ["OTHER", "Other approved adjustment", "either"],
];

type Preset = { id: string; code: string; projectId: string; recipientType: string; candidateId: string | null; vendorId: string | null } | null;

export function AdjustmentForm({ projects, candidates, vendors, preset, open: openInitially }: { projects: { id: string; code: string; name: string }[]; candidates: { id: string; code: string; fullName: string }[]; vendors: { id: string; code: string; name: string }[]; preset: Preset; open: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(openInitially);
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = useState({ type: "DEDUCTION", amount: "", direction: "increase", reason: "", adjustmentDate: today, projectId: preset?.projectId ?? "", recipientType: preset?.recipientType ?? "CANDIDATE", candidateId: preset?.candidateId ?? "", vendorId: preset?.vendorId ?? "", payableId: preset?.id ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [ok, setOk] = useState<string | null>(null);
  if (!open) return <Button onClick={() => setOpen(true)}><Icon name="plus" />New adjustment</Button>;
  const kind = TYPES.find((t) => t[0] === v.type)?.[2];
  const save = async () => {
    setBusy(true);
    setError(null);
    setFe({});
    const r = await api<{ code: string }>("POST", "/api/finance/adjustments", { ...v, direction: kind === "either" ? v.direction : undefined, candidateId: v.recipientType === "CANDIDATE" ? v.candidateId : null, vendorId: v.recipientType === "VENDOR" ? v.vendorId : null, payableId: v.payableId || null });
    setBusy(false);
    if (!r.ok) {
      setFe(r.error.fieldErrors ?? {});
      return setError(r.error.message);
    }
    setOk(`${r.data.code} created — awaiting approval by another finance user.`);
    setV({ ...v, amount: "", reason: "" });
    router.refresh();
  };
  return (
    <Card title={`New adjustment${preset ? ` for ${preset.code}` : ""}`}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Type"><Select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Amount (positive)" error={fe.amount}><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} invalid={!!fe.amount} /></Field>
        {kind === "either" ? (
          <Field label="Direction" error={fe.direction}><Select value={v.direction} onChange={(e) => setV({ ...v, direction: e.target.value })}><option value="increase">Increase amount owed</option><option value="decrease">Decrease amount owed</option></Select></Field>
        ) : <div className="self-end pb-2 text-xs text-slate-500">{kind === "neg" ? "Reduces the amount owed" : "Adds to the amount owed"}</div>}
        <Field label="Project"><Select value={v.projectId} disabled={!!preset} onChange={(e) => setV({ ...v, projectId: e.target.value })}><option value="">Select…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</Select></Field>
        <Field label="Recipient type"><Select value={v.recipientType} disabled={!!preset} onChange={(e) => setV({ ...v, recipientType: e.target.value })}><option value="CANDIDATE">Candidate</option><option value="VENDOR">Vendor</option></Select></Field>
        {v.recipientType === "CANDIDATE" ? (
          <Field label="Candidate"><Select value={v.candidateId} disabled={!!preset} onChange={(e) => setV({ ...v, candidateId: e.target.value })}><option value="">Select…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.fullName}</option>)}</Select></Field>
        ) : (
          <Field label="Vendor"><Select value={v.vendorId} disabled={!!preset} onChange={(e) => setV({ ...v, vendorId: e.target.value })}><option value="">Select…</option>{vendors.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</Select></Field>
        )}
        <Field label="Date"><Input type="date" value={v.adjustmentDate} onChange={(e) => setV({ ...v, adjustmentDate: e.target.value })} /></Field>
        <Field label="Reason" error={fe.reason} className="sm:col-span-2"><Textarea rows={2} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} invalid={!!fe.reason} /></Field>
      </div>
      {!preset && <p className="mt-2 text-xs text-slate-500">Once approved it is applied to the recipient&apos;s open payment on that project, or to the next one generated.</p>}
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {ok && <div className="mt-3"><Alert tone="success">{ok}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Close</Button><Button onClick={save} loading={busy}>Submit for approval</Button></div>
    </Card>
  );
}

export function Decide({ id }: { id: string }) {
  const url = `/api/finance/adjustments/${id}/decision`;
  return (
    <span className="flex justify-end gap-1">
      <ConfirmAction label="Approve" variant="success" url={url} body={{ decision: "approve" }} title="Approve and apply this adjustment?" description="It changes the recipient's payable immediately (if one is open)." confirmLabel="Approve" confirmVariant="success" />
      <ConfirmAction label="Reject" variant="ghost" url={url} body={{ decision: "reject" }} withReason title="Reject this adjustment?" description="A reason is required." confirmLabel="Reject" confirmVariant="danger" />
    </span>
  );
}
