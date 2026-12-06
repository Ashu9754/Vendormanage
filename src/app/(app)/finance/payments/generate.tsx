"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/format";

export function GeneratePayables({ projects }: { projects: { id: string; code: string; name: string }[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState("");
  const [recipientType, setRecipientType] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "warning"; text: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setMsg(null);
    const r = await api<{ payables: number; linesMissingRates: number }>("POST", "/api/finance/payables/generate", { projectId, ...(recipientType ? { recipientType } : {}), ...(periodEnd ? { periodEnd } : {}) });
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "error", text: r.error.message });
    const extra = r.data.linesMissingRates ? ` ${plural(r.data.linesMissingRates, "eligible line")} ${r.data.linesMissingRates === 1 ? "was" : "were"} skipped because they have no usable rate.` : "";
    setMsg({ tone: r.data.payables ? (extra ? "warning" : "success") : "warning", text: r.data.payables ? `${plural(r.data.payables, "payment record")} created or updated (status Pending — review and approve).${extra}` : `Nothing new to include: no eligible final-approved work without a payment.${extra}` });
    router.refresh();
  };
  return (
    <Card title="Generate payables from final-approved work">
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <Field label="Project"><Select value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Select project…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</Select></Field>
        <Field label="Recipients"><Select value={recipientType} onChange={(e) => setRecipientType(e.target.value)}><option value="">Candidates and vendors</option><option value="CANDIDATE">Candidates only</option><option value="VENDOR">Vendors only</option></Select></Field>
        <Field label="Work up to (optional)"><Input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></Field>
        <Button onClick={run} loading={busy} disabled={!projectId}>Generate</Button>
      </div>
      {msg && <div className="mt-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </Card>
  );
}
