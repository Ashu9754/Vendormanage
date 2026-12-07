import type { Metadata } from "next";
import { ProjectForm } from "@/components/forms/project-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { projectFormOptions } from "../options";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "project:create") || actor.status !== "ACTIVE") return <AccessDenied />;
  const opts = await projectFormOptions();
  const isPm = actor.role === "PROJECT_MANAGER";
  return (
    <>
      <PageHeader title="New project" back={{ href: "/projects", label: "Projects" }} />
      <Card>
        <ProjectForm mode="create" {...opts} initial={{ managerIds: isPm ? [actor.id] : [] }} lockedManagerId={isPm ? actor.id : undefined} showBilling={can(actor.role, "billing:view")} />
      </Card>
    </>
  );
}
