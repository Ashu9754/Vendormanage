import type { Metadata } from "next";
import { AccessDenied } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { REPORT_FIELDS } from "@/lib/reports/fields";
import { load } from "@/lib/page";
import { listTemplates } from "@/lib/services/reports";
import { TemplatesClient } from "./templates-client";

export const metadata: Metadata = { title: "Mapping templates" };

export default async function TemplatesPage() {
  const actor = await requirePageActor();
  const res = await load(listTemplates(actor));
  if (res.denied) return <AccessDenied />;
  const [clients, platforms] = await Promise.all([prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }), prisma.platform.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  return (
    <>
      <PageHeader title="Column mapping templates" subtitle="Save how each client's columns map to TSB fields (e.g. Worker ID → External Candidate ID) and reuse it on every upload." back={{ href: "/reports", label: "Report Import Center" }} />
      <TemplatesClient
        templates={res.data.map((t) => ({ id: t.id, name: t.name, reportType: t.reportType, clientId: t.clientId, platformId: t.platformId, client: t.client?.name ?? null, platform: t.platform?.name ?? null, mapping: t.mapping as Record<string, string | null>, uses: t._count.reports, createdBy: t.createdBy.name }))}
        fields={REPORT_FIELDS.map((f) => ({ field: f.field, label: f.label }))}
        clients={clients}
        platforms={platforms}
        canWrite={actor.status === "ACTIVE"}
      />
    </>
  );
}
