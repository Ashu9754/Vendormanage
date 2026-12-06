import type { Metadata } from "next";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Card, Code, DetailList, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/rbac";
import { ChangePassword } from "./change-password";
import { NotificationPrefs } from "./notification-prefs";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage() {
  const actor = await requirePageActor();
  const [user, cand, vendor, sessions] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { createdAt: true, lastLoginAt: true } }),
    actor.candidateId ? prisma.candidate.findUnique({ where: { id: actor.candidateId }, select: { id: true, code: true, status: true } }) : null,
    actor.vendorId ? prisma.vendor.findUnique({ where: { id: actor.vendorId }, select: { id: true, code: true, status: true, name: true } }) : null,
    prisma.session.count({ where: { userId: actor.id, expiresAt: { gt: new Date() } } }),
  ]);
  return (
    <>
      <PageHeader title="My profile" subtitle="Your account and sign-in settings." />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card title="Account">
            <DetailList
              items={[
                { label: "Name", value: actor.name },
                { label: "Email", value: actor.email },
                { label: "Role", value: ROLE_LABELS[actor.role] },
                { label: "Status", value: <StatusBadge status={actor.status} /> },
                { label: "Member since", value: fmtDateTime(user.createdAt) },
                { label: "Last sign-in", value: fmtDateTime(user.lastLoginAt) },
                { label: "Active sessions", value: sessions },
              ]}
            />
          </Card>
          {cand && (
            <Card title="Candidate profile" actions={actor.status === "ACTIVE" && <LinkButton size="sm" href="/profile/edit">Edit profile & payment details</LinkButton>}>
              <div className="flex items-center gap-3"><Code>{cand.code}</Code><StatusBadge status={cand.status} /><LinkButton size="sm" variant="ghost" href={`/candidates/${cand.id}`}>View full profile</LinkButton></div>
            </Card>
          )}
          {vendor && (
            <Card title="Vendor account" actions={actor.status === "ACTIVE" && <LinkButton size="sm" href={`/vendors/${vendor.id}/edit`}>Edit vendor details</LinkButton>}>
              <div className="flex items-center gap-3">{vendor.name}<Code>{vendor.code}</Code><StatusBadge status={vendor.status} /><LinkButton size="sm" variant="ghost" href={`/vendors/${vendor.id}`}>View</LinkButton></div>
            </Card>
          )}
        </div>
        <Card title="Change password"><ChangePassword /></Card>
      </div>
      <Card title="Notifications" className="mt-6"><NotificationPrefs /></Card>
    </>
  );
}
