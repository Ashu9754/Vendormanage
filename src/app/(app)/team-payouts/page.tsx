import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card, Code, PageHeader, StatCard } from "@/components/ui/layout";
import { Pill } from "@/components/ui/badge";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtMoney } from "@/lib/format";
import { vendorTeamPayouts } from "@/lib/services/team-payouts";
import { TeamPaymentForm, TeamRateCell } from "./client";

export const metadata: Metadata = { title: "Team Payouts" };

export default async function TeamPayoutsPage() {
  const actor = await requirePageActor();
  if (actor.role !== "VENDOR" || !actor.vendorId) notFound();
  const d = await vendorTeamPayouts(actor);
  const m = (v: string) => fmtMoney(v, "INR");
  const canWrite = actor.status === "ACTIVE";
  const missing = d.team.filter((t) => t.ratesMissing).length;
  return (
    <>
      <PageHeader
        title="Team Payouts"
        subtitle="You set what each team member earns and record what you pay them. TSB pays you for the work and does not see or change these figures."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Team earned" value={m(d.totals.earned)} hint="your rates × final-approved work" />
        <StatCard label="Paid to team" value={m(d.totals.paid)} />
        <StatCard label="Pending to team" value={m(d.totals.pending)} tone={Number(d.totals.pending) < 0 ? "warning" : "default"} />
      </div>
      {missing > 0 && (
        <div className="mt-6">
          <Alert tone="info" title="Set your team rates">
            {missing === 1 ? "1 team member has" : `${missing} team members have`} an assignment without a rate. Earnings are calculated only once you set a rate.
          </Alert>
        </div>
      )}

      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold">Team summary</h2>
        <Card padded={false}>
          {d.team.length === 0 ? <EmptyState title="No team members yet" description="Add team members from My Team." /> : (
            <Table head={["Member", "Approved qty", "Earned", "Paid", "Pending", ""]}>
              {d.team.map((t) => (
                <tr key={t.id}>
                  <Td>{t.fullName}<div className="text-xs text-slate-500">{t.code}</div></Td>
                  <Td className="tabular">{t.approvedQty}</Td>
                  <Td className="tabular">{m(t.earned)}</Td>
                  <Td className="tabular text-emerald-600">{m(t.paid)}</Td>
                  <Td className={`tabular font-medium ${Number(t.pending) < 0 ? "text-amber-600" : ""}`}>{m(t.pending)}</Td>
                  <Td className="text-xs text-slate-500">{t.ratesMissing ? <span className="text-amber-600">Rate not set</span> : !t.paymentOnFile ? "No bank/UPI on profile" : ""}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </section>

      <section className="mt-8">
        <h2 className="mb-1 text-base font-semibold">Rates</h2>
        <p className="mb-3 text-sm text-slate-500">Amount you pay per final-approved unit (hour or task, as the project records it). Changing a rate recalculates that assignment&apos;s earnings.</p>
        <Card padded={false}>
          {d.assignments.length === 0 ? <EmptyState title="No assignments yet" description="When TSB assigns your team members to projects, they appear here." /> : (
            <Table head={["Member", "Project", "Language · work type", "Status", "Your rate"]}>
              {d.assignments.map((a) => (
                <tr key={a.id}>
                  <Td>{a.candidate.fullName}<div className="text-xs text-slate-500">{a.candidate.code}</div></Td>
                  <Td>{a.project.name}<div className="text-xs text-slate-500"><Code>{a.code}</Code> · {a.project.code}</div></Td>
                  <Td><Pill>{a.language.name}</Pill> <span className="text-xs">{a.workType.name}</span></Td>
                  <Td><StatusBadge status={a.status} /></Td>
                  <Td><TeamRateCell id={a.id} rate={a.teamRate} disabled={!canWrite} /></Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </section>

      {canWrite && <section className="mt-8"><TeamPaymentForm team={d.team.map((t) => ({ id: t.id, code: t.code, fullName: t.fullName, pending: t.pending }))} /></section>}

      <section className="mt-8">
        <h2 className="mb-3 text-base font-semibold">Payments made</h2>
        <Card padded={false}>
          {d.payments.length === 0 ? <EmptyState title="No payments recorded yet" /> : (
            <Table head={["Paid on", "Member", "Amount", "Method", "Reference", "Note", ""]}>
              {d.payments.map((p) => (
                <tr key={p.id} className={p.voidedAt ? "opacity-50" : ""}>
                  <Td className="text-xs">{fmtDate(p.paidOn)}</Td>
                  <Td>{p.candidate.fullName}<div className="text-xs text-slate-500">{p.candidate.code}</div></Td>
                  <Td className={`tabular font-medium ${p.voidedAt ? "line-through" : "text-emerald-600"}`}>{m(p.amount)}</Td>
                  <Td className="text-xs">{p.method ?? "—"}</Td>
                  <Td className="font-mono text-xs">{p.reference ?? "—"}</Td>
                  <Td className="max-w-56 text-xs text-slate-500">{p.voidedAt ? `Voided: ${p.voidReason}` : p.note ?? ""}</Td>
                  <Td className="text-right">
                    {!p.voidedAt && canWrite && (
                      <ConfirmAction label="Void" variant="ghost" url={`/api/team-payouts/payments/${p.id}/void`} body={{}} withReason title="Void this payment entry?" description="Use this only for an entry recorded by mistake. It stays in the list, crossed out, and no longer counts as paid." confirmLabel="Void entry" confirmVariant="danger" />
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </section>
    </>
  );
}
