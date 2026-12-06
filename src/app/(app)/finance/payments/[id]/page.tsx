import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime, fmtMoney, humanize } from "@/lib/format";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getPayable } from "@/lib/services/finance";
import { PaymentActions, RecordPayment } from "./actions";

export const metadata: Metadata = { title: "Payment" };

export default async function PaymentPage({ params }: PageProps<"/finance/payments/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getPayable(actor, id));
  if (res.denied) return null;
  const p = res.data;
  const cur = p.currency;
  const m = (v: { toString(): string } | null) => fmtMoney(v?.toString() ?? null, cur);
  const recipient = p.candidate ? `${p.candidate.fullName} (${p.candidate.code})` : `${p.vendor?.name} (${p.vendor?.code})`;
  const canManage = can(actor.role, "finance:manage") && actor.status === "ACTIVE";
  const canApprove = can(actor.role, "finance:approve") && actor.status === "ACTIVE";
  const payable = ["APPROVED", "PROCESSING", "PARTIALLY_PAID", "ADJUSTED"].includes(p.status) && Number(p.pendingAmount) > 0;
  return (
    <>
      <PageHeader
        back={{ href: "/finance/payments", label: "Payment Management" }}
        title={<span className="flex flex-wrap items-center gap-3">Payment <Code>{p.code}</Code><StatusBadge status={p.status} /></span>}
        subtitle={<span>{p.recipientType === "VENDOR" ? "Vendor payout" : "Candidate payout"} · {recipient} · {p.project.code} · {p.periodStart ? `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}` : "no period"}</span>}
        actions={<PaymentActions id={p.id} status={p.status} canManage={canManage} canApprove={canApprove} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Calculation">
            <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              {[
                ["Gross payable (approved work)", m(p.grossAmount)],
                ["Adjustments", m(p.adjustmentsTotal)],
                ["Deductions", `− ${m(p.deductionsTotal)}`],
                ["Advances", `− ${m(p.advancesTotal)}`],
                ["Final payable", m(p.finalPayable)],
                ["Amount already paid", m(p.paidAmount)],
              ].map(([l, v]) => <div key={l} className="flex justify-between border-b border-slate-100 py-1.5"><dt className="text-slate-500">{l}</dt><dd className="tabular font-medium">{v}</dd></div>)}
            </dl>
            <div className="mt-4 flex items-baseline justify-between rounded-lg bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
              <span className="text-sm font-medium text-slate-600">Pending amount</span>
              <span className="tabular text-2xl font-semibold">{m(p.pendingAmount)}</span>
            </div>
          </Card>
          <Card title={`Approved work (${p.lines.length} line${p.lines.length === 1 ? "" : "s"})`} padded={false}>
            {p.lines.length === 0 ? <EmptyState title="No work lines" description="This payment only carries adjustments." /> : (
              <Table head={["Work", "Date", "Assignment", "Language", "Qty", "Rate", "Amount"]}>
                {p.lines.map((l) => (
                  <tr key={l.id}>
                    <Td><Link href={`/work/${l.workRecord.id}`} className="hover:underline"><Code>{l.workRecord.code}</Code></Link>{l.version > 1 && <div className="text-[11px] text-slate-400">v{l.version}</div>}</Td>
                    <Td className="text-xs">{fmtDate(l.workDate)}</Td>
                    <Td className="text-xs">{l.assignment?.code}{p.recipientType === "VENDOR" && l.assignment && <div className="text-slate-500">{l.assignment.candidate.code} · {l.assignment.candidate.fullName}</div>}</Td>
                    <Td className="text-xs">{l.language}</Td>
                    <Td className="tabular">{l.quantity.toString()}</Td>
                    <Td className="tabular text-xs">{l.rate ? fmtMoney(l.rate.toString(), cur) : "—"}<div className="text-slate-400">{l.rateCard?.code} · {humanize(l.rateCard?.unit ?? "")}</div></Td>
                    <Td className="tabular font-medium">{m(l.amount)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Adjustments" padded={false} actions={canManage && <Link href={`/finance/adjustments?new=1&payableId=${p.id}`} className="text-xs font-medium text-brand-600">Add adjustment</Link>}>
            {p.adjustments.length === 0 ? <EmptyState title="No adjustments" /> : (
              <Table head={["ID", "Type", "Reason", "Status", "By", "Amount"]}>
                {p.adjustments.map((a) => (
                  <tr key={a.id}><Td><Code>{a.code}</Code></Td><Td className="text-xs">{humanize(a.type)}</Td><Td className="max-w-xs whitespace-normal text-xs">{a.reason}</Td><Td><StatusBadge status={a.status} /></Td><Td className="text-xs">{a.createdBy?.name ?? "System"}{a.approvedBy && <div className="text-slate-500">✓ {a.approvedBy.name}</div>}</Td><Td className={`tabular ${Number(a.amount) < 0 ? "text-red-600" : "text-emerald-700"}`}>{m(a.amount)}</Td></tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Payment transactions" padded={false}>
            {p.transactions.length === 0 ? <EmptyState title="No payments recorded yet" /> : (
              <Table head={["Txn ID", "Date", "Method", "Reference", "Batch", "Recorded by", "Amount"]}>
                {p.transactions.map((t) => (
                  <tr key={t.id}><Td><Code>{t.code}</Code></Td><Td className="text-xs">{fmtDate(t.paymentDate)}</Td><Td className="text-xs">{humanize(t.method)}</Td><Td className="font-mono text-xs">{t.transactionReference ?? "—"}</Td><Td className="text-xs">{t.batch ? <Link href={`/finance/batches/${t.batch.id}`} className="hover:underline">{t.batch.code}</Link> : "—"}</Td><Td className="text-xs">{t.createdBy.name}<div className="text-slate-400">{fmtDateTime(t.createdAt)}</div></Td><Td className="tabular font-medium text-emerald-700">{m(t.amount)}</Td></tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Change history" padded={false}>
            <ul className="divide-y divide-slate-100 text-xs">
              {p.revisions.map((r) => {
                const b = (r.before ?? {}) as Record<string, string>, a = r.after as Record<string, string>;
                const changed = Object.keys(a).filter((k) => b[k] !== a[k]);
                return (
                  <li key={r.id} className="px-5 py-2.5">
                    <div className="flex justify-between"><span className="font-medium text-slate-700">{r.reason}</span><span className="text-slate-400">{fmtDateTime(r.createdAt)}</span></div>
                    <div className="mt-1 text-slate-500">{changed.map((k) => <span key={k} className="mr-3">{k}: {b[k] !== undefined && <span className="line-through">{b[k]}</span>} → <b className="text-slate-700">{a[k]}</b></span>)}</div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Pay to">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Recipient</dt><dd className="text-right">{recipient}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Bank account</dt><dd className="font-mono">{p.payTo.account ?? "not on file"}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">IFSC</dt><dd className="font-mono">{p.payTo.ifsc ?? "—"}</dd></div>
              {p.recipientType === "CANDIDATE" && <div className="flex justify-between"><dt className="text-slate-500">UPI</dt><dd>{p.payTo.upi ?? "—"}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-slate-500">Full account numbers are visible only on the recipient&apos;s profile to authorised roles.</p>
          </Card>
          {canManage && payable && <RecordPayment id={p.id} pending={p.pendingAmount.toString()} />}
          <Card title="Approval">
            <p className="text-sm">{p.approvedBy ? <>Approved by <b>{p.approvedBy.name}</b> on {fmtDateTime(p.approvedAt)}</> : "Not approved yet."}</p>
            {p.remarks && <p className="mt-2 text-xs text-slate-600">Remarks: {p.remarks}</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
