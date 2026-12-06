"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client/api";
import { fmtDateTime, humanize } from "@/lib/format";
import type { ImportDetail, ValidationSummary } from "@/lib/services/imports";

type FieldMeta = { field: string; label: string; required: boolean | "unlessDefaultProject"; hint: string };
type RowErr = { field: string; message: string };
interface Row {
  id: string;
  rowNumber: number;
  status: string;
  data: Record<string, string>;
  raw: Record<string, string>;
  errors: RowErr[];
  assignment: { id: string; code: string } | null;
  attempts: number;
  editedAt: string | null;
}

const BUSY = ["PROCESSING", "VALIDATING"];

export function ImportDetailView({ initial, projects, fields, canWrite }: { initial: ImportDetail; projects: { id: string; code: string; name: string }[]; fields: FieldMeta[]; canWrite: boolean }) {
  const [imp, setImp] = useState(initial);
  const [rowsVersion, setRowsVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await api<ImportDetail>("GET", `/api/imports/${imp.id}`);
    if (r.ok) {
      setImp(r.data);
      setRowsVersion((v) => v + 1);
    } else setError(r.error.message);
  }, [imp.id]);

  // Live progress while the worker runs.
  useEffect(() => {
    if (!BUSY.includes(imp.status)) return;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [imp.status, refresh]);

  const notStarted = imp.status === "UPLOADED" && !imp.startedAt;

  return (
    <>
      <PageHeader
        back={{ href: "/projects/bulk", label: "Bulk assignment" }}
        title={<span className="flex flex-wrap items-center gap-3">Import <Code>{imp.code}</Code><StatusBadge status={imp.status} /></span>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-slate-700">{imp.fileName}</span>
            <span>{imp.fileType.toUpperCase()} · {(imp.fileSize / 1024).toFixed(1)} KB</span>
            <span>{imp.mode === "UPSERT" ? "Create or update" : "Create new"}</span>
            {imp.project && <span>Default project {imp.project.code}</span>}
            <span>Uploaded by {imp.uploadedBy} · {fmtDateTime(imp.createdAt)}</span>
          </span>
        }
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notStarted ? (
        <MappingStep imp={imp} fields={fields} projects={projects} canWrite={canWrite} onChange={refresh} />
      ) : (
        <div className="space-y-6">
          <ProgressPanel imp={imp} canWrite={canWrite} onChange={refresh} />
          <RowsPanel imp={imp} fields={fields} version={rowsVersion} canWrite={canWrite && !BUSY.includes(imp.status)} onChange={refresh} />
          <RunsCard imp={imp} />
        </div>
      )}
    </>
  );
}

// ─────────────── Step 2: mapping + validation, Step 3: confirm ───────────────

function MappingStep({ imp, fields, projects, canWrite, onChange }: { imp: ImportDetail; fields: FieldMeta[]; projects: { id: string; code: string; name: string }[]; canWrite: boolean; onChange: () => Promise<void> }) {
  const [mapping, setMapping] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.field, imp.columnMapping[f.field as keyof typeof imp.columnMapping] ?? ""])));
  const [mode, setMode] = useState(imp.mode);
  const [projectId, setProjectId] = useState(imp.project?.id ?? "");
  const [sample, setSample] = useState<Row[]>([]);
  const [summary, setSummary] = useState<ValidationSummary | null>(imp.validatedAt ? imp.validationSummary : null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"validate" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: Row[] }>("GET", `/api/imports/${imp.id}/rows?pageSize=3`).then((r) => r.ok && setSample(r.data.items));
  }, [imp.id]);

  const change = (f: string, h: string) => {
    setMapping((m) => ({ ...m, [f]: h }));
    setDirty(true);
  };

  const validate = async () => {
    setBusy("validate");
    setError(null);
    const r = await api<ValidationSummary>("POST", `/api/imports/${imp.id}/validate`, { mapping, mode, projectId: projectId || null });
    setBusy(null);
    if (!r.ok) return setError(r.error.message + (r.error.fieldErrors?.mapping && r.error.fieldErrors.mapping.length > 1 ? ` (+${r.error.fieldErrors.mapping.length - 1} more)` : ""));
    setSummary(r.data);
    setDirty(false);
  };

  const confirm = async () => {
    setBusy("confirm");
    setError(null);
    const r = await api("POST", `/api/imports/${imp.id}/confirm`);
    setBusy(null);
    if (!r.ok) return setError(r.error.message);
    await onChange();
  };

  const showSummary = summary && !dirty;
  const actionable = summary ? summary.willCreate + summary.willUpdate : 0;

  return (
    <div className="space-y-6">
      <Card title="Step 2 — Map columns" actions={<span className="text-xs text-slate-500">{imp.totals.total.toLocaleString()} data rows · {imp.headers.length} columns detected</span>}>
        <p className="mb-4 text-sm text-slate-600">Columns were matched automatically by name. Check each field and adjust if needed.</p>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500">
                <th className="py-2 pr-4">Field</th>
                <th className="py-2 pr-4">File column</th>
                <th className="py-2">Sample values</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fields.map((f) => {
                const req = f.required === true || (f.required === "unlessDefaultProject" && !projectId);
                const h = mapping[f.field];
                return (
                  <tr key={f.field}>
                    <td className="py-2.5 pr-4 align-top">
                      <div className="font-medium text-slate-800">{f.label}{req && <span className="text-red-500"> *</span>}</div>
                      <div className="max-w-xs text-xs text-slate-500">{f.hint}</div>
                    </td>
                    <td className="py-2.5 pr-4 align-top">
                      <select aria-label={`Column for ${f.label}`} value={h} disabled={!canWrite} onChange={(e) => change(f.field, e.target.value)} className={`h-9 w-56 rounded-md border-0 bg-white pl-3 pr-8 text-sm ring-1 ring-inset ${req && !h ? "ring-red-300" : "ring-slate-300"} focus:ring-2 focus:ring-brand-500`}>
                        <option value="">— Not mapped —</option>
                        {imp.headers.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    </td>
                    <td className="py-2.5 align-top font-mono text-xs text-slate-600">{h ? sample.map((s) => s.raw[h] || "∅").join(" · ") : <span className="text-slate-300">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
          <Field label="Default project" hint="Applied to rows with an empty Project ID.">
            <Select value={projectId} disabled={!canWrite} onChange={(e) => { setProjectId(e.target.value); setDirty(true); }}>
              <option value="">Per row (from the file)</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </Select>
          </Field>
          <Field label="Operation">
            <Select value={mode} disabled={!canWrite} onChange={(e) => { setMode(e.target.value as "CREATE" | "UPSERT"); setDirty(true); }}>
              <option value="CREATE">Create new assignments (skip existing as duplicates)</option>
              <option value="UPSERT">Create or update existing assignments</option>
            </Select>
          </Field>
        </div>
        {error && <div className="mt-4"><Alert>{error}</Alert></div>}
        {canWrite && (
          <div className="mt-5 flex justify-end">
            <Button onClick={validate} loading={busy === "validate"} variant={showSummary ? "secondary" : "primary"}>{showSummary ? "Re-validate" : "Validate file"}</Button>
          </div>
        )}
      </Card>

      {showSummary && summary && (
        <Card title="Step 3 — Review & confirm">
          <div className="grid gap-3 sm:grid-cols-5">
            <Stat label="Rows" value={summary.total} />
            <Stat label="Will be created" value={summary.willCreate} tone="green" />
            <Stat label={mode === "UPSERT" ? "Will be updated / unchanged" : "Will be updated"} value={summary.willUpdate} tone="sky" />
            <Stat label="Duplicates (skipped)" value={summary.duplicates} tone="slate" />
            <Stat label="Invalid (will fail)" value={summary.invalid} tone={summary.invalid ? "red" : undefined} />
          </div>
          {summary.invalid > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-slate-600">Problems by column:</span>
              {Object.entries(summary.errorsByField).map(([f, n]) => (
                <span key={f} className="rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700 ring-1 ring-red-200">{fields.find((x) => x.field === f)?.label ?? humanize(f)}: {n}</span>
              ))}
            </div>
          )}
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-800">Preview (first {summary.preview.length} rows)</h3>
          <div className="rounded-lg ring-1 ring-slate-200">
            <Table head={["Row", "Project", "Candidate", "Language", "Work type", "External ID", "Result"]}>
              {summary.preview.map((p) => (
                <tr key={p.rowNumber} className={p.outcome === "invalid" ? "bg-red-50/40" : ""}>
                  <Td className="tabular text-xs">{p.rowNumber}</Td>
                  <Td className="text-xs">{p.data.projectCode || imp.project?.code || "—"}</Td>
                  <Td className="text-xs">{p.data.candidateCode || "—"}</Td>
                  <Td className="text-xs">{p.data.language || "—"}</Td>
                  <Td className="text-xs">{p.data.workType || "—"}</Td>
                  <Td className="font-mono text-xs">{p.data.externalCandidateId || "—"}</Td>
                  <Td className="whitespace-normal">
                    <OutcomeBadge outcome={p.outcome} />
                    {p.errors.map((e, i) => <div key={i} className="mt-1 max-w-md text-xs text-red-700">{e.message}</div>)}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
          {summary.issues.length > 0 && (
            <details className="mt-4 rounded-lg bg-red-50/50 p-3 ring-1 ring-red-100">
              <summary className="cursor-pointer text-sm font-medium text-red-800">All invalid rows ({summary.invalid}{summary.invalid > summary.issues.length ? `, first ${summary.issues.length} shown` : ""})</summary>
              <ul className="mt-3 max-h-80 space-y-1.5 overflow-y-auto text-xs">
                {summary.issues.map((i) => (
                  <li key={i.rowNumber}><span className="font-mono font-semibold">Row {i.rowNumber}:</span> {i.errors.map((e) => e.message).join("; ")}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="max-w-xl text-xs text-slate-500">
              Each row is saved independently: valid rows are imported even if others fail. Failed rows can be corrected and retried afterwards without duplicating anything.
            </p>
            {canWrite && (
              <Button onClick={confirm} loading={busy === "confirm"} disabled={summary.total === 0}>
                Confirm import{actionable ? ` (${actionable.toLocaleString()} valid row${actionable === 1 ? "" : "s"})` : ""}
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "green" | "sky" | "slate" | "red" | "amber" }) {
  const c = { green: "text-emerald-700", sky: "text-sky-700", slate: "text-slate-500", red: "text-red-600", amber: "text-amber-700" }[tone ?? "slate"] ?? "";
  return (
    <div className="rounded-lg bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`tabular mt-1 text-xl font-semibold ${tone ? c : "text-slate-900"}`}>{value.toLocaleString()}</div>
    </div>
  );
}

function OutcomeBadge({ outcome }: { outcome: string }) {
  const style: Record<string, string> = {
    create: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    update: "bg-sky-50 text-sky-700 ring-sky-600/20",
    duplicate: "bg-slate-100 text-slate-600 ring-slate-500/20",
    invalid: "bg-red-50 text-red-700 ring-red-600/20",
  };
  const label: Record<string, string> = { create: "Will create", update: "Will update", duplicate: "Duplicate — skip", invalid: "Invalid — will fail" };
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${style[outcome]}`}>{label[outcome]}</span>;
}

// ─────────────── Progress & results ───────────────

function ProgressPanel({ imp, canWrite, onChange }: { imp: ImportDetail; canWrite: boolean; onChange: () => Promise<void> }) {
  const t = imp.totals;
  const pct = t.total ? Math.round((t.processed / t.total) * 100) : 0;
  const busy = BUSY.includes(imp.status);
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (name: string, url: string, body?: unknown) => {
    setActing(name);
    setError(null);
    const r = await api("POST", url, body);
    setActing(null);
    if (!r.ok) return setError(r.error.message);
    await onChange();
  };
  return (
    <Card title={busy ? "Processing" : "Results"}>
      <div className="mb-2 flex items-baseline justify-between text-sm">
        <span className="text-slate-600">{busy ? <span className="inline-flex items-center gap-2"><span className="size-3.5 animate-spin rounded-full border-2 border-brand-500 border-r-transparent" />Processing rows in the background…</span> : imp.finishedAt ? `Finished ${fmtDateTime(imp.finishedAt)}` : ""}</span>
        <span className="tabular font-medium text-slate-900">{t.processed.toLocaleString()} / {t.total.toLocaleString()} rows ({pct}%)</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="flex h-full">
          <div className="bg-emerald-500 transition-all" style={{ width: `${t.total ? (t.success / t.total) * 100 : 0}%` }} />
          <div className="bg-sky-500 transition-all" style={{ width: `${t.total ? (t.updated / t.total) * 100 : 0}%` }} />
          <div className="bg-slate-400 transition-all" style={{ width: `${t.total ? (t.duplicate / t.total) * 100 : 0}%` }} />
          <div className="bg-red-500 transition-all" style={{ width: `${t.total ? (t.failed / t.total) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-5">
        <Stat label="Created" value={t.success} tone="green" />
        <Stat label="Updated" value={t.updated} tone="sky" />
        <Stat label="Duplicates (skipped)" value={t.duplicate} tone="slate" />
        <Stat label="Failed" value={t.failed} tone={t.failed ? "red" : undefined} />
        <Stat label="Pending" value={t.pending} tone={t.pending ? "amber" : undefined} />
      </div>
      {imp.lastError && <div className="mt-4"><Alert tone="warning" title="Processing was interrupted">{imp.lastError}</Alert></div>}
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        <a href={`/api/imports/${imp.id}/report?status=FAILED&format=csv`} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium ring-1 ring-inset ${t.failed ? "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50" : "pointer-events-none text-slate-300 ring-slate-200"}`} aria-disabled={!t.failed}><Icon name="download" className="size-3.5" />Error report (CSV)</a>
        <a href={`/api/imports/${imp.id}/report?status=FAILED&format=xlsx`} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium ring-1 ring-inset ${t.failed ? "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50" : "pointer-events-none text-slate-300 ring-slate-200"}`} aria-disabled={!t.failed}><Icon name="download" className="size-3.5" />Failed records (XLSX)</a>
        <a href={`/api/imports/${imp.id}/report?status=ALL&format=csv`} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-transparent px-3 text-xs font-medium text-pearl ring-1 ring-inset ring-pearl/30 hover:ring-pearl/60 hover:bg-pearl/5"><Icon name="download" className="size-3.5" />All results (CSV)</a>
        <div className="flex-1" />
        {canWrite && imp.canResume && (
          <Button size="sm" variant="secondary" loading={acting === "resume"} onClick={() => act("resume", `/api/imports/${imp.id}/resume`)}><Icon name="refresh" className="size-3.5" />Resume processing</Button>
        )}
        {canWrite && !busy && t.failed > 0 && (
          <Button size="sm" loading={acting === "retry"} onClick={() => window.confirm(`Retry all ${t.failed} failed rows? Successful rows are not touched.`) && act("retry", `/api/imports/${imp.id}/retry`, {})}><Icon name="refresh" className="size-3.5" />Retry all failed ({t.failed})</Button>
        )}
      </div>
    </Card>
  );
}

function RunsCard({ imp }: { imp: ImportDetail }) {
  if (!imp.runs.length) return null;
  return (
    <Card title="Processing & retry history" padded={false}>
      <Table head={["#", "Type", "Started by", "Queued", "Finished", "Rows", "Created", "Updated", "Duplicates", "Failed", "Status"]}>
        {imp.runs.map((r, i) => (
          <tr key={r.id}>
            <Td className="tabular text-xs">{i + 1}</Td>
            <Td>{humanize(r.kind)}</Td>
            <Td>{r.triggeredBy}</Td>
            <Td className="text-xs">{fmtDateTime(r.queuedAt)}</Td>
            <Td className="text-xs">{fmtDateTime(r.finishedAt)}</Td>
            <Td className="tabular">{r.rowCount}</Td>
            <Td className="tabular text-emerald-700">{r.successCount}</Td>
            <Td className="tabular text-sky-700">{r.updatedCount}</Td>
            <Td className="tabular text-slate-500">{r.duplicateCount}</Td>
            <Td className={`tabular ${r.failedCount ? "text-red-600" : ""}`}>{r.failedCount}</Td>
            <Td><StatusBadge status={r.status} />{r.error && <div className="mt-1 max-w-xs whitespace-normal text-xs text-red-600">{r.error}</div>}</Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

// ─────────────── Rows: filter, edit failed, retry selected ───────────────

const TABS = [
  { key: "", label: "All" },
  { key: "FAILED", label: "Failed" },
  { key: "SUCCESS", label: "Created" },
  { key: "UPDATED", label: "Updated" },
  { key: "DUPLICATE", label: "Duplicates" },
  { key: "PENDING", label: "Pending" },
];

function RowsPanel({ imp, fields, version, canWrite, onChange }: { imp: ImportDetail; fields: FieldMeta[]; version: number; canWrite: boolean; onChange: () => Promise<void> }) {
  const [status, setStatus] = useState(imp.totals.failed ? "FAILED" : "");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ items: Row[]; total: number; pageCount: number } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const sp = new URLSearchParams({ page: String(page), pageSize: "50", ...(status ? { status } : {}), ...(q ? { q } : {}) });
      const r = await api<{ items: Row[]; total: number; pageCount: number }>("GET", `/api/imports/${imp.id}/rows?${sp}`);
      if (cancelled) return;
      if (r.ok) setData(r.data);
      else setError(r.error.message);
    }, q ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [imp.id, status, page, q, version]);

  const failedOnPage = useMemo(() => data?.items.filter((r) => r.status === "FAILED") ?? [], [data]);
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const retrySelected = async () => {
    setRetrying(true);
    setError(null);
    const r = await api("POST", `/api/imports/${imp.id}/retry`, { rowIds: [...selected] });
    setRetrying(false);
    if (!r.ok) return setError(r.error.message);
    setSelected(new Set());
    await onChange();
  };

  const counts: Record<string, number> = { "": imp.totals.total, FAILED: imp.totals.failed, SUCCESS: imp.totals.success, UPDATED: imp.totals.updated, DUPLICATE: imp.totals.duplicate, PENDING: imp.totals.pending };

  return (
    <Card title="Rows" padded={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => { setStatus(t.key); setPage(1); setSelected(new Set()); }} className={`rounded-md px-2.5 py-1 text-xs font-medium ${status === t.key ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500 hover:text-slate-800"}`}>
              {t.label} <span className="tabular text-slate-400">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search values…" aria-label="Search rows" className="h-8 min-w-48 flex-1 rounded-[var(--radius-control)] border-0 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none" />
        {canWrite && selected.size > 0 && (
          <Button size="sm" onClick={retrySelected} loading={retrying}><Icon name="refresh" className="size-3.5" />Retry selected ({selected.size})</Button>
        )}
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <p className="p-6 text-sm text-slate-500">Loading rows…</p>
      ) : data.items.length === 0 ? (
        <EmptyState title="No rows in this view" />
      ) : (
        <Table
          head={[
            canWrite && failedOnPage.length ? (
              <input key="all" type="checkbox" aria-label="Select all failed rows on this page" checked={failedOnPage.every((r) => selected.has(r.id))} onChange={(e) => setSelected((s) => { const n = new Set(s); failedOnPage.forEach((r) => (e.target.checked ? n.add(r.id) : n.delete(r.id))); return n; })} />
            ) : "",
            "Row", "Project", "Candidate", "Language", "Work type", "External ID", "Result", "",
          ]}
        >
          {data.items.map((r) => (
            <RowLine key={r.id} row={r} imp={imp} fields={fields} canWrite={canWrite} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} editing={editing === r.id} onEdit={() => setEditing(editing === r.id ? null : r.id)}
              onSaved={(u) => setData((d) => d && { ...d, items: d.items.map((x) => (x.id === u.id ? { ...x, ...u } : x)) })} />
          ))}
        </Table>
      )}
      {data && data.pageCount > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          <span className="tabular">{data.total.toLocaleString()} rows</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
            <span className="tabular">Page {page} / {data.pageCount}</span>
            <Button size="sm" variant="secondary" disabled={page >= data.pageCount} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function RowLine({ row, imp, fields, canWrite, selected, onToggle, editing, onEdit, onSaved }: { row: Row; imp: ImportDetail; fields: FieldMeta[]; canWrite: boolean; selected: boolean; onToggle: () => void; editing: boolean; onEdit: () => void; onSaved: (r: Partial<Row> & { id: string }) => void }) {
  const failed = row.status === "FAILED";
  const d = row.data;
  return (
    <>
      <tr className={failed ? "bg-red-50/30" : ""}>
        <Td>{canWrite && failed && <input type="checkbox" aria-label={`Select row ${row.rowNumber}`} checked={selected} onChange={onToggle} />}</Td>
        <Td className="tabular text-xs">{row.rowNumber}</Td>
        <Td className="text-xs">{d.projectCode || imp.project?.code || "—"}</Td>
        <Td className="text-xs">{d.candidateCode || "—"}</Td>
        <Td className="text-xs">{d.language || "—"}</Td>
        <Td className="text-xs">{d.workType || "—"}</Td>
        <Td className="font-mono text-xs">{d.externalCandidateId || "—"}</Td>
        <Td className="whitespace-normal">
          <StatusBadge status={row.status} />
          {row.assignment && <span className="ml-2"><Code>{row.assignment.code}</Code></span>}
          {row.errors.map((e, i) => <div key={i} className={`mt-1 max-w-lg text-xs ${failed ? "text-red-700" : "text-slate-500"}`}>{e.message}</div>)}
          {failed && row.editedAt && row.errors.length === 0 && <div className="mt-1 text-xs font-medium text-emerald-700">Corrected — ready to retry</div>}
        </Td>
        <Td className="text-right">{canWrite && failed && <Button size="sm" variant="ghost" onClick={onEdit}><Icon name="edit" className="size-3.5" />{editing ? "Close" : "Edit"}</Button>}</Td>
      </tr>
      {editing && (
        <tr>
          <td colSpan={9} className="bg-slate-50 px-4 py-4">
            <RowEditor row={row} imp={imp} fields={fields} onSaved={onSaved} />
          </td>
        </tr>
      )}
    </>
  );
}

function RowEditor({ row, imp, fields, onSaved }: { row: Row; imp: ImportDetail; fields: FieldMeta[]; onSaved: (r: Partial<Row> & { id: string }) => void }) {
  const [v, setV] = useState<Record<string, string>>(() => ({ ...row.data }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ readyToRetry: boolean; errors: RowErr[] } | null>(null);
  const errFor = (f: string) => (result?.errors ?? row.errors).filter((e) => e.field === f).map((e) => e.message);
  const save = async () => {
    setBusy(true);
    setError(null);
    const r = await api<{ id: string; data: Record<string, string>; errors: RowErr[]; readyToRetry: boolean }>("PATCH", `/api/imports/${imp.id}/rows/${row.id}`, { data: v });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setResult({ readyToRetry: r.data.readyToRetry, errors: r.data.errors });
    onSaved({ id: row.id, data: r.data.data, errors: r.data.errors, editedAt: new Date().toISOString() });
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {fields.map((f) => (
          <Field key={f.field} label={f.label} error={errFor(f.field)}>
            <Input value={v[f.field] ?? ""} onChange={(e) => setV((s) => ({ ...s, [f.field]: e.target.value }))} invalid={errFor(f.field).length > 0} placeholder={f.field === "projectCode" && imp.project ? imp.project.code : undefined} />
          </Field>
        ))}
      </div>
      {errFor("row").map((m, i) => <Alert key={i}>{m}</Alert>)}
      {error && <Alert>{error}</Alert>}
      {result?.readyToRetry && <Alert tone="success">Row passes validation. Select it and click &ldquo;Retry selected&rdquo; (duplicate and external-ID checks run again at retry time).</Alert>}
      <div className="flex justify-end">
        <Button size="sm" onClick={save} loading={busy}>Save & re-validate</Button>
      </div>
    </div>
  );
}
