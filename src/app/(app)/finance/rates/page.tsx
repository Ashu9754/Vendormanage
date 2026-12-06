import type { Metadata } from "next";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { UNIT_LABEL } from "@/lib/finance/rates";
import { fmtDate, fmtMoney, humanize, plural } from "@/lib/format";
import { flatParams } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listRateCards } from "@/lib/services/finance";
import { RateForm, RetireRate } from "./client";

export const metadata: Metadata = { title: "Rate Management" };

export default async function RatesPage({ searchParams }: PageProps<"/finance/rates">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const data = await listRateCards(actor, params);
  const canManage = can(actor.role, "rates:manage") && actor.status === "ACTIVE";
  const projects = await prisma.project.findMany({
    select: { id: true, code: true, name: true, languages: { select: { language: { select: { id: true, name: true } } } }, workTypes: { select: { workType: { select: { id: true, name: true } } } } },
    orderBy: { code: "asc" },
  });
  return (
    <>
      <PageHeader title="Rate Management" subtitle="Rates by project, language, work type, assignment and recipient, with effective dates. A rate is never edited — a new card replaces it from a date, so history is kept." />
      {canManage && <RateForm projects={projects.map((p) => ({ id: p.id, code: p.code, name: p.name, languages: p.languages.map((l) => l.language), workTypes: p.workTypes.map((w) => w.workType) }))} />}
      <Card className="mt-6" padded={false}>
        <FilterBar placeholder="Search rate ID, notes or assignment…" filters={[
          { name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: p.code })) },
          { name: "recipientType", label: "Recipient", options: [{ value: "CANDIDATE", label: "Candidate" }, { value: "VENDOR", label: "Vendor" }, { value: "CLIENT", label: "Client" }] },
          { name: "status", label: "Status", options: [{ value: "CURRENT", label: "In effect today" }, { value: "ACTIVE", label: "Active (any date)" }, { value: "RETIRED", label: "Retired" }] },
        ]} />
        {data.items.length === 0 ? <EmptyState title="No rate cards" /> : (
          <Table head={["Rate ID", "Project", "Recipient", "Scope", "Rate", "Effective", "Source", "Used by", "Status", ""]}>
            {data.items.map((r) => (
              <tr key={r.id}>
                <Td><Code>{r.code}</Code></Td>
                <Td className="text-xs">{r.project.code}</Td>
                <Td className="text-xs">{humanize(r.recipientType)}</Td>
                <Td className="text-xs">{r.assignment ? <>Assignment {r.assignment.code} · {r.assignment.candidate.code}</> : [r.language?.name, r.workType?.name].filter(Boolean).join(" · ") || "Project default"}</Td>
                <Td className="tabular font-medium">{r.unit === "PERCENTAGE" ? `${r.amount.toString()}%` : fmtMoney(r.amount.toString(), r.currency)}<div className="text-[11px] font-normal text-slate-500">{r.unit === "OTHER" ? `per ${r.unitLabel}` : UNIT_LABEL[r.unit]}</div></Td>
                <Td className="text-xs">{fmtDate(r.effectiveFrom)} → {r.effectiveTo ? fmtDate(r.effectiveTo) : "open"}</Td>
                <Td className="text-xs">{humanize(r.source)}{r.createdBy && <div className="text-slate-500">{r.createdBy.name}</div>}</Td>
                <Td className="tabular text-xs">{plural(r._count.lines, "line")}</Td>
                <Td><StatusBadge status={r.status === "ACTIVE" ? "ACTIVE" : "ARCHIVED"} /></Td>
                <Td className="text-right">{canManage && r.status === "ACTIVE" && <RetireRate id={r.id} code={r.code} />}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/finance/rates" params={params} />
      </Card>
    </>
  );
}
