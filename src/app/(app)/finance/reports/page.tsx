import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { buildFinanceReport, FINANCE_REPORTS, type FinanceReportType } from "@/lib/finance/reports";
import { AppError } from "@/lib/errors";
import { flatParams } from "@/lib/page";

export const metadata: Metadata = { title: "Finance reports" };

export default async function FinanceReportsPage({ searchParams }: PageProps<"/finance/reports">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const type = (params.type && params.type in FINANCE_REPORTS ? params.type : "candidate-payouts") as FinanceReportType;
  const [projects, batches] = await Promise.all([
    prisma.project.findMany({ select: { id: true, code: true }, orderBy: { code: "asc" } }),
    prisma.paymentBatch.findMany({ select: { id: true, code: true, name: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  let table: Awaited<ReturnType<typeof buildFinanceReport>> | null = null;
  let error: string | null = null;
  try {
    table = await buildFinanceReport(actor, type, params);
  } catch (e) {
    if (e instanceof AppError) error = e.message;
    else throw e;
  }
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1] && e[0] !== "type"));
  const exportUrl = (fmt: string) => `/api/finance/reports/${type}?${qs}&format=${fmt}`;
  return (
    <>
      <PageHeader title="Finance reports" subtitle="Computed live from payments, transactions and adjustments. Exports include the same totals." />
      <Card>
        <form method="get" className="grid items-end gap-3 sm:grid-cols-6">
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-[13px] font-medium text-slate-700">Report</span>
            <select name="type" defaultValue={type} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none">{Object.entries(FINANCE_REPORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="block"><span className="mb-1.5 block text-[13px] font-medium text-slate-700">Project</span>
            <select name="projectId" defaultValue={params.projectId ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">All</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select>
          </label>
          {type === "batch" ? (
            <label className="block sm:col-span-2"><span className="mb-1.5 block text-[13px] font-medium text-slate-700">Batch</span>
              <select name="batchId" defaultValue={params.batchId ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">Select…</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select>
            </label>
          ) : (
            <>
              <label className="block"><span className="mb-1.5 block text-[13px] font-medium text-slate-700">From</span><input type="date" name="from" defaultValue={params.from ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
              <label className="block"><span className="mb-1.5 block text-[13px] font-medium text-slate-700">To</span><input type="date" name="to" defaultValue={params.to ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
            </>
          )}
          <button type="submit" className="h-9 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">Run report</button>
        </form>
      </Card>
      {error && <div className="mt-6"><Alert tone="warning">{error}</Alert></div>}
      {table && (
        <Card className="mt-6" padded={false} title={table.title} actions={
          <div className="flex gap-2">{["csv", "xlsx", "pdf"].map((f) => <a key={f} href={exportUrl(f)} download className="inline-flex h-8 items-center rounded-[var(--radius-control)] bg-transparent px-3 text-xs font-medium ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5">Export .{f}</a>)}</div>
        }>
          <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">{table.subtitle}</p>
          {table.rows.length === 0 ? <EmptyState title="No records for these filters" /> : (
            <Table head={table.columns}>
              {table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <Td key={j} className={table!.numeric[j] ? "tabular text-right" : "text-xs"}>{c}</Td>)}</tr>)}
              {table.totals && <tr className="bg-slate-50 font-semibold">{table.totals.map((c, j) => <Td key={j} className={table!.numeric[j] ? "tabular text-right" : ""}>{c}</Td>)}</tr>}
            </Table>
          )}
        </Card>
      )}
      <p className="mt-4 text-xs text-slate-500">PDF exports use a Latin font: names in other scripts appear as “?” in PDFs (CSV/XLSX keep them). <Link href="/finance" className="text-brand-600">Back to overview</Link></p>
    </>
  );
}
