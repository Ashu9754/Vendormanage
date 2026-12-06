"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api } from "@/lib/client/api";
import { fmtMoney, plural } from "@/lib/format";

export function BatchActions({ id, status, canManage, canApprove, creatorIsMe }: { id: string; status: string; canManage: boolean; canApprove: boolean; creatorIsMe: boolean }) {
  const url = `/api/finance/batches/${id}/actions`;
  return (
    <>
      {status === "DRAFT" && canApprove && <ConfirmAction label="Approve batch" variant="success" url={url} body={{ action: "approve" }} title="Approve this batch?" description="The payments move to Processing and can then be paid." confirmLabel="Approve" confirmVariant="success" />}
      {status === "DRAFT" && creatorIsMe && <span className="text-xs text-slate-500">Needs approval by another finance user</span>}
      {canManage && ["DRAFT", "APPROVED"].includes(status) && <ConfirmAction label="Cancel batch" variant="ghost" url={url} body={{ action: "cancel" }} title="Cancel this batch?" description="Only possible before any payment is recorded. Payments return to Approved." confirmLabel="Cancel batch" confirmVariant="danger" />}
    </>
  );
}

export function RemoveItem({ batchId, itemId }: { batchId: string; itemId: string }) {
  return <ConfirmAction label="Remove" variant="ghost" url={`/api/finance/batches/${batchId}/actions`} body={{ action: "remove_item", itemId }} title="Remove this payment from the batch?" confirmLabel="Remove" confirmVariant="danger" />;
}

export function BatchPay({ batchId, items }: { batchId: string; items: { id: string; code: string; name: string; amount: string }[] }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState("BANK_TRANSFER");
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<{ itemId: string; ok: boolean; transaction?: string; error?: string }[] | null>(null);
  if (!items.length) return null;
  const pay = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ results: { itemId: string; ok: boolean; transaction?: string; error?: string }[] }>("POST", `/api/finance/batches/${batchId}/payments`, { paymentDate: date, method, items: items.filter((i) => refs[i.id]?.trim() || method === "CASH").map((i) => ({ itemId: i.id, transactionReference: refs[i.id]?.trim() || null })) });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setResults(r.data.results);
    router.refresh();
  };
  return (
    <Card className="mt-6" title="Record batch payments">
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Payment date"><Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CHEQUE">Cheque</option><option value="CASH">Cash</option></Select></Field>
      </div>
      <p className="mb-2 text-xs text-slate-500">Enter the bank/UPI reference for each payment that went through. Rows without a reference are skipped (except cash).</p>
      <div className="space-y-2">
        {items.map((i) => {
          const res = results?.find((x) => x.itemId === i.id);
          return (
            <div key={i.id} className="grid items-center gap-2 sm:grid-cols-[1fr_auto_16rem]">
              <span className="text-sm"><span className="font-mono text-xs">{i.code}</span> · {i.name}</span>
              <span className="tabular text-sm font-medium">{fmtMoney(i.amount)}</span>
              <Input aria-label={`Reference for ${i.code}`} value={refs[i.id] ?? ""} onChange={(e) => setRefs({ ...refs, [i.id]: e.target.value })} placeholder="UTR / reference" />
              {res && !res.ok && <span className="text-xs text-red-600 sm:col-span-3">{res.error}</span>}
            </div>
          );
        })}
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {results && <div className="mt-3"><Alert tone={results.every((r) => r.ok) ? "success" : "warning"}>{plural(results.filter((r) => r.ok).length, "payment")} recorded{results.some((r) => !r.ok) ? `, ${results.filter((r) => !r.ok).length} failed (see above)` : ""}.</Alert></div>}
      <div className="mt-4 flex justify-end"><Button onClick={pay} loading={busy}>Record payments</Button></div>
    </Card>
  );
}
