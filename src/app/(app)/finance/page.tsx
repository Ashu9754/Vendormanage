import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card, PageHeader, StatCard } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtMoney, humanize, plural } from "@/lib/format";
import { financeDashboard } from "@/lib/services/finance";

export const metadata: Metadata = { title: "Finance" };

export default async function FinanceDashboardPage() {
  const actor = await requirePageActor();
  const d = await financeDashboard(actor);
  const billing = d.projects.some((p) => p.clientBillable !== null);
  const m = (v: string) => fmtMoney(v);
  return (
    <>
      <PageHeader title="Finance overview" subtitle="Payables are calculated only from final-approved work using the rate cards in effect on each work date." />
      {(d.linesMissingRates > 0 || d.pendingAdjustments > 0) && (
        <div className="mb-6 space-y-2">
          {d.linesMissingRates > 0 && <Alert tone="warning" title={`${plural(d.linesMissingRates, "eligible work line")} ${d.linesMissingRates === 1 ? "has" : "have"} no usable rate`}>They are not payable until a matching rate card exists. <Link href="/finance/rates" className="font-medium underline">Review rates</Link></Alert>}
          {d.pendingAdjustments > 0 && <Alert tone="info" title={`${plural(d.pendingAdjustments, "adjustment")} awaiting approval`}><Link href="/finance/adjustments?status=PENDING_APPROVAL" className="font-medium underline">Review adjustments</Link> (a different finance user must approve)</Alert>}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total candidate payable" value={m(d.candidatePayable)} hint={`${m(d.candidatePending)} pending`} href="/finance/payments?recipientType=CANDIDATE" />
        <StatCard label="Total vendor payable" value={m(d.vendorPayable)} hint={`${m(d.vendorPending)} pending`} href="/finance/payments?recipientType=VENDOR" />
        <StatCard label="Total paid" value={m(d.totalPaid)} hint={`${plural(d.transactions, "transaction")}`} href="/finance/reports?type=payment-history" />
        <StatCard label="Pending amount" value={m(d.pendingTotal)} href="/finance/reports?type=pending-payments" tone={Number(d.pendingTotal) > 0 ? "warning" : "default"} />
        <StatCard label="On hold" value={m(d.onHold)} hint={`${plural(d.onHoldCount, "payment")}`} href="/finance/payments?status=ON_HOLD" />
        <StatCard label="Eligible, not yet on a payable" value={m(String(Number(d.unbilled.CANDIDATE ?? 0) + Number(d.unbilled.VENDOR ?? 0)))} hint="Generate payables to include" href="/finance/payments" />
        <StatCard label="Payment batches" value={d.batches.reduce((a, b) => a + b.count, 0)} hint={d.batches.map((b) => `${b.count} ${b.status.toLowerCase()}`).join(" · ") || "none yet"} href="/finance/batches" />
        <StatCard label="Adjustments pending approval" value={d.pendingAdjustments} href="/finance/adjustments?status=PENDING_APPROVAL" tone={d.pendingAdjustments ? "warning" : "default"} />
      </div>
      {/* Client billing and margin come back as null for everyone but the Super Admin. */}
      <Card className="mt-6" title="Project-wise financial summary" padded={false} actions={<Link href="/finance/reports?type=project-financials" className="text-xs font-medium text-brand-600">Full report</Link>}>
        {d.projects.length === 0 ? <EmptyState title="No financial activity yet" /> : (
          <Table head={["Project", ...(billing ? ["Client billable"] : []), "Candidate payable", "Vendor payable", "Paid", "Pending", ...(billing ? ["Margin"] : [])]}>
            {d.projects.map((p) => (
              <tr key={p.id}>
                <Td><Link href={`/finance/payments?projectId=${p.id}`} className="font-medium text-slate-900 hover:text-brand-700">{p.code}</Link><div className="text-xs text-slate-500">{p.name}</div></Td>
                {p.clientBillable !== null && <Td className="tabular">{m(p.clientBillable)}</Td>}
                <Td className="tabular">{m(p.candidatePayable)}</Td>
                <Td className="tabular">{m(p.vendorPayable)}</Td>
                <Td className="tabular text-emerald-700">{m(p.paid)}</Td>
                <Td className="tabular">{m(p.pending)}</Td>
                {p.margin !== null && <Td className={`tabular font-medium ${Number(p.margin) < 0 ? "text-red-600" : "text-emerald-700"}`}>{m(p.margin)}</Td>}
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card className="mt-6" title="Adjustment summary" padded={false} actions={<Link href="/finance/adjustments" className="text-xs font-medium text-brand-600">All adjustments</Link>}>
        {d.adjustments.length === 0 ? <EmptyState title="No adjustments" /> : (
          <Table head={["Type", "Status", "Count", "Net amount"]}>
            {d.adjustments.map((a) => (
              <tr key={a.type + a.status}><Td>{humanize(a.type)}</Td><Td><StatusBadge status={a.status} /></Td><Td className="tabular">{a.count}</Td><Td className={`tabular ${Number(a.total) < 0 ? "text-red-600" : ""}`}>{m(a.total)}</Td></tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
