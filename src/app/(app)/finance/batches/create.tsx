"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api } from "@/lib/client/api";
import { fmtMoney } from "@/lib/format";

type P = { id: string; code: string; recipientType: string; name: string; project: string; pending: string; currency: string };

export function CreateBatch({ payables }: { payables: P[] }) {
  const router = useRouter();
  const [type, setType] = useState<"CANDIDATE" | "VENDOR">("CANDIDATE");
  const [name, setName] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = payables.filter((p) => p.recipientType === type);
  // Display-only running total (in paise, as integers); the server recomputes every amount with exact decimals.
  const total = useMemo(() => list.filter((p) => sel.has(p.id)).reduce((s, p) => s + Math.round(Number(p.pending) * 100), 0) / 100, [list, sel]);
  const create = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ id: string }>("POST", "/api/finance/batches", { name, recipientType: type, payableIds: [...sel] });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.push(`/finance/batches/${r.data.id}`);
  };
  return (
    <Card title="Create a payment batch">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Recipient type"><Select value={type} onChange={(e) => { setType(e.target.value as "CANDIDATE" | "VENDOR"); setSel(new Set()); }}><option value="CANDIDATE">Candidate payouts</option><option value="VENDOR">Vendor payouts</option></Select></Field>
        <Field label="Batch name" className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Candidate payouts — Week 2, Jan 2027" /></Field>
      </div>
      <div className="mt-4 max-h-72 overflow-y-auto rounded-lg ring-1 ring-slate-200">
        {list.length === 0 ? <EmptyState title={`No approved ${type.toLowerCase()} payments awaiting payment`} /> : (
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs font-medium text-slate-500">
              <tr>
                <th className="px-3 py-2"><input type="checkbox" aria-label="Select all" checked={list.length > 0 && list.every((p) => sel.has(p.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((p) => p.id)) : new Set())} /></th>
                <th className="px-3 py-2">Payment</th><th className="px-3 py-2">Recipient</th><th className="px-3 py-2">Project</th><th className="px-3 py-2 text-right">Pending</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2"><input type="checkbox" aria-label={`Select ${p.code}`} checked={sel.has(p.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} /></td>
                  <td className="px-3 py-2 font-mono text-xs">{p.code}</td><td className="px-3 py-2">{p.name}</td><td className="px-3 py-2 text-xs">{p.project}</td><td className="tabular px-3 py-2 text-right">{fmtMoney(p.pending, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-slate-600">{sel.size} selected · <b className="tabular">{fmtMoney(total)}</b></span>
        <Button onClick={create} loading={busy} disabled={!sel.size || name.trim().length < 3}>Create draft batch</Button>
      </div>
    </Card>
  );
}
