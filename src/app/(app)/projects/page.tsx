import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fmtDate, fmtMoney, humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listProjects } from "@/lib/services/projects";
import { PROJECT_STATUSES } from "@/lib/validation/project";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listProjects(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const clients = internal ? await prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const canCreate = can(actor.role, "project:create") && actor.status === "ACTIVE";
  // The client billing rate is the Super Admin's only; other staff see the vendor rate here.
  const billing = can(actor.role, "billing:view");
  const rateLabel = actor.role === "CANDIDATE" ? "Your rate" : billing ? "Billing rate" : "Vendor rate";
  const rate = (p: (typeof data.items)[number]) => (actor.role === "CANDIDATE" ? p.candidateRate : billing ? p.clientBillingRate : p.vendorRate);

  return (
    <>
      <PageHeader
        title={actor.role === "CANDIDATE" ? "My projects" : "Projects"}
        subtitle={actor.role === "PROJECT_MANAGER" ? "Projects you manage." : actor.role === "VENDOR" ? "Projects your team is assigned to." : actor.role === "CANDIDATE" ? "Projects you're assigned to." : "All client projects."}
        actions={canCreate && <LinkButton href="/projects/new"><Icon name="plus" />New project</LinkButton>}
      />
      <Card padded={false}>
        <FilterBar
          placeholder="Search project name, ID, category or client…"
          filters={[
            { name: "status", label: "Status", options: PROJECT_STATUSES.filter((s) => internal || s !== "DRAFT").map((s) => ({ value: s, label: humanize(s) })) },
            ...(internal ? [{ name: "clientId", label: "Client", options: clients.map((c) => ({ value: c.id, label: c.name })) }] : []),
          ]}
        />
        {data.items.length === 0 ? (
          <EmptyState title={params.q || params.status ? "No projects match your filters" : "No projects yet"} description={canCreate && !params.q ? "Create your first project to start assigning vendors and candidates." : undefined} />
        ) : (
          <Table head={["ID", "Project", "Client", "Languages", "Timeline", rateLabel, ...(internal ? ["Assigned"] : []), "Status"]}>
            {data.items.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50/70">
                <Td><Code>{p.code}</Code></Td>
                <Td>
                  <Link href={`/projects/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700">{p.name}</Link>
                  <div className="text-xs text-slate-500">{p.category}{p.platform ? ` · ${p.platform.name}` : ""}</div>
                </Td>
                <Td>{p.client.name}</Td>
                <Td className="max-w-48 truncate">{p.languages.map((l) => l.name).join(", ")}</Td>
                <Td className="text-xs">{fmtDate(p.startDate)} → {fmtDate(p.endDate)}</Td>
                <Td className="tabular">{fmtMoney(rate(p), p.currency)}</Td>
                {internal && <Td className="tabular">{p.activeAssignments}</Td>}
                <Td><StatusBadge status={p.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/projects" params={params} />
      </Card>
    </>
  );
}
