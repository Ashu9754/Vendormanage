import type { Metadata } from "next";
import { ProjectForm } from "@/components/forms/project-form";
import { AccessDenied, Alert } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { isoDate } from "@/lib/format";
import { load } from "@/lib/page";
import { getProject } from "@/lib/services/projects";
import { projectFormOptions } from "../../options";

export const metadata: Metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: PageProps<"/projects/[id]/edit">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getProject(actor, id));
  if (res.denied) return <AccessDenied />;
  const p = res.data;
  if (!p.canEdit) return <AccessDenied message="You can only edit projects you manage." />;
  if (p.status === "ARCHIVED") return <Alert tone="warning" title="Archived">Archived projects cannot be edited.</Alert>;
  const opts = await projectFormOptions();
  // Keep any current (possibly inactive) client/platform selectable.
  if (!opts.clients.some((c) => c.id === p.client.id)) opts.clients.push(p.client);
  if (p.platform && !opts.platforms.some((c) => c.id === p.platform!.id)) opts.platforms.push(p.platform);
  return (
    <>
      <PageHeader title={`Edit ${p.name}`} subtitle={`Permanent ID ${p.code} cannot be changed.`} back={{ href: `/projects/${id}`, label: "Back to project" }} />
      <Card>
        <ProjectForm
          mode="edit"
          id={id}
          showBilling={p.clientBillingRate !== null}
          {...opts}
          initial={{
            name: p.name, clientId: p.client.id, platformId: p.platform?.id ?? "", category: p.category,
            description: p.description ?? "", instructions: p.instructions ?? "",
            languageIds: p.languages.map((l) => l.id), workTypeIds: p.workTypes.map((w) => w.id),
            startDate: isoDate(p.startDate), endDate: isoDate(p.endDate), currency: p.currency,
            candidateRate: p.candidateRate ?? "", vendorRate: p.vendorRate ?? "", clientBillingRate: p.clientBillingRate ?? "",
            managerIds: p.managers.map((m) => m.id),
          }}
        />
      </Card>
    </>
  );
}
