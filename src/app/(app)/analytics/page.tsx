import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { flatParams } from "@/lib/page";
import { buildCatalogReport, canRun, REPORT_CATALOG } from "@/lib/reports/catalog";
import { can } from "@/lib/rbac";

export const metadata: Metadata = { title: "Reports & exports" };
const PREVIEW = 200;

export default async function AnalyticsPage({ searchParams }: PageProps<"/analytics">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const available = Object.entries(REPORT_CATALOG).filter(([, d]) => canRun(actor, d.access));
  const groups = [...new Set(available.map(([, d]) => d.group))];
  const type = params.type && available.some(([k]) => k === params.type) ? params.type : null;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const [projects, vendors, languages] = await Promise.all([
    prisma.project.findMany({ where: can(actor.role, "project:read_all") ? {} : actor.role === "PROJECT_MANAGER" ? { managers: { some: { userId: actor.id } } } : { workRecords: { some: actor.vendorId ? { vendorId: actor.vendorId } : { id: "__none__" } } }, select: { id: true, code: true }, orderBy: { code: "asc" } }),
    internal ? prisma.vendor.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    prisma.language.findMany({ orderBy: { name: "asc" } }),
  ]);
  let table: Awaited<ReturnType<typeof buildCatalogReport>> | null = null;
  let error: string | null = null;
  if (type) {
    try {
      table = await buildCatalogReport(actor, type, params);
    } catch (e) {
      if (e instanceof AppError) error = e.message;
      else throw e;
    }
  }
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1] && e[0] !== "type"));
  return (
    <>
      <PageHeader title="Reports & exports" subtitle="Live reports from portal data, limited to the records you are allowed to see. Export CSV, XLSX or PDF." />
      {!type && (
        <div className="grid gap-6 lg:grid-cols-2">
          {groups.map((g) => (
            <Card key={g} title={g} padded={false}>
              <ul className="divide-y divide-slate-100">
                {available.filter(([, d]) => d.group === g).map(([k, d]) => (
                  <li key={k}><Link href={`/analytics?type=${k}`} className="block px-5 py-3 hover:bg-slate-50"><div className="font-medium text-slate-900">{d.title}</div><div className="text-xs text-slate-500">{d.description}</div></Link></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {type && (
        <>
          <Card>
            <form method="get" className="grid items-end gap-3 sm:grid-cols-7">
              <input type="hidden" name="type" value={type} />
              <div className="sm:col-span-2"><div className="text-xs text-slate-500"><Link href="/analytics" className="text-brand-600">All reports</Link> / {REPORT_CATALOG[type].group}</div><div className="font-semibold">{REPORT_CATALOG[type].title}</div></div>
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">Project</span><select name="projectId" defaultValue={params.projectId ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">All</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></label>
              {internal && <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">Vendor</span><select name="vendorId" defaultValue={params.vendorId ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">All</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">Language</span><select name="languageId" defaultValue={params.languageId ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">All</option>{languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">From</span><input type="date" name="from" defaultValue={params.from ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">To</span><input type="date" name="to" defaultValue={params.to ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
              <button type="submit" className="h-9 rounded-md bg-brand-600 px-4 text-sm font-medium text-white sm:col-start-7">Run</button>
            </form>
          </Card>
          {error && <div className="mt-6"><Alert tone="warning">{error}</Alert></div>}
          {table && (
            <Card className="mt-6" padded={false} title={`${table.title} (${table.rows.length.toLocaleString()} row${table.rows.length === 1 ? "" : "s"})`} actions={<div className="flex gap-2">{["csv", "xlsx", "pdf"].map((fm) => <a key={fm} download href={`/api/analytics/${type}?${qs}&format=${fm}`} className="inline-flex h-8 items-center rounded-[var(--radius-control)] bg-transparent px-3 text-xs font-medium ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5">Export .{fm}</a>)}</div>}>
              <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">{table.subtitle}{table.rows.length > PREVIEW ? ` · showing the first ${PREVIEW} rows; exports contain all rows` : ""}</p>
              {table.rows.length === 0 ? <EmptyState title="No records for these filters" /> : (
                <Table head={table.columns}>
                  {table.rows.slice(0, PREVIEW).map((r, i) => <tr key={i}>{r.map((c, j) => <Td key={j} className={table!.numeric[j] ? "tabular text-right" : "max-w-xs truncate text-xs"}>{c}</Td>)}</tr>)}
                  {table.totals && <tr className="bg-slate-50 font-semibold">{table.totals.map((c, j) => <Td key={j} className={table!.numeric[j] ? "tabular text-right" : ""}>{c}</Td>)}</tr>}
                </Table>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
