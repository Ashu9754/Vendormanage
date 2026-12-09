import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { can } from "@/lib/rbac";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDate, fmtMoney, humanize } from "@/lib/format";
import { flatParams } from "@/lib/page";
import { listWork, workScope, workSummary, type SummaryGroup } from "@/lib/services/work";
import { WORK_STATUSES } from "@/lib/work/statuses";

export const metadata: Metadata = { title: "Work & QC" };

const GROUPS: { key: SummaryGroup; label: string; internalOnly?: boolean }[] = [
  { key: "project", label: "By project" },
  { key: "candidate", label: "By candidate", internalOnly: false },
  { key: "vendor", label: "By vendor", internalOnly: true },
  { key: "language", label: "By language" },
  { key: "workType", label: "By work type" },
  { key: "status", label: "By status" },
];
const FILTER_KEY: Partial<Record<SummaryGroup, string>> = { project: "projectId", candidate: "candidateId", vendor: "vendorId", language: "languageId", workType: "workTypeId", status: "status" };

const n = (v: string | null) => (v === null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));

export default async function WorkPage({ searchParams }: PageProps<"/work">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const billing = can(actor.role, "billing:view"); // client billable amounts: Super Admin only
  const groups = GROUPS.filter((g) => (g.internalOnly ? internal : true) && !(actor.role === "CANDIDATE" && g.key === "candidate"));
  const group = (groups.find((g) => g.key === params.group)?.key ?? "project") as SummaryGroup;
  const [list, summary] = await Promise.all([listWork(actor, params), workSummary(actor, params, group)]);

  // Filter options limited to what the user can see.
  const scope = workScope(actor);
  const distinct = async (field: "projectId" | "vendorId" | "languageId" | "workTypeId") =>
    (await prisma.workRecord.findMany({ where: scope, distinct: [field], select: { [field]: true } as Record<string, true>, take: 300 })).map((r) => (r as unknown as Record<string, string | null>)[field]).filter((x): x is string => !!x);
  const [pIds, vIds, lIds, wIds] = await Promise.all([distinct("projectId"), internal ? distinct("vendorId") : Promise.resolve([]), distinct("languageId"), distinct("workTypeId")]);
  const [projects, vendors, languages, workTypes] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: pIds } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    prisma.vendor.findMany({ where: { id: { in: vIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.language.findMany({ where: { id: { in: lIds } }, orderBy: { name: "asc" } }),
    prisma.workType.findMany({ where: { id: { in: wIds } }, orderBy: { name: "asc" } }),
  ]);
  const currency = list.items[0]?.project.currency ?? "INR";
  const t = summary.totals;
  const qs = (extra: Record<string, string | undefined>) => {
    const sp = new URLSearchParams(Object.entries({ ...params, ...extra }).filter((e): e is [string, string] => !!e[1] && e[0] !== "page"));
    return `/work?${sp}`;
  };

  return (
    <>
      <PageHeader title={actor.role === "CANDIDATE" ? "My work" : "Work & QC"} subtitle="Work records from client reports, with QC status, approved quantities and eligible payouts." />
      <Card padded={false}>
        <FilterBar
          placeholder="Search work ID, task, external ID, assignment or candidate…"
          dateRange
          filters={[
            { name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })) },
            ...(internal ? [{ name: "vendorId", label: "Vendor", options: vendors.map((v) => ({ value: v.id, label: v.name })) }] : []),
            { name: "languageId", label: "Language", options: languages.map((l) => ({ value: l.id, label: l.name })) },
            { name: "workTypeId", label: "Work type", options: workTypes.map((w) => ({ value: w.id, label: w.name })) },
            { name: "status", label: "Status", options: WORK_STATUSES.map((s) => ({ value: s, label: humanize(s) })) },
          ]}
        />
        {params.candidateId && (
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 text-xs text-slate-600">
            Filtered to candidate <Code>{params.candidateId}</Code>
            <Link href={qs({ candidateId: undefined })} className="font-medium text-brand-600 hover:underline">Clear</Link>
          </div>
        )}
        <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-4 lg:grid-cols-8">
          {[
            ["Records", t.records.toLocaleString()],
            ["Submitted", n(t.submittedQty)],
            ["Approved", n(t.approvedQty)],
            ["Rejected", n(t.rejectedQty)],
            ["Rework", n(t.reworkQty)],
            ["Final approved", n(t.finalApprovedQty)],
            ["Eligible payout", t.candidatePayout === null ? "—" : fmtMoney(t.candidatePayout, currency)],
            [billing ? "Client billable" : internal || actor.role === "VENDOR" ? "Vendor payout" : "Eligible qty", billing ? fmtMoney(t.clientBillable, currency) : internal || actor.role === "VENDOR" ? fmtMoney(t.vendorPayout, currency) : n(t.eligibleQty)],
          ].map(([label, value]) => (
            <div key={label} className="bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">{label}</div>
              <div className="tabular mt-0.5 text-lg font-semibold text-slate-900">{value}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-6" padded={false} title="Summary" actions={
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {groups.map((g) => (
            <Link key={g.key} href={qs({ group: g.key })} className={`rounded-md px-2.5 py-1 text-xs font-medium ${group === g.key ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500 hover:text-slate-800"}`}>{g.label}</Link>
          ))}
        </div>
      }>
        {summary.rows.length === 0 ? (
          <EmptyState title="No work recorded for these filters" description="Work records are created when client reports are imported." />
        ) : (
          <Table head={[humanize(group), "Records", "Submitted", "Approved", "Rejected", "Rework", "Final approved", "Candidate payout", ...(internal || actor.role === "VENDOR" ? ["Vendor payout"] : []), ...(billing ? ["Client billable"] : [])]}>
            {summary.rows.map((r) => (
              <tr key={r.key ?? "none"} className="hover:bg-slate-50/70">
                <Td>{r.key && FILTER_KEY[group] ? <Link href={qs({ [FILTER_KEY[group]!]: r.key, group: group === "candidate" ? "project" : group })} className="font-medium text-slate-900 hover:text-brand-700">{group === "status" ? humanize(r.label) : r.label}</Link> : r.label}</Td>
                <Td className="tabular">{r.records}</Td>
                <Td className="tabular">{n(r.submittedQty)}</Td>
                <Td className="tabular">{n(r.approvedQty)}</Td>
                <Td className="tabular">{n(r.rejectedQty)}</Td>
                <Td className="tabular">{n(r.reworkQty)}</Td>
                <Td className="tabular font-medium">{n(r.finalApprovedQty)}</Td>
                <Td className="tabular">{fmtMoney(r.candidatePayout, currency)}</Td>
                {(internal || actor.role === "VENDOR") && <Td className="tabular">{fmtMoney(r.vendorPayout, currency)}</Td>}
                {billing && <Td className="tabular">{fmtMoney(r.clientBillable, currency)}</Td>}
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card className="mt-6" padded={false} title={`Work records (${list.total.toLocaleString()})`}>
        {list.items.length === 0 ? (
          <EmptyState title="No work records" />
        ) : (
          <Table head={["Work ID", "Date", "Project", "Candidate", "Language · Type", "External ID", "Submitted", "Approved", "Final", "Payout", "Status"]}>
            {list.items.map((w) => (
              <tr key={w.id} className="hover:bg-slate-50/70">
                <Td><Link href={`/work/${w.id}`} className="hover:underline"><Code>{w.code}</Code></Link>{w.taskRef && <div className="mt-0.5 text-[11px] text-slate-400">{w.taskRef}</div>}</Td>
                <Td className="text-xs">{fmtDate(w.workDate)}</Td>
                <Td className="text-xs">{w.project.code}</Td>
                <Td>{w.candidate.fullName}<div className="text-xs text-slate-500">{w.candidate.code}{w.vendor ? ` · ${w.vendor.name}` : ""}</div></Td>
                <Td className="text-xs">{w.language.name}<div className="text-slate-500">{w.workType.name}</div></Td>
                <Td className="font-mono text-xs">{w.assignment.externalCandidateId ?? "—"}</Td>
                <Td className="tabular">{n(w.submittedQty)} <span className="text-[10px] text-slate-400">{w.unit === "HOURS" ? "h" : "u"}</span></Td>
                <Td className="tabular">{n(w.approvedQty)}</Td>
                <Td className="tabular font-medium">{n(w.finalApprovedQty)}</Td>
                <Td className="tabular">{fmtMoney(w.candidatePayout, w.project.currency)}</Td>
                <Td><StatusBadge status={w.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...list} basePath="/work" params={params} />
      </Card>
    </>
  );
}
