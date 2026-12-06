"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Card, Code, PageHeader } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client/api";
import { fmtDate, fmtDateTime, fmtMoney, humanize, isoDate, plural } from "@/lib/format";
import type { ReportDetail, ReportValidationSummary } from "@/lib/services/reports";

type FieldMeta = { field: string; label: string; required: boolean | "unlessDefault"; hint: string };
type Err = { field: string; message: string };
interface Row {
  id: string;
  rowNumber: number;
  status: string;
  data: Record<string, string>;
  raw: Record<string, string>;
  errors: Err[];
  workRecord: { id: string; code: string } | null;
  editedAt: string | null;
}
const BUSY = ["PROCESSING", "VALIDATING"];
const OUTCOME: Record<string, [string, string]> = {
  create: ["Will create", "bg-emerald-50 text-emerald-700 ring-emerald-600/20"],
  update: ["Will update", "bg-sky-50 text-sky-700 ring-sky-600/20"],
  duplicate: ["Unchanged", "bg-slate-100 text-slate-600 ring-slate-500/20"],
  unmapped: ["Unmapped ID", "bg-amber-100 text-amber-900 ring-amber-600/30"],
  invalid: ["Invalid", "bg-red-50 text-red-700 ring-red-600/20"],
};

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`tabular mt-1 text-xl font-semibold ${tone ?? "text-slate-900"}`}>{typeof value === "number" ? value.toLocaleString() : value}</div>
    </div>
  );
}

const btnLink = "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-transparent text-pearl px-3 text-xs font-medium ring-1 ring-inset ring-pearl/30 hover:bg-pearl/5 hover:ring-pearl/60";

export function ReportDetailView({ initial, projects, templates, fields, canWrite }: { initial: ReportDetail; projects: { id: string; code: string; name: string }[]; templates: { id: string; name: string }[]; fields: FieldMeta[]; canWrite: boolean }) {
  const [r, setR] = useState(initial);
  const [ver, setVer] = useState(0);
  const refresh = useCallback(async () => {
    const res = await api<ReportDetail>("GET", `/api/reports/${r.id}`);
    if (res.ok) {
      setR(res.data);
      setVer((v) => v + 1);
    }
  }, [r.id]);
  useEffect(() => {
    if (!BUSY.includes(r.status)) return;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [r.status, refresh]);
  const notStarted = r.status === "UPLOADED" && !r.startedAt;

  return (
    <>
      <PageHeader
        back={{ href: "/reports", label: "Report Import Center" }}
        title={<span className="flex flex-wrap items-center gap-3"><Code>{r.code}</Code><span className="text-base font-medium text-slate-500">v{r.version}</span><StatusBadge status={r.status} /></span>}
        subtitle={
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="font-medium text-slate-700">{humanize(r.reportType)} report</span>
            {r.title && <span>{r.title}</span>}
            {r.project && <span>{r.project.code}</span>}
            {(r.periodStart || r.periodEnd) && <span>{fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}</span>}
            <span>Uploaded by {r.uploadedBy} · {fmtDateTime(r.createdAt)}</span>
          </span>
        }
        actions={
          <>
            <a href={`/api/reports/${r.id}/file`} download className={btnLink}><Icon name="download" className="size-3.5" />Original file</a>
            {canWrite && r.isLatestVersion && !notStarted && <Link href={`/reports/new?supersedes=${r.id}`} className={btnLink}><Icon name="upload" className="size-3.5" />Upload new version</Link>}
          </>
        }
      />
      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card title="Source & extraction" className="lg:col-span-2">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-500">File</dt><dd className="break-all">{r.file?.fileName}</dd></div>
            <div><dt className="text-xs text-slate-500">Detected format</dt><dd>{r.sourceFormat.toUpperCase()} · {r.extractionMethod.replace(/-/g, " ")}</dd></div>
            <div><dt className="text-xs text-slate-500">SHA-256</dt><dd className="truncate font-mono text-xs" title={r.file?.sha256}>{r.file?.sha256.slice(0, 16)}…</dd></div>
          </dl>
          {r.sourceUrl && <p className="mt-2 text-xs text-slate-500">Imported from a Google Sheets export link.</p>}
          {r.extractionWarnings.length > 0 && (
            <div className="mt-3"><Alert tone="warning" title="Extraction notes — check the preview">{r.extractionWarnings.map((w, i) => <div key={i}>{w}</div>)}</Alert></div>
          )}
        </Card>
        <Card title="Versions">
          <ol className="space-y-1.5 text-sm">
            {r.versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between">
                {v.id === r.id ? <span className="font-semibold"><Code>{v.code}</Code> v{v.version} (this)</span> : <Link href={`/reports/${v.id}`} className="hover:underline"><Code>{v.code}</Code> v{v.version}</Link>}
                <span className="flex items-center gap-2 text-xs text-slate-500">{fmtDate(v.createdAt)} <StatusBadge status={v.status} /></span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-slate-500">Older versions and their files are kept. A new version only changes the work records it covers, recording previous values.</p>
        </Card>
      </div>
      {notStarted ? (
        <MappingStep r={r} fields={fields} projects={projects} templates={templates} canWrite={canWrite} onChange={refresh} />
      ) : (
        <div className="space-y-6">
          <Progress r={r} canWrite={canWrite} onChange={refresh} />
          <Rows r={r} fields={fields} version={ver} canWrite={canWrite && !BUSY.includes(r.status)} onChange={refresh} />
          {r.runs.length > 0 && (
            <Card title="Processing & retry history" padded={false}>
              <Table head={["#", "Type", "By", "Queued", "Finished", "Rows", "Created", "Updated", "Unchanged", "Unmapped", "Failed", "Status"]}>
                {r.runs.map((x, i) => (
                  <tr key={x.id}>
                    <Td className="text-xs">{i + 1}</Td>
                    <Td>{humanize(x.kind)}</Td>
                    <Td>{x.triggeredBy}</Td>
                    <Td className="text-xs">{fmtDateTime(x.queuedAt)}</Td>
                    <Td className="text-xs">{fmtDateTime(x.finishedAt)}</Td>
                    <Td className="tabular">{x.rowCount}</Td>
                    <Td className="tabular text-emerald-700">{x.successCount}</Td>
                    <Td className="tabular text-sky-700">{x.updatedCount}</Td>
                    <Td className="tabular">{x.duplicateCount}</Td>
                    <Td className="tabular text-amber-700">{x.unmappedCount}</Td>
                    <Td className="tabular text-red-600">{x.failedCount}</Td>
                    <Td><StatusBadge status={x.status} />{x.error && <div className="mt-1 max-w-xs whitespace-normal text-xs text-red-600">{x.error}</div>}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function MappingStep({ r, fields, projects, templates, canWrite, onChange }: { r: ReportDetail; fields: FieldMeta[]; projects: { id: string; code: string; name: string }[]; templates: { id: string; name: string }[]; canWrite: boolean; onChange: () => Promise<void> }) {
  const [mapping, setMapping] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.field, (r.columnMapping as Record<string, string | null>)[f.field] ?? ""])));
  const [projectId, setProjectId] = useState(r.project?.id ?? "");
  const [periodEnd, setPeriodEnd] = useState(isoDate(r.periodEnd));
  const [saveAs, setSaveAs] = useState("");
  const [overwrite, setOverwrite] = useState("");
  const [sample, setSample] = useState<Row[]>([]);
  const [summary, setSummary] = useState<ReportValidationSummary | null>(r.validatedAt ? r.validationSummary : null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: Row[] }>("GET", `/api/reports/${r.id}/rows?pageSize=3`).then((x) => x.ok && setSample(x.data.items));
  }, [r.id]);

  const validate = async () => {
    setBusy("validate");
    setError(null);
    const tplName = saveAs.trim() || templates.find((t) => t.id === overwrite)?.name || "";
    const res = await api<ReportValidationSummary>("POST", `/api/reports/${r.id}/validate`, {
      mapping,
      projectId: projectId || null,
      periodEnd: periodEnd || null,
      saveTemplate: tplName ? { name: tplName, overwriteId: overwrite || null } : null,
    });
    setBusy(null);
    if (!res.ok) return setError(res.error.message);
    setSummary(res.data);
    setDirty(false);
  };
  const reextract = async () => {
    if (!window.confirm("Re-read the stored original file and rebuild the extracted rows? Your current column choices will be re-detected.")) return;
    setBusy("reextract");
    setError(null);
    const res = await api("POST", `/api/reports/${r.id}/reextract`);
    setBusy(null);
    if (!res.ok) return setError(res.error.message);
    window.location.reload();
  };
  const confirm = async () => {
    setBusy("confirm");
    setError(null);
    const res = await api("POST", `/api/reports/${r.id}/confirm`);
    setBusy(null);
    if (!res.ok) return setError(res.error.message);
    await onChange();
  };
  const show = summary && !dirty;

  return (
    <div className="space-y-6">
      <Card title="Step 2 — Map columns" actions={<span className="text-xs text-slate-500">{r.totals.total.toLocaleString()} rows extracted · {r.headers.length} columns{r.template ? ` · template "${r.template.name}" applied` : ""}</span>}>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500">
                <th className="py-2 pr-4">TSB field</th><th className="py-2 pr-4">Client column</th><th className="py-2">Sample values</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fields.map((f) => {
                const h = mapping[f.field];
                return (
                  <tr key={f.field}>
                    <td className="py-2 pr-4 align-top"><div className="font-medium">{f.label}{f.required === true && <span className="text-red-500"> *</span>}</div><div className="max-w-xs text-xs text-slate-500">{f.hint}</div></td>
                    <td className="py-2 pr-4 align-top">
                      <select aria-label={`Column for ${f.label}`} disabled={!canWrite} value={h} onChange={(e) => { setMapping({ ...mapping, [f.field]: e.target.value }); setDirty(true); }} className="h-9 w-56 rounded-[var(--radius-control)] border-0 pl-3 pr-8 text-sm ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none">
                        <option value="">— Not mapped —</option>
                        {r.headers.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    </td>
                    <td className="py-2 align-top font-mono text-xs text-slate-600">{h ? sample.map((s) => s.raw[h] || "∅").join(" · ") : <span className="text-slate-300">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Project for rows without one">
            <Select value={projectId} disabled={!canWrite} onChange={(e) => { setProjectId(e.target.value); setDirty(true); }}>
              <option value="">Per row</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </Select>
          </Field>
          <Field label="Period end (default work date)"><Input type="date" value={periodEnd} disabled={!canWrite} onChange={(e) => { setPeriodEnd(e.target.value); setDirty(true); }} /></Field>
          <Field label="Save mapping as new template" hint="Optional"><Input value={saveAs} disabled={!canWrite} onChange={(e) => { setSaveAs(e.target.value); setOverwrite(""); }} placeholder="e.g. Northwind QC" /></Field>
          <Field label="…or update an existing template">
            <Select value={overwrite} disabled={!canWrite} onChange={(e) => { setOverwrite(e.target.value); setSaveAs(""); }}>
              <option value="">—</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        </div>
        {error && <div className="mt-4"><Alert>{error}</Alert></div>}
        {canWrite && (
          <div className="mt-5 flex justify-between gap-2">
            <Button variant="ghost" loading={busy === "reextract"} onClick={reextract} title="Re-read the stored original file">Re-extract file</Button>
            <Button onClick={validate} loading={busy === "validate"} variant={show ? "secondary" : "primary"}>{show ? "Re-validate" : "Validate IDs & values"}</Button>
          </div>
        )}
      </Card>

      {show && summary && (
        <Card title="Step 3 — Preview & confirm">
          <div className="grid gap-3 sm:grid-cols-6">
            <Stat label="Rows" value={summary.total} />
            <Stat label="New work records" value={summary.willCreate} tone="text-emerald-700" />
            <Stat label="Updates (or unchanged)" value={summary.willUpdate} tone="text-sky-700" />
            <Stat label="Duplicates" value={summary.duplicates} tone="text-slate-500" />
            <Stat label="Unmapped IDs" value={summary.unmapped} tone={summary.unmapped ? "text-amber-700" : undefined} />
            <Stat label="Invalid" value={summary.invalid} tone={summary.invalid ? "text-red-600" : undefined} />
          </div>
          {summary.unmappedIds.length > 0 && (
            <div className="mt-4">
              <Alert tone="warning" title="External IDs with no mapping">
                These rows will wait in the Unmapped queue. They are never matched to a candidate automatically: {summary.unmappedIds.slice(0, 15).map((u) => `${u.externalId} (${u.rows})`).join(", ")}{summary.unmappedIds.length > 15 ? " …" : ""}
              </Alert>
            </div>
          )}
          {summary.invalid > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {Object.entries(summary.errorsByField).map(([f, n]) => <span key={f} className="rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700 ring-1 ring-red-200">{fields.find((x) => x.field === f)?.label ?? humanize(f)}: {n}</span>)}
            </div>
          )}
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-800">Preview (first {summary.preview.length} rows)</h3>
          <div className="rounded-lg ring-1 ring-slate-200">
            <Table head={["Row", "External ID", "→ Candidate · assignment", "Date", "Submitted", "Approved", "Final", "Status", "Amount", "Result"]}>
              {summary.preview.map((p) => (
                <tr key={p.rowNumber} className={p.outcome === "invalid" ? "bg-red-50/40" : p.outcome === "unmapped" ? "bg-amber-50/40" : ""}>
                  <Td className="text-xs">{p.rowNumber}</Td>
                  <Td className="font-mono text-xs">{p.data.externalCandidateId || "—"}</Td>
                  <Td className="text-xs">{p.candidate ? <>{p.candidate} · <span className="font-mono">{p.assignment}</span></> : "—"}</Td>
                  <Td className="text-xs">{p.data.workDate || (r.periodEnd ? `${fmtDate(r.periodEnd)}*` : "—")}</Td>
                  <Td className="text-xs">{p.data.submittedQty || "—"}</Td>
                  <Td className="text-xs">{p.data.approvedQty || "—"}</Td>
                  <Td className="text-xs">{p.data.finalApprovedQty || "—"}</Td>
                  <Td className="text-xs">{p.data.status || "—"}</Td>
                  <Td className="text-xs">{p.data.clientAmount || "—"}</Td>
                  <Td className="whitespace-normal">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${OUTCOME[p.outcome][1]}`}>{OUTCOME[p.outcome][0]}</span>
                    {p.errors.map((e, i) => <div key={i} className="mt-1 max-w-md text-xs text-red-700">{e.message}</div>)}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
          {summary.issues.length > 0 && (
            <details className="mt-4 rounded-lg bg-red-50/50 p-3 ring-1 ring-red-100">
              <summary className="cursor-pointer text-sm font-medium text-red-800">All invalid rows ({summary.invalid})</summary>
              <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-xs">
                {summary.issues.map((i) => <li key={i.rowNumber}><b>Row {i.rowNumber}:</b> {i.errors.map((e) => e.message).join("; ")}</li>)}
              </ul>
            </details>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="max-w-xl text-xs text-slate-500">Confirming imports valid rows one by one, updates work records (keeping previous values) and recalculates eligible payouts. Failed and unmapped rows can be fixed and retried later.</p>
            {canWrite && <Button onClick={confirm} loading={busy === "confirm"}>Confirm import</Button>}
          </div>
        </Card>
      )}
    </div>
  );
}

function Progress({ r, canWrite, onChange }: { r: ReportDetail; canWrite: boolean; onChange: () => Promise<void> }) {
  const t = r.totals;
  const busy = BUSY.includes(r.status);
  const pct = t.total ? Math.round((t.processed / t.total) * 100) : 0;
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (name: string, url: string, body?: unknown) => {
    setActing(name);
    setError(null);
    const res = await api("POST", url, body);
    setActing(null);
    if (!res.ok) return setError(res.error.message);
    await onChange();
  };
  const p = r.payoutSummary;
  const dl = (status: string, fmt: string, label: string, enabled = true) => (
    <a href={`/api/reports/${r.id}/results?status=${status}&format=${fmt}`} download className={enabled ? btnLink : "pointer-events-none inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-slate-300 ring-1 ring-inset ring-slate-200"}>
      <Icon name="download" className="size-3.5" />{label}
    </a>
  );
  const bars: [string, number][] = [["bg-emerald-500", t.success], ["bg-sky-500", t.updated], ["bg-slate-400", t.duplicate], ["bg-amber-400", t.unmapped], ["bg-red-500", t.failed]];
  return (
    <Card title={busy ? "Processing" : "Results"}>
      <div className="mb-2 flex justify-between text-sm">
        <span className="text-slate-600">{busy ? "Importing rows in the background…" : r.finishedAt ? `Finished ${fmtDateTime(r.finishedAt)}` : ""}</span>
        <span className="tabular font-medium">{t.processed.toLocaleString()} / {t.total.toLocaleString()} ({pct}%)</span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
        {bars.map(([c, n], i) => <div key={i} className={`${c} transition-all`} style={{ width: `${t.total ? (n / t.total) * 100 : 0}%` }} />)}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-6">
        <Stat label="Created" value={t.success} tone="text-emerald-700" />
        <Stat label="Updated" value={t.updated} tone="text-sky-700" />
        <Stat label="Unchanged" value={t.duplicate} tone="text-slate-500" />
        <Stat label="Unmapped" value={t.unmapped} tone={t.unmapped ? "text-amber-700" : undefined} />
        <Stat label="Failed" value={t.failed} tone={t.failed ? "text-red-600" : undefined} />
        <Stat label="Pending" value={t.pending} />
      </div>
      {p && !busy && (
        <div className="mt-4 rounded-lg bg-emerald-50/60 px-4 py-3 text-sm ring-1 ring-emerald-100">
          <span className="font-medium text-emerald-900">Eligible payouts recalculated</span> for {plural(Number(p.workRecords), "work record")}: eligible qty {Number(p.eligibleQty).toLocaleString()} · candidate payout {fmtMoney(p.candidatePayout)} · vendor payout {fmtMoney(p.vendorPayout)} · client billable {fmtMoney(p.clientBillable)}
        </div>
      )}
      {r.lastError && <div className="mt-4"><Alert tone="warning">{r.lastError}</Alert></div>}
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        {dl("FAILED", "csv", "Error report (CSV)", t.failed > 0)}
        {dl("UNMAPPED", "csv", "Unmapped rows (CSV)", t.unmapped > 0)}
        {dl("ALL", "xlsx", "All results (XLSX)")}
        <div className="flex-1" />
        {t.unmapped > 0 && <Link href="/external-ids?tab=unmapped" className="text-xs font-medium text-amber-700 hover:underline">Resolve unmapped IDs →</Link>}
        {canWrite && r.canResume && <Button size="sm" variant="secondary" loading={acting === "resume"} onClick={() => act("resume", `/api/reports/${r.id}/resume`)}>Resume</Button>}
        {canWrite && !busy && t.failed > 0 && (
          <Button size="sm" loading={acting === "retry"} onClick={() => window.confirm(`Retry all ${t.failed} failed rows? Imported rows are not touched.`) && act("retry", `/api/reports/${r.id}/retry`, {})}>
            <Icon name="refresh" className="size-3.5" />Retry failed ({t.failed})
          </Button>
        )}
      </div>
    </Card>
  );
}

const TABS: [string, string][] = [["", "All"], ["FAILED", "Failed"], ["UNMAPPED", "Unmapped"], ["SUCCESS", "Created"], ["UPDATED", "Updated"], ["DUPLICATE", "Unchanged"], ["PENDING", "Pending"]];

function Rows({ r, fields, version, canWrite, onChange }: { r: ReportDetail; fields: FieldMeta[]; version: number; canWrite: boolean; onChange: () => Promise<void> }) {
  const [status, setStatus] = useState<string>(r.totals.failed ? "FAILED" : r.totals.unmapped ? "UNMAPPED" : "");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Row[]; total: number; pageCount: number } | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const sp = new URLSearchParams({ page: String(page), pageSize: "50", ...(status ? { status } : {}) });
    api<{ items: Row[]; total: number; pageCount: number }>("GET", `/api/reports/${r.id}/rows?${sp}`).then((x) => (x.ok ? setData(x.data) : setError(x.error.message)));
  }, [r.id, status, page, version]);
  const counts: Record<string, number> = { "": r.totals.total, FAILED: r.totals.failed, UNMAPPED: r.totals.unmapped, SUCCESS: r.totals.success, UPDATED: r.totals.updated, DUPLICATE: r.totals.duplicate, PENDING: r.totals.pending };
  const retry = async () => {
    const res = await api("POST", `/api/reports/${r.id}/retry`, { rowIds: [...sel] });
    if (!res.ok) return setError(res.error.message);
    setSel(new Set());
    await onChange();
  };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Card title="Rows" padded={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setStatus(k); setPage(1); setSel(new Set()); }} className={`rounded-md px-2.5 py-1 text-xs font-medium ${status === k ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500"}`}>
              {l} <span className="text-slate-400">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {canWrite && sel.size > 0 && <Button size="sm" onClick={retry}><Icon name="refresh" className="size-3.5" />Retry selected ({sel.size})</Button>}
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <p className="p-6 text-sm text-slate-500">Loading…</p>
      ) : data.items.length === 0 ? (
        <EmptyState title="No rows in this view" />
      ) : (
        <Table head={["", "Row", "External ID", "Date", "Submitted", "Approved", "Final", "Status", "Result", ""]}>
          {data.items.map((x) => (
            <RowLine
              key={x.id}
              x={x}
              r={r}
              fields={fields}
              canWrite={canWrite && (x.status === "FAILED" || x.status === "UNMAPPED")}
              selected={sel.has(x.id)}
              onToggle={() => toggle(x.id)}
              editing={editing === x.id}
              onEdit={() => setEditing(editing === x.id ? null : x.id)}
              onSaved={(u) => setData((d) => d && { ...d, items: d.items.map((y) => (y.id === u.id ? { ...y, ...u } : y)) })}
            />
          ))}
        </Table>
      )}
      {data && data.pageCount > 1 && (
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 text-xs">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
          <span>Page {page} / {data.pageCount}</span>
          <Button size="sm" variant="secondary" disabled={page >= data.pageCount} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </Card>
  );
}

function RowLine({ x, r, fields, canWrite, selected, onToggle, editing, onEdit, onSaved }: { x: Row; r: ReportDetail; fields: FieldMeta[]; canWrite: boolean; selected: boolean; onToggle: () => void; editing: boolean; onEdit: () => void; onSaved: (u: Partial<Row> & { id: string }) => void }) {
  const d = x.data;
  const bad = x.status === "FAILED" || x.status === "UNMAPPED";
  return (
    <>
      <tr className={x.status === "FAILED" ? "bg-red-50/30" : x.status === "UNMAPPED" ? "bg-amber-50/30" : ""}>
        <Td>{canWrite && <input type="checkbox" aria-label={`Select row ${x.rowNumber}`} checked={selected} onChange={onToggle} />}</Td>
        <Td className="text-xs">{x.rowNumber}</Td>
        <Td className="font-mono text-xs">{d.externalCandidateId || "—"}</Td>
        <Td className="text-xs">{d.workDate || (r.periodEnd ? fmtDate(r.periodEnd) : "—")}</Td>
        <Td className="text-xs">{d.submittedQty || "—"}</Td>
        <Td className="text-xs">{d.approvedQty || "—"}</Td>
        <Td className="text-xs">{d.finalApprovedQty || "—"}</Td>
        <Td className="text-xs">{d.status || "—"}</Td>
        <Td className="whitespace-normal">
          <StatusBadge status={x.status} />
          {x.workRecord && <Link href={`/work/${x.workRecord.id}`} className="ml-2 hover:underline"><Code>{x.workRecord.code}</Code></Link>}
          {x.errors.map((e, i) => <div key={i} className={`mt-1 max-w-lg text-xs ${bad ? "text-red-700" : "text-slate-500"}`}>{e.message}</div>)}
          {bad && x.editedAt && x.errors.length === 0 && <div className="mt-1 text-xs font-medium text-emerald-700">Corrected — ready to retry</div>}
        </Td>
        <Td className="text-right">{canWrite && <Button size="sm" variant="ghost" onClick={onEdit}><Icon name="edit" className="size-3.5" />{editing ? "Close" : "Edit"}</Button>}</Td>
      </tr>
      {editing && (
        <tr>
          <td colSpan={10} className="bg-slate-50 px-4 py-4"><RowEditor x={x} r={r} fields={fields} onSaved={onSaved} /></td>
        </tr>
      )}
    </>
  );
}

function RowEditor({ x, r, fields, onSaved }: { x: Row; r: ReportDetail; fields: FieldMeta[]; onSaved: (u: Partial<Row> & { id: string }) => void }) {
  const [v, setV] = useState<Record<string, string>>({ ...x.data });
  const [res, setRes] = useState<{ errors: Err[]; readyToRetry: boolean; stillUnmapped: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errs = (f: string) => (res?.errors ?? x.errors).filter((e) => e.field === f).map((e) => e.message);
  const save = async () => {
    setBusy(true);
    setError(null);
    const out = await api<{ id: string; data: Record<string, string>; errors: Err[]; readyToRetry: boolean; stillUnmapped: boolean }>("PATCH", `/api/reports/${r.id}/rows/${x.id}`, { data: v });
    setBusy(false);
    if (!out.ok) return setError(out.error.message);
    setRes(out.data);
    onSaved({ id: x.id, data: out.data.data, errors: out.data.errors, editedAt: new Date().toISOString() });
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {fields.map((f) => (
          <Field key={f.field} label={f.label} error={errs(f.field)}>
            <Input value={v[f.field] ?? ""} onChange={(e) => setV({ ...v, [f.field]: e.target.value })} invalid={errs(f.field).length > 0} />
          </Field>
        ))}
      </div>
      {errs("row").map((m, i) => <Alert key={i}>{m}</Alert>)}
      {error && <Alert>{error}</Alert>}
      {res?.readyToRetry && <Alert tone="success">Row passes validation. Select it and click &ldquo;Retry selected&rdquo;.</Alert>}
      {res?.stillUnmapped && <Alert tone="warning">The external ID is still unmapped. Fix the ID, or map it under External IDs → Unmapped.</Alert>}
      <div className="flex justify-end"><Button size="sm" onClick={save} loading={busy}>Save & re-validate</Button></div>
    </div>
  );
}
