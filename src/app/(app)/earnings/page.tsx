import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pill, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Card, Code, PageHeader, StatCard } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtMoney } from "@/lib/format";
import { myTeamEarnings } from "@/lib/services/team-payouts";

export const metadata: Metadata = { title: "My Earnings" };

export default async function EarningsPage() {
  const actor = await requirePageActor();
  if (actor.role !== "CANDIDATE") notFound();
  const d = await myTeamEarnings(actor);
  if (!d.vendor) {
    return (
      <>
        <PageHeader title="My Earnings" />
        <EmptyState title="TSB pays you directly" description="Your earnings and payments are on your dashboard." action={<Link href="/dashboard" className="text-sm font-medium text-coral">Go to dashboard</Link>} />
      </>
    );
  }
  const m = (v: string) => fmtMoney(v, "INR");
  return (
    <>
      <PageHeader
        title="My Earnings"
        subtitle={<span>Paid by <span className="font-medium text-pearl">{d.vendor.name}</span> (<Code>{d.vendor.code}</Code>). Your vendor partner sets your rate and pays you. For questions about a payment, contact them at {d.vendor.mobile} or {d.vendor.email}.</span>}
      />
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Final approved (qty)" value={d.totals.approvedQty} href="/work?status=FINAL_APPROVED" />
        <StatCard label="Total earned" value={m(d.totals.earned)} hint="your rate × final-approved work" />
        <StatCard label="Amount paid" value={m(d.totals.paid)} />
        <StatCard label="Pending amount" value={m(d.totals.pending)} />
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold">My rates</h2>
        <Card padded={false}>
          {d.assignments.length === 0 ? <EmptyState title="No assignments yet" /> : (
            <Table head={["Project", "Language · work type", "Status", "Rate per approved unit"]}>
              {d.assignments.map((a) => (
                <tr key={a.id}>
                  <Td>{a.project.name}<div className="text-xs text-slate-500"><Code>{a.code}</Code> · {a.project.code}</div></Td>
                  <Td><Pill>{a.language.name}</Pill> <span className="text-xs">{a.workType.name}</span></Td>
                  <Td><StatusBadge status={a.status} /></Td>
                  <Td className="tabular">{a.teamRate === null ? <span className="text-xs text-slate-500">Not set yet by {d.vendor!.name}</span> : m(a.teamRate)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold">Payments received</h2>
        <Card padded={false}>
          {d.payments.length === 0 ? <EmptyState title="No payments recorded yet" /> : (
            <Table head={["Paid on", "Amount", "Method", "Reference", "Note"]}>
              {d.payments.map((p) => (
                <tr key={p.id}>
                  <Td className="text-xs">{fmtDate(p.paidOn)}</Td>
                  <Td className="tabular font-medium text-emerald-600">{m(p.amount)}</Td>
                  <Td className="text-xs">{p.method ?? "—"}</Td>
                  <Td className="font-mono text-xs">{p.reference ?? "—"}</Td>
                  <Td className="text-xs text-slate-500">{p.note ?? ""}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </section>
    </>
  );
}
