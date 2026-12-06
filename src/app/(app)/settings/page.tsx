import type { Metadata } from "next";
import { StatusBadge } from "@/components/ui/badge";
import { AccessDenied, EmptyState } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { referenceData } from "@/lib/services/reference";
import { AddReference, ToggleActive } from "./reference-client";

export const metadata: Metadata = { title: "Master data" };

export default async function SettingsPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "reference:manage")) return <AccessDenied />;
  const d = await referenceData();
  const editable = actor.status === "ACTIVE";
  const list = (rows: { id: string; name: string; isActive?: boolean; sub?: string | null }[], kind?: "client" | "platform") =>
    rows.length === 0 ? (
      <EmptyState title="Nothing here yet" />
    ) : (
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
            <span>
              {r.name}
              {r.sub && <span className="ml-2 font-mono text-xs text-slate-400">{r.sub}</span>}
            </span>
            {kind && (
              <span className="flex items-center gap-3">
                {!r.isActive && <StatusBadge status="INACTIVE" />}
                {editable && <ToggleActive kind={kind} id={r.id} isActive={!!r.isActive} />}
              </span>
            )}
          </li>
        ))}
      </ul>
    );
  return (
    <>
      <PageHeader title="Master data" subtitle="Clients, external platforms, languages and work types used across projects and profiles." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Clients" padded={false}>
          {editable && <AddReference kind="client" extra={{ name: "contactEmail", placeholder: "Contact email" }} />}
          {list(d.clients.map((c) => ({ ...c, sub: c.contactEmail })), "client")}
        </Card>
        <Card title="External platforms" padded={false}>
          {editable && <AddReference kind="platform" extra={{ name: "website", placeholder: "Website" }} />}
          {list(d.platforms.map((p) => ({ ...p, sub: p.website })), "platform")}
        </Card>
        <Card title="Languages" padded={false}>
          {editable && <AddReference kind="language" extra={{ name: "code", placeholder: "ISO code" }} />}
          {list(d.languages.map((l) => ({ ...l, sub: l.code })))}
        </Card>
        <Card title="Work types" padded={false}>
          {editable && <AddReference kind="workType" />}
          {list(d.workTypes)}
        </Card>
      </div>
    </>
  );
}
