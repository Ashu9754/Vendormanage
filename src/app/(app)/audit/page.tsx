import type { Metadata } from "next";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { ROLE_LABELS } from "@/lib/rbac";
import { listAuditLogs } from "@/lib/services/audit-log";

export const metadata: Metadata = { title: "Audit log" };
const ENTITIES = ["User", "Candidate", "Vendor", "Project", "CandidateAssignment", "client", "platform", "language", "workType"];

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listAuditLogs(actor, { ...params, pageSize: params.pageSize ?? "30" }));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every create, update, status change and sign-in is recorded. Sensitive values are redacted." />
      <Card padded={false}>
        <FilterBar placeholder="Search action or user…" filters={[{ name: "entityType", label: "Entity", options: ENTITIES.map((e) => ({ value: e, label: e })) }]} />
        {data.items.length === 0 ? (
          <EmptyState title="No audit entries" />
        ) : (
          <Table head={["When", "Who", "Action", "Entity", "IP"]}>
            {data.items.map((l) => (
              <tr key={l.id}>
                <Td className="text-xs">{fmtDateTime(l.createdAt)}</Td>
                <Td>{l.actor ? <>{l.actor.name}<div className="text-xs text-slate-500">{ROLE_LABELS[l.actor.role]}</div></> : <span className="text-slate-400">System / anonymous</span>}</Td>
                <Td><Code>{l.action}</Code></Td>
                <Td className="text-xs">{l.entityType}{l.entityId && <div className="font-mono text-[11px] text-slate-400">{l.entityId}</div>}</Td>
                <Td className="font-mono text-xs">{l.ipAddress ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...data} basePath="/audit" params={params} />
      </Card>
    </>
  );
}
