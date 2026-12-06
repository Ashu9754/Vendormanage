import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { flatParams } from "@/lib/page";
import { can } from "@/lib/rbac";
import { globalSearch } from "@/lib/services/search";
import { WORK_STATUSES } from "@/lib/work/statuses";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const actor = await requirePageActor();
  const params = await flatParams(searchParams);
  const result = await globalSearch(actor, { ...params, limit: "20" });
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const [projects, clients, vendors, languages, workTypes, managers] = internal
    ? await Promise.all([
        prisma.project.findMany({ where: can(actor.role, "project:read_all") ? {} : { managers: { some: { userId: actor.id } } }, select: { id: true, code: true }, orderBy: { code: "asc" } }),
        prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.vendor.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.language.findMany({ orderBy: { name: "asc" } }),
        prisma.workType.findMany({ orderBy: { name: "asc" } }),
        prisma.user.findMany({ where: { role: "PROJECT_MANAGER", status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ])
    : [[], [], [], [], [], []];
  const sel = (name: string, label: string, opts: { id: string; name?: string; code?: string }[]) => (
    <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">{label}</span>
      <select name={name} defaultValue={params[name] ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">Any</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.code ?? o.name}</option>)}</select>
    </label>
  );
  return (
    <>
      <PageHeader title="Search" subtitle="Candidate, vendor, project, assignment, external platform and task IDs, and names. Results only include records you are allowed to see." />
      <Card>
        <form method="get" className="space-y-3">
          <input name="q" defaultValue={params.q ?? ""} autoFocus placeholder="e.g. CAND-0003, VND-0001, TSB-PRJ-0001, ASN-00042, HIN-78291, a task ID or a name" aria-label="Search" className="h-10 w-full rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" />
          {internal && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {sel("projectId", "Project", projects)}
              {sel("clientId", "Client", clients)}
              {sel("vendorId", "Vendor", vendors)}
              {sel("languageId", "Language", languages)}
              {sel("workTypeId", "Work type", workTypes)}
              {sel("managerId", "Project manager", managers)}
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">Work status</span><select name="status" defaultValue={params.status ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">Any</option>{WORK_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ").toLowerCase()}</option>)}</select></label>
              {can(actor.role, "finance:view") && <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">Payment status</span><select name="paymentStatus" defaultValue={params.paymentStatus ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"><option value="">Any</option>{["PENDING", "APPROVED", "PROCESSING", "PARTIALLY_PAID", "PAID", "ON_HOLD", "ADJUSTED", "CANCELLED"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ").toLowerCase()}</option>)}</select></label>}
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">From</span><input type="date" name="from" defaultValue={params.from ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
              <label className="block text-xs"><span className="mb-1 block font-medium text-slate-600">To</span><input type="date" name="to" defaultValue={params.to ?? ""} className="h-9 w-full rounded-[var(--radius-control)] border-0 px-2 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" /></label>
            </div>
          )}
          <div className="flex justify-end gap-2"><Link href="/search" className="inline-flex h-9 items-center px-3 text-sm text-slate-500">Clear</Link><button type="submit" className="h-9 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">Search</button></div>
        </form>
      </Card>
      {result.groups.length === 0 ? (
        (params.q?.length ?? 0) >= 2 || Object.keys(params).length > 1 ? <div className="mt-6"><EmptyState title="No matching records you can access" /></div> : null
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {result.groups.map((g) => (
            <Card key={g.key} title={`${g.label} (${g.items.length}${g.items.length >= 20 ? "+" : ""})`} padded={false}>
              <ul className="divide-y divide-slate-100">
                {g.items.map((i) => (
                  <li key={i.id}><Link href={i.href} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-slate-50"><div className="min-w-0"><div className="truncate font-medium text-slate-900">{i.title}</div><div className="truncate text-xs text-slate-500">{i.subtitle}</div></div>{i.status && <StatusBadge status={i.status} />}</Link></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
