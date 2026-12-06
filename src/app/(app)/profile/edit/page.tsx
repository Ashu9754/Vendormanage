import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CandidateForm } from "@/components/forms/candidate-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { candidateInitial } from "@/lib/form-initial";
import { getCandidate } from "@/lib/services/candidates";

export const metadata: Metadata = { title: "Edit my profile" };

export default async function EditMyProfilePage() {
  const actor = await requirePageActor();
  if (!actor.candidateId) redirect("/profile");
  if (actor.status !== "ACTIVE") return <AccessDenied message="Your profile can be edited once your account is active." />;
  const c = await getCandidate(actor, actor.candidateId);
  const languages = await prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader title="Edit my profile" subtitle={`Candidate ID ${c.code}`} back={{ href: "/profile", label: "My profile" }} />
      <Card><CandidateForm mode="self" id={c.id} initial={candidateInitial(c)} languages={languages} vendors={[]} /></Card>
    </>
  );
}
