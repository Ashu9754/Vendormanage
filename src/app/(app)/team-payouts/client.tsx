"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api, type FieldErrors } from "@/lib/client/api";

/** Inline editor for the vendor's team rate on one assignment. */
export function TeamRateCell({ id, rate, disabled }: { id: string; rate: string | null; disabled?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(rate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = v.trim() !== (rate ?? "");
  const save = async () => {
    setBusy(true);
    setError(null);
    const r = await api("POST", `/api/team-payouts/rates/${id}`, { teamRate: v.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.error.fieldErrors?.teamRate?.[0] ?? r.error.message);
    setSaved(true);
    router.refresh();
  };
  return (
    <div className="min-w-44">
      <div className="flex items-center gap-2">
        <div className="relative w-28">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
          <Input
            aria-label="Team rate"
            inputMode="decimal"
            placeholder="Not set"
            value={v}
            disabled={disabled}
            onChange={(e) => { setV(e.target.value); setSaved(false); }}
            onKeyDown={(e) => e.key === "Enter" && dirty && save()}
            invalid={!!error}
            className="pl-7"
          />
        </div>
        {dirty ? <Button size="sm" onClick={save} loading={busy} disabled={disabled}>Save</Button> : saved ? <span className="text-xs font-medium text-emerald-600">Saved</span> : null}
      </div>
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

export function TeamPaymentForm({ team }: { team: { id: string; code: string; fullName: string; pending: string }[] }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const blank = { candidateId: "", amount: "", paidOn: today, method: "UPI", reference: "", note: "" };
  const [v, setV] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [ok, setOk] = useState<string | null>(null);
  const member = team.find((t) => t.id === v.candidateId);
  const save = async () => {
    setBusy(true);
    setError(null);
    setFe({});
    setOk(null);
    const r = await api("POST", "/api/team-payouts/payments", v);
    setBusy(false);
    if (!r.ok) {
      setFe(r.error.fieldErrors ?? {});
      return setError(r.error.message);
    }
    setOk(`Payment of ₹${v.amount} to ${member?.fullName ?? "team member"} recorded. They have been notified.`);
    setV({ ...blank, method: v.method });
    router.refresh();
  };
  return (
    <Card title="Record a payment">
      <p className="mb-4 text-sm text-slate-500">Record money you paid to a team member. They see it on their My Earnings page.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Team member" required error={fe.candidateId}>
          <Select value={v.candidateId} onChange={(e) => setV({ ...v, candidateId: e.target.value })} invalid={!!fe.candidateId}>
            <option value="">Select…</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.fullName} ({t.code})</option>)}
          </Select>
        </Field>
        <Field label="Amount (₹)" required error={fe.amount} hint={member ? `Pending: ₹${member.pending}` : undefined}>
          <Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} invalid={!!fe.amount} />
        </Field>
        <Field label="Paid on" required error={fe.paidOn}>
          <Input type="date" max={today} value={v.paidOn} onChange={(e) => setV({ ...v, paidOn: e.target.value })} invalid={!!fe.paidOn} />
        </Field>
        <Field label="Method" error={fe.method}>
          <Select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>
            {["UPI", "Bank transfer", "Cash", "Cheque", "Other"].map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Reference / UTR" error={fe.reference}>
          <Input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} />
        </Field>
        <Field label="Note" error={fe.note}>
          <Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </Field>
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {ok && <div className="mt-3"><Alert tone="success">{ok}</Alert></div>}
      <div className="mt-4 flex justify-end"><Button onClick={save} loading={busy} disabled={team.length === 0}>Record payment</Button></div>
    </Card>
  );
}
