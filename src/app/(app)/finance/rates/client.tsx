"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { Icon } from "@/components/icons";
import { api, type FieldErrors } from "@/lib/client/api";
import { plural } from "@/lib/format";

type Opt = { id: string; name: string };
const UNITS: [string, string][] = [
  ["PER_APPROVED_HOUR", "Per approved hour"], ["PER_HOUR", "Per hour"], ["PER_PAIR_HOUR", "Per pair hour"], ["PER_TASK", "Per task"], ["PER_IMAGE", "Per image"],
  ["PER_VIDEO", "Per video"], ["PER_PAGE", "Per page"], ["PER_APPROVED_UNIT", "Per approved unit"], ["FIXED_AMOUNT", "Fixed amount (per work record)"], ["PERCENTAGE", "Percentage of client amount"], ["OTHER", "Other unit…"],
];

export function RateForm({ projects }: { projects: { id: string; code: string; name: string; languages: Opt[]; workTypes: Opt[] }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = useState({ projectId: "", recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", unitLabel: "", amount: "", languageId: "", workTypeId: "", assignmentCode: "", effectiveFrom: today, effectiveTo: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [ok, setOk] = useState<string | null>(null);
  if (!open) return <Button onClick={() => setOpen(true)}><Icon name="plus" />New rate</Button>;
  const p = projects.find((x) => x.id === v.projectId);
  const save = async () => {
    setBusy(true);
    setError(null);
    setFe({});
    let assignmentId: string | null = null;
    if (v.assignmentCode.trim()) {
      const a = await api<{ items: { id: string; code: string }[] }>("GET", `/api/external-ids?projectId=${v.projectId}&q=${encodeURIComponent(v.assignmentCode.trim())}&pageSize=5`);
      assignmentId = a.ok ? a.data.items.find((x) => x.code.toUpperCase() === v.assignmentCode.trim().toUpperCase())?.id ?? null : null;
      if (!assignmentId) {
        setBusy(false);
        return setError(`Assignment ${v.assignmentCode} was not found on this project.`);
      }
    }
    const r = await api<{ card: { code: string }; recalculated: number }>("POST", "/api/finance/rates", {
      projectId: v.projectId, recipientType: v.recipientType, unit: v.unit, unitLabel: v.unitLabel || null, amount: v.amount,
      languageId: v.languageId || null, workTypeId: v.workTypeId || null, assignmentId, effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo || null, notes: v.notes || null,
    });
    setBusy(false);
    if (!r.ok) {
      setFe(r.error.fieldErrors ?? {});
      return setError(r.error.message);
    }
    setOk(`${r.data.card.code} created. ${plural(r.data.recalculated, "work record")} recalculated.`);
    router.refresh();
  };
  return (
    <Card title="New rate card">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Project" required><Select value={v.projectId} onChange={(e) => setV({ ...v, projectId: e.target.value, languageId: "", workTypeId: "" })}><option value="">Select…</option>{projects.map((x) => <option key={x.id} value={x.id}>{x.code} — {x.name}</option>)}</Select></Field>
        <Field label="Recipient" required><Select value={v.recipientType} onChange={(e) => setV({ ...v, recipientType: e.target.value })}><option value="CANDIDATE">Candidate</option><option value="VENDOR">Vendor</option><option value="CLIENT">Client (billing)</option></Select></Field>
        <Field label="Unit" required><Select value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })}>{UNITS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {v.unit === "OTHER" ? <Field label="Unit name" error={fe.unitLabel}><Input value={v.unitLabel} onChange={(e) => setV({ ...v, unitLabel: e.target.value })} placeholder="e.g. utterance" /></Field> : <div />}
        <Field label={v.unit === "PERCENTAGE" ? "Percent" : "Amount (INR)"} required error={fe.amount}><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} invalid={!!fe.amount} /></Field>
        <Field label="Language (optional)"><Select value={v.languageId} disabled={!p} onChange={(e) => setV({ ...v, languageId: e.target.value })}><option value="">All languages</option>{p?.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Work type (optional)"><Select value={v.workTypeId} disabled={!p} onChange={(e) => setV({ ...v, workTypeId: e.target.value })}><option value="">All work types</option>{p?.workTypes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Assignment ID (optional)" hint="e.g. ASN-00012 — overrides language/work type"><Input value={v.assignmentCode} onChange={(e) => setV({ ...v, assignmentCode: e.target.value })} /></Field>
        <Field label="Effective from" required error={fe.effectiveFrom}><Input type="date" value={v.effectiveFrom} onChange={(e) => setV({ ...v, effectiveFrom: e.target.value })} /></Field>
        <Field label="Effective to (optional)"><Input type="date" value={v.effectiveTo} min={v.effectiveFrom} onChange={(e) => setV({ ...v, effectiveTo: e.target.value })} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">If a card for exactly this scope is already open on that date, it is closed the day before (history kept). Work dated on/after the new date is recalculated; approved or paid amounts are never rewritten — differences become adjustments for approval.</p>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {ok && <div className="mt-3"><Alert tone="success">{ok}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Close</Button><Button onClick={save} loading={busy} disabled={!v.projectId || !v.amount}>Create rate card</Button></div>
    </Card>
  );
}

export function RetireRate({ id, code }: { id: string; code: string }) {
  return <ConfirmAction label="Retire" variant="ghost" url={`/api/finance/rates/${id}/retire`} title={`Retire ${code}?`} description="The card stays in history but no longer applies. Affected work is recalculated (paid amounts are protected)." confirmLabel="Retire" confirmVariant="danger" />;
}
