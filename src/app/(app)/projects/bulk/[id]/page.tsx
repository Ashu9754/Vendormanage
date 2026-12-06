import type { Metadata } from "next";
import { AccessDenied } from "@/components/ui/feedback";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { IMPORT_FIELDS } from "@/lib/imports/columns";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getImport } from "@/lib/services/imports";
import { ImportDetailView } from "./import-detail";

export const metadata: Metadata = { title: "Bulk import" };

export default async function ImportPage({ params }: PageProps<"/projects/bulk/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getImport(actor, id));
  if (res.denied) return <AccessDenied />;
  const projects = await prisma.project.findMany({
    where: { status: { in: ["DRAFT", "ACTIVE", "ON_HOLD"] }, ...(can(actor.role, "assignment:manage_all") ? {} : { managers: { some: { userId: actor.id } } }) },
    select: { id: true, code: true, name: true },
    orderBy: { createdAt: "desc" },
  });
  const fields = IMPORT_FIELDS.map((f) => ({ field: f.field, label: f.label, required: f.required, hint: f.hint }));
  return <ImportDetailView initial={res.data} projects={projects} fields={fields} canWrite={actor.status === "ACTIVE"} />;
}
