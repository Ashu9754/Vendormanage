import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { Pill, StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { humanize } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { listCandidates } from "@/lib/services/candidates";
import { vendorOptions } from "@/lib/services/vendors";

export const metadata: Metadata = { title: "Candidates" };
const STATUSES = ["PENDING_APPROVAL", "ACTIVE", "INACTIVE", "RESTRICTED", "REJECTED"];

export default async function CandidatesPage({ searchParams }: PageProps<"/candidates">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listCandidates(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  const isVendor = actor.role === "VENDOR";
  const [languages, vendors] = await Promise.all([
    prisma.language.findMany({ orderBy: { name: "asc" } }),
    isVendor ? Promise.resolve([]) : vendorOptions({ includePending: true }),
  ]);
  const canCreate = can(actor.role, "candidate:create") && actor.status === "ACTIVE";

  return (
    <>
      <PageHeader
        title={isVendor ? "My team" : "Candidates"}
        subtitle={isVendor ? "Candidates registered under your vendor account." : "Search, review and manage candidate profiles."}
        actions={canCreate && <LinkButton href="/candidates/new"><Icon name="plus" />{isVendor ? "Add team member" : "Add candidate"}</LinkButton>}
      />
      <Card padded={false}>
        <FilterBar
          placeholder="Search name, email, ID, mobile, city or skill…"
          filters={[
            { name: "status", label: "Status", options: STATUSES.map((s) => ({ value: s, label: humanize(s) })) },
            { name: "languageId", label: "Language", options: languages.map((l) => ({ value: l.id, label: l.name })) },
            ...(isVendor ? [] : [{ name: "vendorId", label: "Vendor", options: vendors.map((v) => ({ value: v.id, label: v.name })) }]),
          ]}
        />
        {data.items.length === 0 ? (
          <EmptyState
            title={params.q || params.status ? "No candidates match your filters" : "No candidates yet"}
            description={params.q || params.status ? "Try a different search or clear the filters." : canCreate ? "Add the first candidate to get started." : undefined}
          />
        ) : (
          <Table head={["ID", "Candidate", "Location", "Languages", "Experience", ...(isVendor ? [] : ["Vendor"]), "Status"]}>
            {data.items.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/70">
                <Td><Code>{c.code}</Code></Td>
                <Td>
                  <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700">{c.fullName}</Link>
                  <div className="text-xs text-slate-500">{c.email}</div>
                </Td>
                <Td>{c.city}, {c.state}</Td>
                <Td><div className="flex max-w-56 flex-wrap gap-1">{c.languages.slice(0, 3).map((l) => <Pill key={l.id}>{l.name}</Pill>)}{c.languages.length > 3 && <Pill>+{c.languages.length - 3}</Pill>}</div></Td>
                <Td className="tabular">{c.experienceYears} yrs</Td>
                {!isVendor && <Td>{c.vendor ? c.vendor.name : <span className="text-slate-400">Direct</span>}</Td>}
                <Td><StatusBadge status={c.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/candidates" params={params} />
      </Card>
    </>
  );
}
