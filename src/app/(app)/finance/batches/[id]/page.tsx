import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDateTime, fmtMoney } from "@/lib/format";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getBatch } from "@/lib/services/finance";
import { BatchActions, BatchPay, RemoveItem } from "./actions";

export const metadata: Metadata = { title: "Payment batch" };

export default async function BatchPage({ params }: PageProps<"/finance/batches/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getBatch(actor, id));
  if (res.denied) return null;
  const b = res.data;
  const canManage = can(actor.role, "finance:manage") && actor.status === "ACTIVE";
  const canApprove = can(actor.role, "finance:approve") && actor.status === "ACTIVE" && b.createdById !== actor.id;
  const live = b.items.filter((i) => i.status !== "REMOVED");
  const exp = (fmt: string) => `/api/finance/reports/batch?batchId=${b.id}&format=${fmt}`;
  return (
    <>
      <PageHeader
        back={{ href: "/finance/batches", label: "Payment batches" }}
        title={<span className="flex flex-wrap items-center gap-3">Batch <Code>{b.code}</Code><StatusBadge status={b.status} /></span>}
        subtitle={<span>{b.name} · {b.recipientType === "VENDOR" ? "vendor" : "candidate"} payouts · created by {b.createdBy.name} {fmtDateTime(b.createdAt)}{b.approvedBy ? ` · approved by ${b.approvedBy.name}` : ""}</span>}
        actions={
          <>
            {["csv", "xlsx", "pdf"].map((f) => <a key={f} href={exp(f)} download className="inline-flex h-8 items-center rounded-[var(--radius-control)] bg-transparent px-3 text-xs font-medium ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5">Statement .{f}</a>)}
            <BatchActions id={b.id} status={b.status} canManage={canManage} canApprove={canApprove} creatorIsMe={b.createdById === actor.id} />
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200"><div className="text-xs text-slate-500">Batch total</div><div className="tabular mt-1 text-2xl font-semibold">{fmtMoney(b.totalAmount.toString())}</div></div>
        <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200"><div className="text-xs text-slate-500">Paid</div><div className="tabular mt-1 text-2xl font-semibold text-emerald-700">{fmtMoney(b.paidAmount.toString())}</div></div>
        <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200"><div className="text-xs text-slate-500">Payments</div><div className="tabular mt-1 text-2xl font-semibold">{live.filter((i) => i.status === "PAID").length} / {live.length} paid</div></div>
      </div>
      <Card padded={false} title="Payments in this batch">
        <Table head={["Payment", "Recipient", "Project", "Bank a/c", "IFSC / UPI", "Amount", "Transaction", "Status", ""]}>
          {b.items.map((i) => (
            <tr key={i.id} className={i.status === "REMOVED" ? "opacity-50" : ""}>
              <Td><Link href={`/finance/payments/${i.payable.id}`} className="hover:underline"><Code>{i.payable.code}</Code></Link></Td>
              <Td>{i.recipient.name}<div className="text-xs text-slate-500">{i.recipient.code}</div></Td>
              <Td className="text-xs">{i.payable.project}</Td>
              <Td className="font-mono text-xs">{i.recipient.account ?? <span className="text-red-600">missing</span>}</Td>
              <Td className="font-mono text-xs">{i.recipient.ifsc ?? "—"}{i.recipient.upi && <div>{i.recipient.upi}</div>}</Td>
              <Td className="tabular font-medium">{fmtMoney(i.amount.toString())}</Td>
              <Td className="text-xs">{i.transaction ? <><Code>{i.transaction.code}</Code><div className="font-mono text-slate-500">{i.transaction.transactionReference}</div></> : "—"}</Td>
              <Td><StatusBadge status={i.status === "PLANNED" ? "PENDING" : i.status === "PAID" ? "PAID" : "REMOVED"} /></Td>
              <Td className="text-right">{canManage && b.status === "DRAFT" && i.status === "PLANNED" && <RemoveItem batchId={b.id} itemId={i.id} />}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      {canManage && b.status === "APPROVED" && (
        <BatchPay batchId={b.id} items={b.items.filter((i) => i.status === "PLANNED").map((i) => ({ id: i.id, code: i.payable.code, name: i.recipient.name, amount: i.amount.toString() }))} />
      )}
    </>
  );
}
