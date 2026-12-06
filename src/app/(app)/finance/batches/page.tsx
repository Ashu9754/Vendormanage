import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney } from "@/lib/format";
import { flatParams } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listBatches } from "@/lib/services/finance";
import { CreateBatch } from "./create";

export const metadata: Metadata = { title: "Payment batches" };

export default async function BatchesPage({ searchParams }: PageProps<"/finance/batches">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const data = await listBatches(actor, params);
  const eligible = await prisma.payable.findMany({
    where: { status: { in: ["APPROVED", "PARTIALLY_PAID", "ADJUSTED"] }, pendingAmount: { gt: 0 }, batchItems: { none: { status: "PLANNED" } } },
    include: { candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true, name: true } }, project: { select: { code: true } } },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  return (
    <>
      <PageHeader title="Payment batches" subtitle="Group approved payments of one recipient type, get a second approval, record the transactions and export the statement." />
      {can(actor.role, "finance:manage") && actor.status === "ACTIVE" && (
        <CreateBatch payables={eligible.map((p) => ({ id: p.id, code: p.code, recipientType: p.recipientType, name: p.candidate ? `${p.candidate.fullName} (${p.candidate.code})` : `${p.vendor?.name} (${p.vendor?.code})`, project: p.project.code, pending: p.pendingAmount.toString(), currency: p.currency }))} />
      )}
      <Card className="mt-6" padded={false} title="Batches">
        {data.items.length === 0 ? <EmptyState title="No batches yet" /> : (
          <Table head={["Batch ID", "Name", "Type", "Payments", "Total", "Paid", "Created", "Approved", "Status"]}>
            {data.items.map((b) => (
              <tr key={b.id} className="hover:bg-slate-50/70">
                <Td><Link href={`/finance/batches/${b.id}`} className="hover:underline"><Code>{b.code}</Code></Link></Td>
                <Td>{b.name}</Td>
                <Td className="text-xs">{b.recipientType === "VENDOR" ? "Vendor" : "Candidate"}</Td>
                <Td className="tabular">{b._count.items}</Td>
                <Td className="tabular font-medium">{fmtMoney(b.totalAmount.toString())}</Td>
                <Td className="tabular text-emerald-700">{fmtMoney(b.paidAmount.toString())}</Td>
                <Td className="text-xs">{b.createdBy.name}<div className="text-slate-400">{fmtDateTime(b.createdAt)}</div></Td>
                <Td className="text-xs">{b.approvedBy?.name ?? "—"}</Td>
                <Td><StatusBadge status={b.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/finance/batches" params={params} />
      </Card>
    </>
  );
}
