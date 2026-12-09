import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { Pill, StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { Card, Code, DetailList, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { ASSIGNMENT_PAGE_SIZE, getProject } from "@/lib/services/projects";
import { prisma } from "@/lib/db";
import { vendorOptions } from "@/lib/services/vendors";
import { PROJECT_TRANSITIONS } from "@/lib/validation/project";
import { AssignCandidate, AssignmentStatus, AssignVendor, ProjectStatusActions } from "./project-actions";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const sp = await flatParams(searchParams);
  const res = await load(getProject(actor, id, { assignmentPage: Number(sp.page) || 1, assignmentQ: sp.q }));
  if (res.denied) return <AccessDenied />;
  const p = res.data;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const admin = can(actor.role, "project:update_all");
  const transitions = p.canEdit ? PROJECT_TRANSITIONS[p.status].filter((s) => s !== "ARCHIVED" || admin) : [];
  const assignedVendorIds = p.vendorAssignments.filter((v) => v.status !== "REMOVED").map((v) => v.vendor.id);
  const availableVendors = p.canManageAssignments ? (await vendorOptions()).filter((v) => !assignedVendorIds.includes(v.id)) : [];
  const platforms = p.canManageAssignments ? await prisma.platform.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const projectPlatformId = p.platform?.id ?? null;

  const rates = [
    p.candidateRate !== null && { label: actor.role === "CANDIDATE" ? "Your rate" : "Candidate rate", value: fmtMoney(p.candidateRate, p.currency) },
    p.vendorRate !== null && { label: "Vendor rate", value: fmtMoney(p.vendorRate, p.currency) },
    p.clientBillingRate !== null && { label: "Client billing rate", value: fmtMoney(p.clientBillingRate, p.currency) },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <>
      <PageHeader
        back={{ href: "/projects", label: actor.role === "CANDIDATE" ? "My projects" : "Projects" }}
        title={<span className="flex flex-wrap items-center gap-3">{p.name}<StatusBadge status={p.status} /></span>}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Code>{p.code}</Code>{p.client.name}{p.platform && <> · {p.platform.name}</>}</span>}
        actions={
          <>
            <ProjectStatusActions id={p.id} name={p.name} transitions={transitions} canDelete={can(actor.role, "project:delete") && p.status === "DRAFT" && p.assignmentTotal === 0 && p.vendorAssignments.length === 0} />
            {p.canEdit && p.status !== "ARCHIVED" && <LinkButton size="sm" href={`/projects/${p.id}/edit`}><Icon name="edit" className="size-3.5" />Edit</LinkButton>}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Details">
            <DetailList
              items={[
                { label: "Category", value: p.category },
                { label: "Timeline", value: `${fmtDate(p.startDate)} → ${fmtDate(p.endDate)}` },
                { label: "Languages", value: <div className="flex flex-wrap gap-1">{p.languages.map((l) => <Pill key={l.id}>{l.name}</Pill>)}</div> },
                { label: "Work types", value: <div className="flex flex-wrap gap-1">{p.workTypes.map((w) => <Pill key={w.id}>{w.name}</Pill>)}</div> },
                { label: "Description", value: p.description ? <p className="whitespace-pre-wrap">{p.description}</p> : "—", full: true },
              ]}
            />
          </Card>
          <Card title="Instructions">
            {p.instructions ? <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{p.instructions}</div> : <p className="text-sm text-slate-500">No instructions provided.</p>}
          </Card>
          {internal && (
            <Card title={`Vendor partners (${assignedVendorIds.length})`} padded={false}>
              {p.canManageAssignments && <AssignVendor projectId={p.id} vendors={availableVendors} />}
              {p.vendorAssignments.length === 0 ? (
                <EmptyState title="No vendors assigned" />
              ) : (
                <Table head={["Vendor", "Since", "Status"]}>
                  {p.vendorAssignments.map((va) => (
                    <tr key={va.id}>
                      <Td><Link href={`/vendors/${va.vendor.id}`} className="font-medium text-slate-900 hover:text-brand-700">{va.vendor.name}</Link><div className="text-xs text-slate-500">{va.vendor.code}</div></Td>
                      <Td>{fmtDate(va.assignedAt)}</Td>
                      <Td>{p.canManageAssignments ? <AssignmentStatus url={`/api/projects/${p.id}/vendors/${va.id}`} status={va.status} label={va.vendor.name} /> : <StatusBadge status={va.status} />}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}
          <Card
            title={actor.role === "CANDIDATE" ? "My assignments" : `Candidate assignments (${p.assignmentTotal.toLocaleString()}${p.assignmentQuery ? " matching" : ""})`}
            padded={false}
            actions={p.canManageAssignments && can(actor.role, "assignment:import") ? <LinkButton size="sm" variant="secondary" href={`/projects/bulk/new?projectId=${p.id}`}><Icon name="upload" className="size-3.5" />Bulk assign</LinkButton> : undefined}
          >
            {(p.assignmentTotal > ASSIGNMENT_PAGE_SIZE || p.assignmentQuery) && (
              <form method="get" className="flex gap-2 border-b border-slate-100 px-4 py-3">
                <input name="q" defaultValue={p.assignmentQuery} placeholder="Search assignment ID, external ID, candidate ID or name…" aria-label="Search assignments" className="h-9 flex-1 rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" />
                <button type="submit" className="h-9 rounded-[var(--radius-control)] bg-transparent px-3 text-sm font-medium ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5">Search</button>
                {p.assignmentQuery && <Link href={`/projects/${p.id}`} className="inline-flex h-9 items-center px-2 text-xs text-slate-500 hover:text-slate-800">Clear</Link>}
              </form>
            )}
            {p.canManageAssignments && <AssignCandidate projectId={p.id} languages={p.languages} workTypes={p.workTypes} platforms={platforms} defaultPlatformId={projectPlatformId} showRates={p.vendorRate !== null} showClientRate={p.clientBillingRate !== null} />}
            {p.candidateAssignments.length === 0 ? (
              <EmptyState title="No candidates assigned" description={p.canManageAssignments ? "Candidates from a vendor partner can be assigned once that vendor is on the project." : undefined} />
            ) : (
              <Table head={["Assignment", "Candidate", "Language · Work type", "External ID", "Vendor", actor.role === "CANDIDATE" ? "Your rate" : actor.role === "VENDOR" ? "Team rate" : "Candidate rate", "Assigned", "Status"]}>
                {p.candidateAssignments.map((a) => (
                  <tr key={a.id}>
                    <Td><Code>{a.code}</Code>{a.importCode && <div className="mt-0.5 text-[11px] text-slate-400">via {a.importCode}</div>}</Td>
                    <Td>{internal || actor.role === "VENDOR" ? <Link href={`/candidates/${a.candidate.id}`} className="font-medium text-slate-900 hover:text-brand-700">{a.candidate.fullName}</Link> : a.candidate.fullName}<div className="text-xs text-slate-500">{a.candidate.code}</div></Td>
                    <Td>{a.language.name}<div className="text-xs text-slate-500">{a.workType.name}</div></Td>
                    <Td><span className="font-mono text-xs">{a.externalCandidateId ?? "—"}</span><div className="text-xs text-slate-500">{a.platform?.name ?? "—"}</div></Td>
                    <Td>{a.vendor ? a.vendor.name : <span className="text-slate-400">Direct</span>}</Td>
                    <Td className="tabular">{a.rateSetByVendor && a.candidateRate === null ? <span className="text-xs text-slate-500">{internal ? "Paid by vendor" : "Not set"}</span> : fmtMoney(a.candidateRate, p.currency)}{a.hasRateOverride && <div className="text-[11px] text-amber-700">override</div>}</Td>
                    <Td className="text-xs">{fmtDate(a.assignmentDate)}</Td>
                    <Td>{p.canManageAssignments ? <AssignmentStatus url={`/api/projects/${p.id}/candidates/${a.id}`} status={a.status} label={`${a.candidate.fullName} (${a.language.name})`} /> : <StatusBadge status={a.status} />}</Td>
                  </tr>
                ))}
              </Table>
            )}
            {p.assignmentPageCount > 1 && (
              <Pagination page={p.assignmentPage} pageCount={p.assignmentPageCount} total={p.assignmentTotal} pageSize={ASSIGNMENT_PAGE_SIZE} basePath={`/projects/${p.id}`} params={{ q: p.assignmentQuery || undefined }} />
            )}
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Rates">
            <dl className="space-y-3">
              {rates.map((r) => (
                <div key={r.label} className="flex items-baseline justify-between">
                  <dt className="text-xs font-medium text-slate-500">{r.label}</dt>
                  <dd className="tabular text-base font-semibold text-slate-900">{r.value}</dd>
                </div>
              ))}
              {p.clientBillingRate !== null && p.vendorRate !== null && (
                <div className="flex items-baseline justify-between border-t border-slate-100 pt-3">
                  <dt className="text-xs font-medium text-slate-500">Unit margin</dt>
                  <dd className={`tabular text-sm font-semibold ${Number(p.clientBillingRate) - Number(p.vendorRate) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {fmtMoney(Number(p.clientBillingRate) - Number(p.vendorRate), p.currency)}
                  </dd>
                </div>
              )}
            </dl>
          </Card>
          {internal && (
            <Card title="Team">
              <DetailList
                items={[
                  { label: "Project managers", value: <ul className="space-y-1">{p.managers.map((m) => <li key={m.id}>{m.name}{m.isPrimary && <span className="ml-2 text-xs text-brand-700">Primary</span>}</li>)}</ul>, full: true },
                  { label: "Created by", value: p.createdBy ?? "—", full: true },
                  { label: "Created", value: fmtDateTime(p.createdAt) },
                  { label: "Last updated", value: fmtDateTime(p.updatedAt) },
                ]}
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
