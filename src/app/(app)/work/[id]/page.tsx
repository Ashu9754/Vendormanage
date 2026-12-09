import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, Code, DetailList, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime, fmtMoney, humanize } from "@/lib/format";
import { load } from "@/lib/page";
import { getWorkRecord } from "@/lib/services/work";
import { QcPanel } from "./qc-panel";

export const metadata: Metadata = { title: "Work record" };

const n = (v: string | null) => (v === null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const LABELS: Record<string, string> = { submittedQty: "Submitted", approvedQty: "Approved", rejectedQty: "Rejected", reworkQty: "Rework", finalApprovedQty: "Final approved", clientAmount: "Client amount", status: "Status", qcRemarks: "QC remarks", approvalDate: "Approval date", unit: "Unit" };

export default async function WorkRecordPage({ params }: PageProps<"/work/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getWorkRecord(actor, id));
  if (res.denied) return <AccessDenied />;
  const w = res.data;
  const cur = w.project.currency;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  return (
    <>
      <PageHeader
        back={{ href: "/work", label: "Work & QC" }}
        title={<span className="flex flex-wrap items-center gap-3"><Code>{w.code}</Code><StatusBadge status={w.status} /></span>}
        subtitle={<span>{w.candidate.fullName} ({w.candidate.code}) · {w.project.code} · {w.language.name} · {w.workType.name} · {fmtDate(w.workDate)}{w.taskRef ? ` · ${w.taskRef}` : ""}</span>}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Quantities">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[["Submitted", w.submittedQty], ["Approved", w.approvedQty], ["Rejected", w.rejectedQty], ["Rework", w.reworkQty], ["Final approved", w.finalApprovedQty]].map(([l, v]) => (
                <div key={l} className="rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
                  <div className="text-xs text-slate-500">{l}</div>
                  <div className="tabular text-lg font-semibold">{n(v)} <span className="text-xs font-normal text-slate-400">{w.unit === "HOURS" ? "hrs" : "units"}</span></div>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <DetailList items={[
                { label: "Assignment", value: <span><Code>{w.assignment.code}</Code> · external ID <span className="font-mono">{w.assignment.externalCandidateId ?? "—"}</span></span> },
                { label: "Vendor", value: w.vendor ? `${w.vendor.name} (${w.vendor.code})` : "Direct" },
                { label: "QC remarks", value: w.qcRemarks ?? "—", full: true },
                { label: "Approval date", value: fmtDate(w.approvalDate) },
                { label: "Last updated", value: fmtDateTime(w.updatedAt) },
              ]} />
            </div>
          </Card>

          <Card title="Status history" padded={false}>
            <ol className="divide-y divide-slate-100">
              {w.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                  <div className="w-36 shrink-0 text-xs text-slate-500">{fmtDateTime(h.at)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {h.from && <><StatusBadge status={h.from} /><span className="text-slate-400">→</span></>}
                      <StatusBadge status={h.to} />
                      <span className="text-xs font-medium text-slate-600">{humanize(h.action)}{h.quantity ? ` · ${n(h.quantity)}` : ""}</span>
                    </div>
                    {h.remarks && <p className="mt-1 text-xs text-slate-600">{h.remarks}</p>}
                  </div>
                  <div className="text-xs text-slate-500">{h.report ? <Link href={`/reports/${h.report.id}`} className="hover:underline"><Code>{h.report.code}</Code></Link> : h.actor ?? "System"}</div>
                </li>
              ))}
            </ol>
          </Card>

          <Card title="Change history (previous → current values)" padded={false}>
            <Table head={["When", "Source", "Changes", "By"]}>
              {w.revisions.map((r) => {
                const after = (r.after ?? {}) as Record<string, string | null>;
                const before = (r.before ?? {}) as Record<string, string | null>;
                return (
                  <tr key={r.id}>
                    <Td className="text-xs">{fmtDateTime(r.at)}</Td>
                    <Td className="text-xs">{r.report ? <Link href={`/reports/${r.report.id}`} className="hover:underline"><Code>{r.report.code}</Code> v{r.report.version}</Link> : humanize(r.source)}</Td>
                    <Td className="whitespace-normal text-xs">
                      {Object.keys(after).map((k) => (
                        <div key={k}><span className="text-slate-500">{LABELS[k] ?? k}:</span> {r.before ? <><span className="text-slate-400 line-through">{before[k] ?? "—"}</span> → </> : null}<span className="font-medium">{after[k] ?? "—"}</span></div>
                      ))}
                    </Td>
                    <Td className="text-xs">{r.actor ?? "—"}</Td>
                  </tr>
                );
              })}
            </Table>
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Eligible payout">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Eligible quantity</dt><dd className="tabular font-semibold">{n(w.eligibleQty)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Candidate payout</dt><dd className="tabular font-semibold">{fmtMoney(w.candidatePayout, cur)}</dd></div>
              {w.vendorPayout !== null && <div className="flex justify-between"><dt className="text-slate-500">Vendor payout</dt><dd className="tabular font-semibold">{fmtMoney(w.vendorPayout, cur)}</dd></div>}
              {w.clientBillable !== null && <div className="flex justify-between"><dt className="text-slate-500">Client billable</dt><dd className="tabular font-semibold">{fmtMoney(w.clientBillable, cur)}</dd></div>}
              {w.clientAmount !== null && <div className="flex justify-between border-t border-slate-100 pt-2"><dt className="text-slate-500">Client reported amount</dt><dd className="tabular">{fmtMoney(w.clientAmount, cur)}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-slate-500">Payouts become eligible once work is final approved, using the assignment&apos;s rates (or the project&apos;s). Actual payment runs are a later phase.</p>
          </Card>
          <QcPanel id={w.id} status={w.status} actions={w.allowedActions} submitted={w.submittedQty} approved={w.approvedQty} rework={w.reworkQty} />
          {internal && w.reportRows.length > 0 && (
            <Card title="Report references" padded={false}>
              <ul className="divide-y divide-slate-100 text-sm">
                {w.reportRows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between px-5 py-2.5">
                    <Link href={`/reports/${r.report.id}`} className="hover:underline"><Code>{r.report.code}</Code> <span className="text-xs text-slate-500">v{r.report.version} · {humanize(r.report.reportType)} · row {r.rowNumber}</span></Link>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
