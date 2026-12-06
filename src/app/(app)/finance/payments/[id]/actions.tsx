"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api, type FieldErrors } from "@/lib/client/api";

export function PaymentActions({ id, status, canManage, canApprove }: { id: string; status: string; canManage: boolean; canApprove: boolean }) {
  const url = `/api/finance/payables/${id}/actions`;
  return (
    <>
      {canApprove && ["PENDING", "ADJUSTED"].includes(status) && <ConfirmAction label="Approve" variant="success" url={url} body={{ action: "approve" }} title="Approve this payment?" description="Approved payments can be paid and added to batches." confirmLabel="Approve" confirmVariant="success" />}
      {canManage && !["PAID", "CANCELLED", "ON_HOLD"].includes(status) && <ConfirmAction label="Hold" url={url} body={{ action: "hold" }} withReason title="Put this payment on hold?" description="A reason is required." confirmLabel="Hold" />}
      {canManage && status === "ON_HOLD" && <ConfirmAction label="Release hold" url={url} body={{ action: "release" }} title="Release this payment?" confirmLabel="Release" />}
      {canManage && !["PAID", "CANCELLED", "PARTIALLY_PAID"].includes(status) && <ConfirmAction label="Cancel" variant="ghost" url={url} body={{ action: "cancel" }} withReason title="Cancel this payment?" description="Only possible before any payment is recorded. Its work lines return to the unbilled pool and can be regenerated. A reason is required." confirmLabel="Cancel payment" confirmVariant="danger" />}
    </>
  );
}

export function RecordPayment({ id, pending }: { id: string; pending: string }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = useState({ amount: pending, paymentDate: today, method: "BANK_TRANSFER", transactionReference: "", remarks: "" });
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [ok, setOk] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    setFe({});
    setOk(null);
    // The idempotency key makes a double click / retry record the payment only once.
    const r = await api<{ transaction: { code: string; amount: string }; duplicate: boolean }>("POST", `/api/finance/payables/${id}/payments`, { ...v, idempotencyKey: key });
    setBusy(false);
    if (!r.ok) {
      setFe(r.error.fieldErrors ?? {});
      return setError(r.error.message);
    }
    setOk(`${r.data.duplicate ? "Already recorded" : "Recorded"} ${r.data.transaction.code}.`);
    setKey(crypto.randomUUID());
    router.refresh();
  };
  return (
    <Card title="Record a payment">
      <div className="space-y-3">
        <Field label={`Amount (pending ${pending})`} error={fe.amount}><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} invalid={!!fe.amount} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Payment date" error={fe.paymentDate}><Input type="date" value={v.paymentDate} max={today} onChange={(e) => setV({ ...v, paymentDate: e.target.value })} /></Field>
          <Field label="Method"><Select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}><option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CHEQUE">Cheque</option><option value="CASH">Cash</option><option value="OTHER">Other</option></Select></Field>
        </div>
        <Field label="Transaction reference (UTR / UPI ref / cheque no.)" error={fe.transactionReference}><Input value={v.transactionReference} onChange={(e) => setV({ ...v, transactionReference: e.target.value })} invalid={!!fe.transactionReference} /></Field>
        <Field label="Finance remarks"><Textarea rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
        {error && <Alert>{error}</Alert>}
        {ok && <Alert tone="success">{ok}</Alert>}
        <p className="text-xs text-slate-500">Partial payments are allowed. Amounts above the pending amount are refused — add an approved adjustment first.</p>
        <Button onClick={save} loading={busy} className="w-full">Record payment</Button>
      </div>
    </Card>
  );
}
