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
import { listAdjustments } from "@/lib/services/finance";
import { AdjustmentForm, Decide } from "./client";

export const metadata: Metadata = { title: "Adjustments" };
const TYPES = ["REWORK", "REJECTED_WORK", "ADVANCE", "DEDUCTION", "CORRECTION", "REFUND", "OTHER", "RECALCULATION"];

export default async function AdjustmentsPage({ searchParams }: PageProps<"/finance/adjustments">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const data = await listAdjustments(actor, params);
  const canManage = can(actor.role, "finance:manage") && actor.status === "ACTIVE";
  const canApprove = can(actor.role, "finance:approve") && actor.status === "ACTIVE";
  const [projects, candidates, vendors, payable] = await Promise.all([
    prisma.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    prisma.candidate.findMany({ where: { deletedAt: null }, select: { id: true, code: true, fullName: true }, orderBy: { code: "asc" }, take: 2000 }),
    prisma.vendor.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    params.payableId ? prisma.payable.findUnique({ where: { id: params.payableId }, select: { id: true, code: true, projectId: true, recipientType: true, candidateId: true, vendorId: true } }) : null,
  ]);
  return (
    <>
      <PageHeader title="Adjustments" subtitle="Rework, rejected work, advances, deductions, corrections and refunds. Every adjustment needs approval by a different finance user." />
      {canManage && <AdjustmentForm projects={projects} candidates={candidates} vendors={vendors} preset={payable} open={params.new === "1"} />}
      <Card className="mt-6" padded={false}>
        <FilterBar placeholder="Search adjustment ID or reason…" filters={[
          { name: "status", label: "Status", options: ["PENDING_APPROVAL", "APPROVED", "REJECTED"].map((s) => ({ value: s, label: humanize(s) })) },
          { name: "type", label: "Type", options: TYPES.map((t) => ({ value: t, label: humanize(t) })) },
          { name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: p.code })) },
        ]} />
        {data.items.length === 0 ? <EmptyState title="No adjustments" /> : (
          <Table head={["ID", "Date", "Type", "Recipient", "Project", "Reason", "Payment", "Created / decided", "Amount", "Status", ""]}>
            {data.items.map((a) => (
              <tr key={a.id}>
                <Td><Code>{a.code}</Code></Td>
                <Td className="text-xs">{fmtDate(a.adjustmentDate)}</Td>
                <Td className="text-xs">{humanize(a.type)}</Td>
                <Td className="text-xs">{a.candidate ? `${a.candidate.fullName} (${a.candidate.code})` : `${a.vendor?.name} (${a.vendor?.code})`}</Td>
                <Td className="text-xs">{a.project.code}</Td>
                <Td className="max-w-xs whitespace-normal text-xs">{a.reason}{a.workRecord && <> · <Link href={`/work/${a.workRecord.id}`} className="text-brand-600 hover:underline">{a.workRecord.code}</Link></>}{a.decisionNote && <div className="mt-0.5 text-slate-500">Note: {a.decisionNote}</div>}</Td>
                <Td className="text-xs">{a.payable ? <Link href={`/finance/payments/${a.payable.id}`} className="hover:underline">{a.payable.code}</Link> : a.status === "APPROVED" ? "next payable" : "—"}</Td>
                <Td className="text-xs">{a.createdBy?.name ?? "System (recalculation)"}{a.approvedBy && <div className="text-slate-500">→ {a.approvedBy.name}</div>}</Td>
                <Td className={`tabular font-medium ${Number(a.amount) < 0 ? "text-red-600" : "text-emerald-700"}`}>{fmtMoney(a.amount.toString())}</Td>
                <Td><StatusBadge status={a.status} /></Td>
                <Td className="text-right">{canApprove && a.status === "PENDING_APPROVAL" && a.createdById !== actor.id && <Decide id={a.id} />}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/finance/adjustments" params={params} />
      </Card>
    </>
  );
}
