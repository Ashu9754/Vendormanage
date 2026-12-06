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
import { humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listVendors } from "@/lib/services/vendors";

export const metadata: Metadata = { title: "Vendors" };

export default async function VendorsPage({ searchParams }: PageProps<"/vendors">) {
  const actor = await requirePageActor();
  if (!can(actor.role, "vendor:read_all")) return <AccessDenied />;
  const params = await flatParams(searchParams);
  const res = await load(listVendors(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  const canCreate = can(actor.role, "vendor:create") && actor.status === "ACTIVE";
  return (
    <>
      <PageHeader title="Vendor partners" subtitle="Approve, manage and review vendor partners and their teams." actions={canCreate && <LinkButton href="/vendors/new"><Icon name="plus" />Add vendor</LinkButton>} />
      <Card padded={false}>
        <FilterBar
          placeholder="Search name, ID, email, contact or GSTIN…"
          filters={[{ name: "status", label: "Status", options: ["PENDING_APPROVAL", "ACTIVE", "INACTIVE", "SUSPENDED", "REJECTED"].map((s) => ({ value: s, label: humanize(s) })) }]}
        />
        {data.items.length === 0 ? (
          <EmptyState title={params.q || params.status ? "No vendors match your filters" : "No vendors yet"} />
        ) : (
          <Table head={["ID", "Vendor", "Contact", "GSTIN", "Team", "Open projects", "Status"]}>
            {data.items.map((v) => (
              <tr key={v.id} className="hover:bg-slate-50/70">
                <Td><Code>{v.code}</Code></Td>
                <Td><Link href={`/vendors/${v.id}`} className="font-medium text-slate-900 hover:text-brand-700">{v.name}</Link><div className="text-xs text-slate-500">{v.email}</div></Td>
                <Td>{v.contactPerson}<div className="text-xs text-slate-500">{v.mobile}</div></Td>
                <Td className="font-mono text-xs">{v.gstin ?? "—"}</Td>
                <Td className="tabular">{v.teamSize}</Td>
                <Td className="tabular">{v.activeProjects}</Td>
                <Td><StatusBadge status={v.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/vendors" params={params} />
      </Card>
    </>
  );
}
