import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm";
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
import { getVendor } from "@/lib/services/vendors";
import { AddTeamMember, VendorActions } from "./vendor-actions";

export const metadata: Metadata = { title: "Vendor" };

export default async function VendorPage({ params }: PageProps<"/vendors/[id]">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const res = await load(getVendor(actor, id));
  if (res.denied) return <AccessDenied />;
  const v = res.data;
  const self = actor.vendorId === id;
  const admin = can(actor.role, "vendor:update") && actor.status === "ACTIVE";
  const [team, projects] = await Promise.all([
    prisma.candidate.findMany({ where: { vendorId: id, deletedAt: null }, select: { id: true, code: true, fullName: true, city: true, status: true }, orderBy: { fullName: "asc" } }),
    prisma.vendorAssignment.findMany({ where: { vendorId: id }, include: { project: { select: { id: true, code: true, name: true, status: true } } }, orderBy: { assignedAt: "desc" } }),
  ]);

  return (
    <>
      <PageHeader
        back={self ? undefined : { href: "/vendors", label: "Vendors" }}
        title={<span className="flex flex-wrap items-center gap-3">{v.name}<StatusBadge status={v.status} /></span>}
        subtitle={<span className="flex items-center gap-2"><Code>{v.code}</Code> Since {fmtDate(v.createdAt)}</span>}
        actions={
          <>
            {admin && can(actor.role, "vendor:approve") && <VendorActions id={v.id} status={v.status} name={v.name} />}
            {(admin || (self && actor.status === "ACTIVE")) && <LinkButton size="sm" href={`/vendors/${v.id}/edit`}><Icon name="edit" className="size-3.5" />Edit</LinkButton>}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Company details">
            <DetailList
              items={[
                { label: "Contact person", value: v.contactPerson },
                { label: "Email", value: v.email },
                { label: "Mobile", value: v.mobile },
                { label: "GSTIN", value: v.gstin ? <span className="font-mono">{v.gstin}</span> : "Not provided" },
                { label: "Address", value: v.address, full: true },
              ]}
            />
          </Card>
          <Card title={`Team members (${team.length})`} padded={false} actions={self && actor.status === "ACTIVE" ? <LinkButton size="sm" href="/candidates/new"><Icon name="plus" className="size-3.5" />Add team member</LinkButton> : undefined}>
            {admin && <AddTeamMember vendorId={v.id} />}
            {team.length === 0 ? (
              <EmptyState title="No team members yet" />
            ) : (
              <Table head={["ID", "Name", "City", "Status", ...(admin ? [""] : [])]}>
                {team.map((c) => (
                  <tr key={c.id}>
                    <Td><Code>{c.code}</Code></Td>
                    <Td><Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700">{c.fullName}</Link></Td>
                    <Td>{c.city}</Td>
                    <Td><StatusBadge status={c.status} /></Td>
                    {admin && (
                      <Td className="text-right">
                        <ConfirmAction label="Unlink" variant="ghost" url={`/api/vendors/${v.id}/team`} body={{ candidateId: c.id, action: "remove" }} title={`Remove ${c.fullName} from ${v.name}?`} description="The candidate will become a direct TSB candidate." confirmLabel="Remove" confirmVariant="danger" />
                      </Td>
                    )}
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Project assignments" padded={false}>
            {projects.length === 0 ? (
              <EmptyState title="Not assigned to any project" />
            ) : (
              <Table head={["Project", "Project status", "Assignment", "Since"]}>
                {projects.map((a) => (
                  <tr key={a.id}>
                    <Td><Link href={`/projects/${a.project.id}`} className="font-medium text-slate-900 hover:text-brand-700">{a.project.name}</Link><div className="text-xs text-slate-500">{a.project.code}</div></Td>
                    <Td><StatusBadge status={a.project.status} /></Td>
                    <Td><StatusBadge status={a.status} /></Td>
                    <Td>{fmtDate(a.assignedAt)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Bank details">
            {v.bank ? (
              <DetailList
                items={[
                  { label: "Account holder", value: v.bank.bankAccountName ?? "—", full: true },
                  { label: "Account number", value: v.bank.bankAccountNumber ? <RevealText value={v.bank.bankAccountNumber} masked={`••••${v.bank.bankAccountNumber.slice(-4)}`} label="account number" /> : "—", full: true },
                  { label: "IFSC", value: v.bank.bankIfsc ?? "—" },
                  { label: "Bank", value: v.bank.bankName ?? "—" },
                ]}
              />
            ) : (
              <p className="flex items-center gap-2 text-sm text-slate-500"><Icon name="lock" />Restricted to Admin and Finance.</p>
            )}
          </Card>
          <Card title="Account">
            <DetailList
              items={[
                { label: "Last sign-in", value: fmtDateTime(v.lastLoginAt), full: true },
                { label: "Approved by", value: v.approvedBy ? `${v.approvedBy} · ${fmtDate(v.approvedAt)}` : "—", full: true },
                { label: "Last updated", value: fmtDateTime(v.updatedAt), full: true },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
