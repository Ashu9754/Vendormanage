import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDateTime, humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listMappings, mappingHistory, unmappedQueue } from "@/lib/services/external-ids";
import { ResolveButton } from "./resolve";

export const metadata: Metadata = { title: "External IDs" };

export default async function ExternalIdsPage({ searchParams }: PageProps<"/external-ids">) {
  const actor = await requirePageActor();
  if (!can(actor.role, "mapping:manage")) return <AccessDenied />;
  const params = await flatParams(searchParams);
  const tab = params.tab === "history" || params.tab === "unmapped" ? params.tab : "mappings";
  const unmappedCount = await prisma.clientReportRow.count({ where: { status: "UNMAPPED" } });
  const projects = await prisma.project.findMany({ where: can(actor.role, "assignment:manage_all") ? {} : { managers: { some: { userId: actor.id } } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } });
  const tabs: [string, string][] = [["mappings", "Mappings"], ["unmapped", `Unmapped records (${unmappedCount})`], ["history", "Mapping history"]];

  let body: React.ReactNode;
  if (tab === "mappings") {
    const res = await load(listMappings(actor, params));
    if (res.denied) return <AccessDenied />;
    const d = res.data;
    body = (
      <>
        <FilterBar placeholder="Search external ID, assignment, candidate ID or name…" filters={[
          { name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })) },
          { name: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "removed", label: "Removed" }] },
        ]} />
        {d.items.length === 0 ? <EmptyState title="No mappings" /> : (
          <Table head={["External ID", "Platform", "Project", "TSB candidate", "Assignment", "Language · Type", "Work records", "Changes", "Status"]}>
            {d.items.map((m) => (
              <tr key={m.id}>
                <Td className="font-mono text-xs font-semibold">{m.externalCandidateId ?? <span className="font-sans font-normal text-slate-400">Not set</span>}{m.externalCandidateId?.startsWith("LEGACY-") && <div className="font-sans text-[11px] font-normal text-amber-700">placeholder — replace</div>}</Td>
                <Td className="text-xs">{m.platform?.name ?? "—"}</Td>
                <Td className="text-xs"><Link href={`/projects/${m.project.id}`} className="hover:underline">{m.project.code}</Link></Td>
                <Td><Link href={`/candidates/${m.candidate.id}`} className="font-medium text-slate-900 hover:text-brand-700">{m.candidate.code}</Link><div className="text-xs text-slate-500">{m.candidate.fullName}</div></Td>
                <Td><Code>{m.code}</Code></Td>
                <Td className="text-xs">{m.language.name}<div className="text-slate-500">{m.workType.name}</div></Td>
                <Td className="tabular">{m._count.workRecords}</Td>
                <Td className="tabular"><Link href={`/external-ids?tab=history&assignmentId=${m.id}`} className="text-brand-600 hover:underline">{m._count.mappingHistory}</Link></Td>
                <Td><StatusBadge status={m.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...d} basePath="/external-ids" params={params} />
      </>
    );
  } else if (tab === "history") {
    const res = await load(mappingHistory(actor, params));
    if (res.denied) return <AccessDenied />;
    const d = res.data;
    body = (
      <>
        <FilterBar placeholder="Search external ID or source…" />
        {params.assignmentId && <div className="border-b border-slate-100 px-4 py-2 text-xs text-slate-600">Showing one assignment · <Link href="/external-ids?tab=history" className="font-medium text-brand-600">Show all</Link></div>}
        {d.items.length === 0 ? <EmptyState title="No mapping history" /> : (
          <Table head={["When", "Action", "External ID", "Assignment", "Candidate", "Source", "By"]}>
            {d.items.map((h) => (
              <tr key={h.id}>
                <Td className="text-xs">{fmtDateTime(h.createdAt)}</Td>
                <Td><span className="text-xs font-medium">{humanize(h.action)}</span></Td>
                <Td className="font-mono text-xs">{h.previousExternalId && <><span className="text-slate-400 line-through">{h.previousExternalId}</span> → </>}{h.externalCandidateId}</Td>
                <Td className="text-xs"><Code>{h.assignment.code}</Code> · {h.assignment.project.code} · {h.assignment.language.name}</Td>
                <Td className="text-xs">{h.assignment.candidate.code} · {h.assignment.candidate.fullName}</Td>
                <Td className="text-xs">{humanize(h.source)}{h.sourceRef && <> · <Code>{h.sourceRef}</Code></>}</Td>
                <Td className="text-xs">{h.actor?.name ?? "System"}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...d} basePath="/external-ids" params={params} />
      </>
    );
  } else {
    const res = await load(unmappedQueue(actor, params));
    if (res.denied) return <AccessDenied />;
    const d = res.data;
    body = (
      <>
        <div className="border-b border-slate-100 bg-amber-50/50 px-4 py-3 text-xs text-amber-900">
          These external IDs appeared in client reports but are not mapped to any assignment on that project. They are <b>never matched automatically</b>. Link each one to the right assignment, create an assignment, or dismiss it. Only the waiting rows are then re-processed.
        </div>
        <FilterBar placeholder="Search external ID…" filters={[{ name: "projectId", label: "Project", options: projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })) }]} />
        {d.items.length === 0 ? <EmptyState title="Nothing waiting" description="Every external ID in imported reports is mapped." /> : (
          <Table head={["External ID", "Project", "Platform", "Rows waiting", "Reports", "First seen", ""]}>
            {d.items.map((u) => (
              <tr key={u.key}>
                <Td className="font-mono text-sm font-semibold">{u.externalCandidateId}</Td>
                <Td className="text-xs">{u.project ? `${u.project.code} · ${u.project.name}` : "—"}</Td>
                <Td className="text-xs">{u.platform?.name ?? "—"}</Td>
                <Td className="tabular font-semibold text-amber-700">{u.rows}</Td>
                <Td className="text-xs">{u.reports.map((r) => <Link key={r.id} href={`/reports/${r.id}`} className="mr-1 hover:underline"><Code>{r.code}</Code></Link>)}</Td>
                <Td className="text-xs">{fmtDateTime(u.firstSeen)}</Td>
                <Td className="text-right">{u.project && actor.status === "ACTIVE" && <ResolveButton item={{ projectId: u.project.id, projectCode: u.project.code, externalCandidateId: u.externalCandidateId!, platformId: u.platformId, languages: u.project.languages, workTypes: u.project.workTypes, rows: u.rows }} />}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...d} basePath="/external-ids" params={params} />
      </>
    );
  }

  return (
    <>
      <PageHeader title="External ID mapping" subtitle="Client platform IDs mapped to TSB candidates and assignments, per project. External IDs never replace TSB Candidate IDs." />
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {tabs.map(([k, l]) => <Link key={k} href={`/external-ids?tab=${k}`} className={`rounded-md px-3 py-1.5 font-medium ${tab === k ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500 hover:text-slate-800"}`}>{l}</Link>)}
      </div>
      <Card padded={false}>{body}</Card>
    </>
  );
}
