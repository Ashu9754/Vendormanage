"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card } from "@/components/ui/layout";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client/api";
import { humanize, plural } from "@/lib/format";

type T = { id: string; name: string; reportType: string | null; clientId: string | null; platformId: string | null; client: string | null; platform: string | null; mapping: Record<string, string | null>; uses: number; createdBy: string };
type Opt = { id: string; name: string };
const TYPES = ["INITIAL_WORK", "QC", "REWORK", "FINAL_APPROVAL", "PAYMENT", "FINAL_SETTLEMENT"];

export function TemplatesClient({ templates, fields, clients, platforms, canWrite }: { templates: T[]; fields: { field: string; label: string }[]; clients: Opt[]; platforms: Opt[]; canWrite: boolean }) {
  const [editing, setEditing] = useState<T | "new" | null>(null);
  return (
    <div className="space-y-6">
      {canWrite && !editing && <Button onClick={() => setEditing("new")}><Icon name="plus" />New template</Button>}
      {editing && <Editor key={editing === "new" ? "new" : editing.id} t={editing === "new" ? null : editing} fields={fields} clients={clients} platforms={platforms} onDone={() => setEditing(null)} />}
      <Card padded={false} title={`Templates (${templates.length})`}>
        {templates.length === 0 ? (
          <EmptyState title="No templates yet" description="Save one from the mapping step of any report, or create one here." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {templates.map((t) => (
              <li key={t.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{t.name}</div>
                    <div className="text-xs text-slate-500">{[t.client, t.platform, t.reportType ? humanize(t.reportType) : null].filter(Boolean).join(" · ") || "Any client"} · used by {plural(t.uses, "report")} · by {t.createdBy}</div>
                  </div>
                  {canWrite && <Button size="sm" variant="secondary" onClick={() => setEditing(t)}><Icon name="edit" className="size-3.5" />Edit</Button>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  {fields.filter((f) => t.mapping[f.field]).map((f) => (
                    <span key={f.field} className="rounded bg-slate-100 px-2 py-0.5"><span className="font-mono">{t.mapping[f.field]}</span> → {f.label}</span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Editor({ t, fields, clients, platforms, onDone }: { t: T | null; fields: { field: string; label: string }[]; clients: Opt[]; platforms: Opt[]; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(t?.name ?? "");
  const [meta, setMeta] = useState({ clientId: t?.clientId ?? "", platformId: t?.platformId ?? "", reportType: t?.reportType ?? "" });
  const [mapping, setMapping] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.field, t?.mapping[f.field] ?? ""])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    const body = { name, clientId: meta.clientId || null, platformId: meta.platformId || null, reportType: meta.reportType || null, mapping: Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v.trim() || null])) };
    const r = t ? await api("PATCH", `/api/report-templates/${t.id}`, body) : await api("POST", "/api/report-templates", body);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    onDone();
    router.refresh();
  };
  const remove = async () => {
    if (!t || !window.confirm(`Delete template "${t.name}"? Reports already imported keep their own mapping.`)) return;
    const r = await api("DELETE", `/api/report-templates/${t.id}`);
    if (!r.ok) return setError(r.error.message);
    onDone();
    router.refresh();
  };
  return (
    <Card title={t ? `Edit "${t.name}"` : "New template"}>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Client"><Select value={meta.clientId} onChange={(e) => setMeta({ ...meta, clientId: e.target.value })}><option value="">Any</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Platform"><Select value={meta.platformId} onChange={(e) => setMeta({ ...meta, platformId: e.target.value })}><option value="">Any</option>{platforms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Report type"><Select value={meta.reportType} onChange={(e) => setMeta({ ...meta, reportType: e.target.value })}><option value="">Any</option>{TYPES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</Select></Field>
      </div>
      <p className="mb-2 mt-5 text-sm font-semibold text-slate-800">Client column name for each field</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((f) => <Field key={f.field} label={f.label}><Input value={mapping[f.field]} onChange={(e) => setMapping({ ...mapping, [f.field]: e.target.value })} placeholder="Column header" /></Field>)}
      </div>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <div className="mt-5 flex justify-between">
        <div>{t && <Button variant="ghost" onClick={remove}><Icon name="trash" className="size-3.5" />Delete</Button>}</div>
        <div className="flex gap-2"><Button variant="secondary" onClick={onDone}>Cancel</Button><Button onClick={save} loading={busy}>Save template</Button></div>
      </div>
    </Card>
  );
}
