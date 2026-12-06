import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { FilterBar } from "@/components/ui/filter-bar";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Pagination, Table, Td } from "@/components/ui/table";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { flatParams, load } from "@/lib/page";
import { assignableRoles, ROLE_LABELS, ROLES } from "@/lib/rbac";
import { listUsers } from "@/lib/services/users";
import { CreateUserButton, UserRowActions } from "./users-client";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const res = await load(listUsers(actor, params));
  if (res.denied) return <AccessDenied />;
  const data = res.data;
  const roles = assignableRoles(actor.role);
  return (
    <>
      <PageHeader title="Users & roles" subtitle="Every sign-in account. Staff accounts are managed here; candidate and vendor accounts from their own profiles." actions={actor.status === "ACTIVE" && roles.length > 0 && <CreateUserButton roles={roles} />} />
      <Card padded={false}>
        <FilterBar placeholder="Search name or email…" filters={[{ name: "role", label: "Role", options: ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })) }]} />
        {data.items.length === 0 ? (
          <EmptyState title="No users found" />
        ) : (
          <Table head={["User", "Role", "Status", "Last sign-in", ""]}>
            {data.items.map((u) => {
              const manageable = roles.includes(u.role) && u.id !== actor.id && actor.status === "ACTIVE";
              return (
                <tr key={u.id}>
                  <Td><div className="font-medium text-slate-900">{u.name}{u.id === actor.id && <span className="ml-2 text-xs text-slate-400">(you)</span>}</div><div className="text-xs text-slate-500">{u.email}</div></Td>
                  <Td>
                    {ROLE_LABELS[u.role]}
                    {u.candidate && <Link href={`/candidates/${u.candidate.id}`} className="ml-2"><Code>{u.candidate.code}</Code></Link>}
                    {u.vendor && <Link href={`/vendors/${u.vendor.id}`} className="ml-2"><Code>{u.vendor.code}</Code></Link>}
                  </Td>
                  <Td><StatusBadge status={u.status} /></Td>
                  <Td className="text-xs">{fmtDateTime(u.lastLoginAt)}</Td>
                  <Td className="text-right">{manageable && <UserRowActions id={u.id} name={u.name} role={u.role} status={u.status} roles={roles} />}</Td>
                </tr>
              );
            })}
          </Table>
        )}
        <Pagination {...data} basePath="/users" params={params} />
      </Card>
    </>
  );
}
