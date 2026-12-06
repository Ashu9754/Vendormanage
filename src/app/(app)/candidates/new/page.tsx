import type { Metadata } from "next";
import { CandidateForm } from "@/components/forms/candidate-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { can } from "@/lib/rbac";
import { vendorOptions } from "@/lib/services/vendors";

export const metadata: Metadata = { title: "Add candidate" };

export default async function NewCandidatePage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "candidate:create") || actor.status !== "ACTIVE") return <AccessDenied />;
  const isVendor = actor.role === "VENDOR";
  const [languages, vendors] = await Promise.all([prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }), vendorOptions({ includePending: true })]);
  return (
    <>
      <PageHeader
        title={isVendor ? "Add team member" : "Add candidate"}
        subtitle={isVendor ? "The candidate joins your team straight away, with no approval needed. A permanent CAND ID is assigned on save." : "Admin-created candidates are approved immediately. A permanent CAND ID is assigned on save."}
        back={{ href: "/candidates", label: isVendor ? "My team" : "Candidates" }}
      />
      <Card>
        <CandidateForm mode="create" languages={languages} vendors={vendors} showVendor={!isVendor} />
      </Card>
    </>
  );
}
