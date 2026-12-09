import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { Pill, StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { Card, Code, DetailList, PageHeader } from "@/components/ui/layout";
import { RevealText } from "@/components/ui/reveal";
import { Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getCandidate } from "@/lib/services/candidates";
import { CandidateActions } from "./candidate-actions";

export const metadata: Metadata = { title: "Candidate" };

export default async function CandidatePage({ params }: PageProps<"/candidates/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getCandidate(actor, id));
  if (res.denied) return <AccessDenied />;
  const c = res.data;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const assignments = internal
    ? await prisma.candidateAssignment.findMany({ where: { candidateId: id }, include: { project: { select: { id: true, code: true, name: true, status: true } }, language: { select: { name: true } }, workType: { select: { name: true } }, platform: { select: { name: true } } }, orderBy: { createdAt: "desc" } })
    : [];
  const ownTeam = actor.role === "VENDOR" && !!actor.vendorId && c.vendor?.id === actor.vendorId;
  const canEdit = actor.status === "ACTIVE" && (can(actor.role, "candidate:update") || actor.candidateId === id || ownTeam);
  const isAdmin = can(actor.role, "candidate:approve") && actor.status === "ACTIVE";

  return (
    <>
      <PageHeader
        back={actor.role === "CANDIDATE" ? undefined : { href: "/candidates", label: actor.role === "VENDOR" ? "My team" : "Candidates" }}
        title={<span className="flex flex-wrap items-center gap-3">{c.fullName}<StatusBadge status={c.status} /></span>}
        subtitle={<span className="flex items-center gap-2"><Code>{c.code}</Code> Registered {fmtDate(c.createdAt)}</span>}
        actions={
          <>
            <CandidateActions id={c.id} status={c.status} name={c.fullName} canApprove={isAdmin} canDelete={isAdmin && can(actor.role, "candidate:delete")} canManageTeam={ownTeam && actor.status === "ACTIVE"} />
            {canEdit && <LinkButton href={actor.candidateId === id ? "/profile/edit" : `/candidates/${c.id}/edit`} size="sm"><Icon name="edit" className="size-3.5" />Edit</LinkButton>}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Profile">
            <DetailList
              items={[
                { label: "Email", value: c.email },
                { label: "Mobile", value: c.mobile },
                { label: "City", value: c.city },
                { label: "State", value: c.state },
                { label: "Experience", value: `${c.experienceYears} years` },
                { label: "Vendor partner", value: c.vendor ? (internal ? <Link className="text-brand-700 hover:underline" href={`/vendors/${c.vendor.id}`}>{c.vendor.name} ({c.vendor.code})</Link> : `${c.vendor.name} (${c.vendor.code})`) : "Direct (no vendor)" },
                { label: "Preferred languages", value: <div className="flex flex-wrap gap-1">{c.languages.map((l) => <Pill key={l.id}>{l.name}</Pill>)}</div>, full: true },
                { label: "Skills", value: c.skills.length ? <div className="flex flex-wrap gap-1">{c.skills.map((s) => <Pill key={s}>{s}</Pill>)}</div> : "—", full: true },
              ]}
            />
          </Card>
          {internal && (
            <Card title="Project assignments" padded={false}>
              {assignments.length === 0 ? (
                <EmptyState title="Not assigned to any project" />
              ) : (
                <Table head={["Assignment", "Project", "Language · Work type", "External ID", "Status", "Assigned"]}>
                  {assignments.map((a) => (
                    <tr key={a.id}>
                      <Td><Code>{a.code}</Code></Td>
                      <Td><Link href={`/projects/${a.project.id}`} className="font-medium text-slate-900 hover:text-brand-700">{a.project.name}</Link><div className="text-xs text-slate-500">{a.project.code}</div></Td>
                      <Td>{a.language.name}<div className="text-xs text-slate-500">{a.workType.name}</div></Td>
                      <Td><span className="font-mono text-xs">{a.externalCandidateId ?? "—"}</span><div className="text-xs text-slate-500">{a.platform?.name ?? "—"}</div></Td>
                      <Td><StatusBadge status={a.status} /></Td>
                      <Td>{fmtDate(a.assignmentDate)}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Payment details">
            {c.bank ? (
              <DetailList
                items={[
                  { label: "Account holder", value: c.bank.bankAccountName ?? "—", full: true },
                  { label: "Account number", value: c.bank.bankAccountNumber ? <RevealText value={c.bank.bankAccountNumber} masked={`••••${c.bank.bankAccountNumber.slice(-4)}`} label="account number" /> : "—" },
                  { label: "IFSC", value: c.bank.bankIfsc ?? "—" },
                  { label: "Bank", value: c.bank.bankName ?? "—" },
                  { label: "UPI ID", value: c.bank.upiId ?? "—" },
                ]}
              />
            ) : (
              <p className="flex items-center gap-2 text-sm text-slate-500"><Icon name="lock" />Restricted to Admin and Finance.</p>
            )}
          </Card>
          <Card title="Account">
            <DetailList
              items={[
                { label: "Login account", value: c.hasAccount ? "Yes" : "No", full: true },
                { label: "Last sign-in", value: fmtDateTime(c.lastLoginAt), full: true },
                { label: "Approved by", value: c.approvedBy ? `${c.approvedBy} · ${fmtDate(c.approvedAt)}` : "—", full: true },
                { label: "Last updated", value: fmtDateTime(c.updatedAt), full: true },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
