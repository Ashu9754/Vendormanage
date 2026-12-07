import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CandidateForm } from "@/components/forms/candidate-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getCandidate } from "@/lib/services/candidates";
import { vendorOptions } from "@/lib/services/vendors";
import { candidateInitial } from "@/lib/form-initial";

export const metadata: Metadata = { title: "Edit candidate" };

export default async function EditCandidatePage({ params }: PageProps<"/candidates/[id]/edit">) {
  const actor = await requirePageActor();
  const { id } = await params;
  if (actor.candidateId === id) redirect("/profile/edit");
  const vendor = actor.role === "VENDOR";
  if ((!can(actor.role, "candidate:update") && !vendor) || actor.status !== "ACTIVE") return <AccessDenied />;
  const res = await load(getCandidate(actor, id));
  if (res.denied) return <AccessDenied />;
  const c = res.data;
  // Vendors edit only their own team (getCandidate is already scoped to it) and cannot change the vendor.
  if (vendor && c.vendor?.id !== actor.vendorId) return <AccessDenied />;
  const [languages, vendors] = await Promise.all([prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }), vendorOptions({ includePending: true })]);
  return (
    <>
      <PageHeader title={`Edit ${c.fullName}`} subtitle={`Permanent ID ${c.code} cannot be changed.`} back={{ href: `/candidates/${id}`, label: "Back to profile" }} />
      <Card>
        <CandidateForm mode="edit" id={id} initial={candidateInitial(c)} languages={languages} vendors={vendors} showVendor={!vendor} />
      </Card>
    </>
  );
}
