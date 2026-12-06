import type { Metadata } from "next";
import { AccessDenied } from "@/components/ui/feedback";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { REPORT_FIELDS } from "@/lib/reports/fields";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getReport } from "@/lib/services/reports";
import { ReportDetailView } from "./report-detail";

export const metadata: Metadata = { title: "Client report" };

export default async function ReportPage({ params }: PageProps<"/reports/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getReport(actor, id));
  if (res.denied) return <AccessDenied />;
  const [projects, templates] = await Promise.all([
    prisma.project.findMany({ where: { status: { not: "ARCHIVED" }, ...(can(actor.role, "assignment:manage_all") ? {} : { managers: { some: { userId: actor.id } } }) }, select: { id: true, code: true, name: true }, orderBy: { createdAt: "desc" } }),
    prisma.reportMappingTemplate.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <ReportDetailView
      initial={res.data}
      projects={projects}
      templates={templates}
      fields={REPORT_FIELDS.map((f) => ({ field: f.field, label: f.label, required: f.required, hint: f.hint }))}
      canWrite={can(actor.role, "reports:import") && actor.status === "ACTIVE"}
    />
  );
}
