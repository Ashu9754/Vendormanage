import type { Metadata } from "next";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { can } from "@/lib/rbac";
import { ReportUploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Import client report" };

export default async function NewReportPage({ searchParams }: PageProps<"/reports/new">) {
  const actor = await requirePageActor();
  if (!can(actor.role, "reports:import") || actor.status !== "ACTIVE") return <AccessDenied />;
  const sp = await searchParams;
  const managed = can(actor.role, "assignment:manage_all") ? {} : { managers: { some: { userId: actor.id } } };
  const [projects, templates, latest] = await Promise.all([
    prisma.project.findMany({ where: { status: { not: "ARCHIVED" }, ...managed }, select: { id: true, code: true, name: true }, orderBy: { createdAt: "desc" } }),
    prisma.reportMappingTemplate.findMany({ select: { id: true, name: true, reportType: true }, orderBy: { name: "asc" } }),
    prisma.clientReport.findMany({ where: { supersededBy: null, ...(can(actor.role, "assignment:manage_all") ? {} : { project: managed }) }, select: { id: true, code: true, version: true, reportType: true, title: true, projectId: true }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  return (
    <>
      <PageHeader title="Import client report" subtitle="Step 1 — upload. Columns are detected next; nothing is imported until you review the preview and confirm." back={{ href: "/reports", label: "Report Import Center" }} />
      <Card>
        <ReportUploadForm projects={projects} templates={templates} reports={latest} defaults={{ supersedesId: typeof sp.supersedes === "string" ? sp.supersedes : "" }} />
      </Card>
    </>
  );
}
