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
import { fmtDateTime, humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { listImports } from "@/lib/services/imports";

export const metadata: Metadata = { title: "Bulk assignment" };
const STATUSES = ["UPLOADED", "VALIDATING", "PROCESSING", "PARTIALLY_SUCCESSFUL", "COMPLETED", "FAILED"];

export default async function BulkImportsPage({ searchParams }: PageProps<"/projects/bulk">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listImports(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  return (
    <>
      <PageHeader
        title="Bulk assignment"
        subtitle="Upload CSV or Excel files to assign candidates to projects in bulk. Every row is processed independently."
        actions={
          <>
            <a href="/api/imports/template?format=xlsx" download className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-transparent px-4 text-sm font-medium text-pearl ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5"><Icon name="download" />Template (.xlsx)</a>
            <a href="/api/imports/template?format=csv" download className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-transparent px-4 text-sm font-medium text-pearl ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5"><Icon name="download" />Template (.csv)</a>
            {actor.status === "ACTIVE" && <LinkButton href="/projects/bulk/new"><Icon name="upload" />New import</LinkButton>}
          </>
        }
      />
      <Card title="Import history" padded={false}>
        <FilterBar placeholder="Search import ID or file name…" filters={[{ name: "status", label: "Status", options: STATUSES.map((s) => ({ value: s, label: humanize(s) })) }]} />
        {data.items.length === 0 ? (
          <EmptyState title={params.q || params.status ? "No imports match your filters" : "No imports yet"} description="Download the template, fill one row per assignment, and upload it." />
        ) : (
          <Table head={["Import ID", "File", "Default project", "Uploaded", "Total", "Created", "Updated", "Duplicates", "Failed", "Runs", "Status"]}>
            {data.items.map((i) => (
              <tr key={i.id} className="hover:bg-slate-50/70">
                <Td><Link href={`/projects/bulk/${i.id}`} className="hover:underline"><Code>{i.code}</Code></Link></Td>
                <Td className="max-w-56 truncate"><Link href={`/projects/bulk/${i.id}`} className="font-medium text-slate-900 hover:text-brand-700">{i.fileName}</Link><div className="text-xs text-slate-500">{i.mode === "UPSERT" ? "Update existing" : "Create new"}</div></Td>
                <Td>{i.project ? i.project.code : <span className="text-slate-400">Per row</span>}</Td>
                <Td className="text-xs">{fmtDateTime(i.createdAt)}<div className="text-slate-500">{i.uploadedBy.name}</div></Td>
                <Td className="tabular">{i.totalRows}</Td>
                <Td className="tabular text-emerald-700">{i.successCount}</Td>
                <Td className="tabular text-sky-700">{i.updatedCount}</Td>
                <Td className="tabular text-slate-500">{i.duplicateCount}</Td>
                <Td className={`tabular ${i.failedCount ? "font-semibold text-red-600" : ""}`}>{i.failedCount}</Td>
                <Td className="tabular">{i._count.runs}</Td>
                <Td><StatusBadge status={i.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/projects/bulk" params={params} />
      </Card>
    </>
  );
}
