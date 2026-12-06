import type { Metadata } from "next";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { can } from "@/lib/rbac";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "New bulk import" };

export default async function NewImportPage({ searchParams }: PageProps<"/projects/bulk/new">) {
  const actor = await requirePageActor();
  if (!can(actor.role, "assignment:import") || actor.status !== "ACTIVE") return <AccessDenied />;
  const sp = await searchParams;
  const projects = await prisma.project.findMany({
    where: {
      status: { in: ["DRAFT", "ACTIVE", "ON_HOLD"] },
      ...(can(actor.role, "assignment:manage_all") ? {} : { managers: { some: { userId: actor.id } } }),
    },
    select: { id: true, code: true, name: true },
    orderBy: { createdAt: "desc" },
  });
  return (
    <>
      <PageHeader title="New bulk import" subtitle="Step 1 of 3 — upload a file. You'll map columns and review validation before anything is saved." back={{ href: "/projects/bulk", label: "Bulk assignment" }} />
      <Card>
        <UploadForm projects={projects} defaultProjectId={typeof sp.projectId === "string" ? sp.projectId : ""} />
      </Card>
    </>
  );
}
