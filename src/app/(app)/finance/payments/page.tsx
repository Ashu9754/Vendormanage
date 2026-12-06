import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDate, fmtMoney, humanize } from "@/lib/format";
import { flatParams } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listPayables } from "@/lib/services/finance";
import { GeneratePayables } from "./generate";

export const metadata: Metadata = { title: "Payment Management" };
const STATUSES = ["PENDING", "APPROVED", "PROCESSING", "PARTIALLY_PAID", "PAID", "ON_HOLD", "ADJUSTED", "CANCELLED"];

export default async function PaymentsPage({ searchParams }: PageProps<"/finance/payments">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const data = await listPayables(actor, params);
  const projects = await prisma.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } });
  return (
    <>
      <PageHeader title="Payment Management" subtitle="One payment per recipient per project. Candidate and vendor payouts are always separate records." />
      {can(actor.role, "finance:manage") && actor.status === "ACTIVE" && <GeneratePayables projects={projects} />}
      <Card padded={false} className="mt-6">
        <FilterBar placeholder="Search payment ID, candidate or vendor…" filters={[
          { name: "status", label: "Status", options: [{ value: "OPEN", label: "Open (approved, unpaid)" }, ...STATUSES.map((s) => ({ value: s, label: humanize(s) }))] },
          { name: "recipientType", label: "Recipient", options: [{ value: "CANDIDATE", label: "Candidates" }, { value: "VENDOR", label: "Vendors" }] },
          { name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: p.code })) },
        ]} />
        <div className="flex flex-wrap gap-6 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
          <span>Final payable <b className="tabular text-slate-900">{fmtMoney(data.sums.finalPayable)}</b></span>
          <span>Paid <b className="tabular text-emerald-700">{fmtMoney(data.sums.paid)}</b></span>
          <span>Pending <b className="tabular text-slate-900">{fmtMoney(data.sums.pending)}</b></span>
        </div>
        {data.items.length === 0 ? <EmptyState title="No payments" description="Generate payables from final-approved work to get started." /> : (
          <Table head={["Payment ID", "Recipient", "Project", "Period", "Final payable", "Paid", "Pending", "Batch", "Status"]}>
            {data.items.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50/70">
                <Td><Link href={`/finance/payments/${p.id}`} className="hover:underline"><Code>{p.code}</Code></Link></Td>
                <Td>
                  <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${p.recipientType === "VENDOR" ? "bg-violet-50 text-violet-700" : "bg-sky-50 text-sky-700"}`}>{p.recipientType === "VENDOR" ? "VENDOR" : "CANDIDATE"}</span>
                  {p.candidate ? `${p.candidate.fullName} (${p.candidate.code})` : `${p.vendor?.name} (${p.vendor?.code})`}
                </Td>
                <Td className="text-xs">{p.project.code}</Td>
                <Td className="text-xs">{p.periodStart ? `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}` : "—"}</Td>
                <Td className="tabular font-medium">{fmtMoney(p.finalPayable.toString(), p.currency)}</Td>
                <Td className="tabular text-emerald-700">{fmtMoney(p.paidAmount.toString(), p.currency)}</Td>
                <Td className="tabular">{fmtMoney(p.pendingAmount.toString(), p.currency)}</Td>
                <Td className="text-xs">{p.batchItems[0] ? <Link href={`/finance/batches/${p.batchItems[0].batch.id}`} className="hover:underline">{p.batchItems[0].batch.code}</Link> : "—"}</Td>
                <Td><StatusBadge status={p.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/finance/payments" params={params} />
      </Card>
    </>
  );
}
