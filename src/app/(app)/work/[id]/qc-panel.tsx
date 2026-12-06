"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api } from "@/lib/client/api";
import { humanize } from "@/lib/format";

const META: Record<string, { label: string; qty?: string; remarks?: "required" | "optional"; tone?: "primary" | "danger" | "success" | "secondary"; adjust?: boolean }> = {
  review: { label: "Start review", remarks: "optional", tone: "secondary" },
  qc_pending: { label: "Mark QC pending", remarks: "optional", tone: "secondary" },
  approve: { label: "Approve", qty: "Approved quantity (default: all submitted)", remarks: "optional", tone: "success" },
  partial_approve: { label: "Partially approve", qty: "Approved quantity", remarks: "required", tone: "primary" },
  reject: { label: "Reject", remarks: "required", tone: "danger" },
  require_rework: { label: "Require rework", qty: "Rework quantity", remarks: "required", tone: "secondary" },
  submit_rework: { label: "Submit rework", qty: "Reworked quantity", remarks: "optional", tone: "primary" },
  approve_rework: { label: "Approve rework", qty: "Approved rework quantity", remarks: "optional", tone: "success" },
  final_approve: { label: "Final approve", qty: "Final approved quantity (default: approved)", remarks: "optional", tone: "success" },
  hold: { label: "Put on hold", remarks: "required", tone: "secondary" },
  resume: { label: "Resume", remarks: "optional", tone: "primary" },
  payment_pending: { label: "Mark payment pending", remarks: "optional", tone: "secondary" },
  payment_processing: { label: "Mark payment processing", remarks: "optional", tone: "secondary" },
  paid: { label: "Mark paid", remarks: "optional", tone: "success" },
  adjust: { label: "Adjust", remarks: "required", tone: "secondary", adjust: true },
};

export function QcPanel({ id, status, actions, submitted, approved, rework }: { id: string; status: string; actions: string[]; submitted: string; approved: string; rework: string }) {
  const router = useRouter();
  const [action, setAction] = useState<string | null>(null);
  const [qty, setQty] = useState("");
  const [remarks, setRemarks] = useState("");
  const [finalQty, setFinalQty] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!actions.length)
    return (
      <Card title="QC actions">
        <p className="text-sm text-slate-500">No actions available for you while this record is {humanize(status).toLowerCase()}.</p>
      </Card>
    );
  const m = action ? META[action] : null;
  const run = async () => {
    if (!action) return;
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { action };
    if (qty) body.quantity = qty;
    if (remarks) body.remarks = remarks;
    if (finalQty) body.finalApprovedQty = finalQty;
    if (amount) body.clientAmount = amount;
    const r = await api("POST", `/api/work/${id}/actions`, body);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setAction(null);
    setQty("");
    setRemarks("");
    setFinalQty("");
    setAmount("");
    router.refresh();
  };
  return (
    <Card title="QC actions">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button key={a} size="sm" variant={action === a ? "primary" : "secondary"} onClick={() => { setAction(a); setError(null); }}>{META[a]?.label ?? humanize(a)}</Button>
        ))}
      </div>
      {m && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">Submitted {submitted} · approved {approved} · rework {rework}</p>
          {m.qty && <Field label={m.qty}><Input type="number" min={0} step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>}
          {m.adjust && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Final approved qty"><Input type="number" min={0} step="0.01" value={finalQty} onChange={(e) => setFinalQty(e.target.value)} /></Field>
              <Field label="Client amount"><Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            </div>
          )}
          <Field label={`Remarks${m.remarks === "required" ? " (required)" : ""}`}><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          {error && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAction(null)}>Cancel</Button>
            <Button size="sm" variant={m.tone === "danger" ? "danger" : m.tone === "success" ? "success" : "primary"} loading={busy} onClick={run}>{m.label}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
