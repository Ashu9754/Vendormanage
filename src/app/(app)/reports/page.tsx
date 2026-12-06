import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listReports, REPORT_TYPES } from "@/lib/services/reports";

export const metadata: Metadata = { title: "Client Report Import Center" };

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listReports(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  const canImport = can(actor.role, "reports:import") && actor.status === "ACTIVE";
  return (
    <>
      <PageHeader
        title="Client Report Import Center"
        subtitle="Import client work, QC, rework, approval and payment reports (CSV, Excel, PDF, Word or Google Sheets). Every report is versioned and its original file is kept."
        actions={canImport && <><LinkButton href="/reports/templates" variant="secondary">Mapping templates</LinkButton><LinkButton href="/external-ids?tab=unmapped" variant="secondary">Unmapped IDs</LinkButton><LinkButton href="/reports/new"><Icon name="upload" />Import report</LinkButton></>}
      />
      <Card padded={false}>
        <FilterBar placeholder="Search report ID, title or file name…" filters={[
          { name: "reportType", label: "Type", options: REPORT_TYPES.map((t) => ({ value: t, label: humanize(t) })) },
          { name: "status", label: "Status", options: ["UPLOADED", "PROCESSING", "PARTIALLY_SUCCESSFUL", "COMPLETED", "FAILED"].map((s) => ({ value: s, label: humanize(s) })) },
        ]} />
        {data.items.length === 0 ? (
          <EmptyState title="No reports yet" description="Import a client report to create and update work records." />
        ) : (
          <Table head={["Report ID", "Type", "File", "Project", "Period", "Uploaded", "Rows", "Imported", "Unmapped", "Failed", "Status"]}>
            {data.items.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/70">
                <Td><Link href={`/reports/${r.id}`} className="hover:underline"><Code>{r.code}</Code></Link><div className="mt-0.5 text-[11px] text-slate-500">v{r.version}{r.supersededBy ? ` · superseded by ${r.supersededBy.code}` : ""}</div></Td>
                <Td className="text-xs">{humanize(r.reportType)}</Td>
                <Td className="max-w-52 truncate text-xs"><Link href={`/reports/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700">{r.title || r.file.fileName}</Link><div className="text-slate-500">{r.sourceFormat.toUpperCase()}</div></Td>
                <Td className="text-xs">{r.project?.code ?? "Per row"}</Td>
                <Td className="text-xs">{r.periodStart || r.periodEnd ? `${fmtDate(r.periodStart)} – ${fmtDate(r.periodEnd)}` : "—"}</Td>
                <Td className="text-xs">{fmtDateTime(r.createdAt)}<div className="text-slate-500">{r.uploadedBy.name}</div></Td>
                <Td className="tabular">{r.totalRows}</Td>
                <Td className="tabular text-emerald-700">{r.successCount + r.updatedCount}</Td>
                <Td className={`tabular ${r.unmappedCount ? "font-semibold text-amber-700" : ""}`}>{r.unmappedCount}</Td>
                <Td className={`tabular ${r.failedCount ? "font-semibold text-red-600" : ""}`}>{r.failedCount}</Td>
                <Td><StatusBadge status={r.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/reports" params={params} />
      </Card>
    </>
  );
}
