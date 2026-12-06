"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Icon } from "@/components/icons";
import { humanize } from "@/lib/format";

const TYPES = ["INITIAL_WORK", "QC", "REWORK", "FINAL_APPROVAL", "PAYMENT", "FINAL_SETTLEMENT"];
type Rep = { id: string; code: string; version: number; reportType: string; title: string | null; projectId: string | null };

export function ReportUploadForm({ projects, templates, reports, defaults }: { projects: { id: string; code: string; name: string }[]; templates: { id: string; name: string; reportType: string | null }[]; reports: Rep[]; defaults: { supersedesId: string } }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const pre = reports.find((r) => r.id === defaults.supersedesId);
  const [source, setSource] = useState<"file" | "gsheet">("file");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [v, setV] = useState({ reportType: pre?.reportType ?? "INITIAL_WORK", projectId: pre?.projectId ?? "", periodStart: "", periodEnd: "", title: "", supersedesId: pre?.id ?? "", templateId: "", defaultUnit: "HOURS", googleSheetUrl: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v, val: string) => setV((s) => ({ ...s, [k]: val }));
  const versionable = reports.filter((r) => r.reportType === v.reportType && (!v.projectId || r.projectId === v.projectId));

  const pick = (f?: File | null) => {
    setError(null);
    if (!f) return;
    if (!/\.(csv|xlsx?|pdf|docx?)$/i.test(f.name)) return setError("Unsupported file. Choose CSV, XLS, XLSX, PDF, DOC or DOCX.");
    if (f.size > 10 * 1024 * 1024) return setError("The file is larger than 10 MB.");
    setFile(f);
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    if (source === "file" && file) fd.set("file", file);
    for (const [k, val] of Object.entries(v)) if (val && (source === "gsheet" || k !== "googleSheetUrl")) fd.set(k, val);
    try {
      const res = await fetch("/api/reports", { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setBusy(false);
        return setError(json?.error?.message ?? `Upload failed (${res.status}).`);
      }
      router.push(`/reports/${json.report.id}`);
    } catch {
      setBusy(false);
      setError("Network error while uploading.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Report type" required>
          <Select value={v.reportType} onChange={(e) => { set("reportType", e.target.value); set("supersedesId", ""); }}>
            {TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
          </Select>
        </Field>
        <Field label="Project" hint="Used for rows without a Project ID column.">
          <Select value={v.projectId} onChange={(e) => set("projectId", e.target.value)}>
            <option value="">Per row (from the file)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </Select>
        </Field>
        <Field label="New version of" hint="Choose a previous report to correct it. The old version is kept.">
          <Select value={v.supersedesId} onChange={(e) => set("supersedesId", e.target.value)}>
            <option value="">— New report (version 1) —</option>
            {versionable.map((r) => <option key={r.id} value={r.id}>{r.code} v{r.version}{r.title ? ` · ${r.title}` : ""}</option>)}
          </Select>
        </Field>
        <Field label="Period start"><Input type="date" value={v.periodStart} onChange={(e) => set("periodStart", e.target.value)} /></Field>
        <Field label="Period end" hint="Used as the work date when the file has no date column."><Input type="date" value={v.periodEnd} onChange={(e) => set("periodEnd", e.target.value)} /></Field>
        <Field label="Quantity unit">
          <Select value={v.defaultUnit} onChange={(e) => set("defaultUnit", e.target.value)}>
            <option value="HOURS">Hours</option>
            <option value="UNITS">Units / tasks</option>
          </Select>
        </Field>
        <Field label="Title (optional)"><Input value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Week 49 QC — Northwind" /></Field>
        <Field label="Mapping template">
          <Select value={v.templateId} onChange={(e) => set("templateId", e.target.value)}>
            <option value="">Auto-detect columns</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.reportType ? ` (${humanize(t.reportType)})` : ""}</option>)}
          </Select>
        </Field>
      </div>

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {(["file", "gsheet"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSource(s)} className={`flex-1 rounded-md py-1.5 font-medium ${source === s ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500"}`}>{s === "file" ? "Upload a file" : "Google Sheets link"}</button>
        ))}
      </div>
      {source === "file" ? (
        <div
          role="button" tabIndex={0} aria-label="Upload report: drag and drop or click to browse"
          onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
          className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-10 text-center ${drag ? "border-brand-500 bg-brand-50" : "border-slate-300 hover:border-brand-400 hover:bg-slate-50"}`}
        >
          <Icon name="upload" className="mb-2 size-6 text-brand-600" />
          {file ? <p className="text-sm font-semibold">{file.name} <span className="font-normal text-slate-500">({(file.size / 1024).toFixed(1)} KB)</span></p> : <p className="text-sm font-semibold">Drag & drop the client report, or click to browse</p>}
          <p className="mt-1 text-xs text-slate-500">CSV, XLS, XLSX, PDF, DOC or DOCX · up to 10 MB. PDF/Word tables are extracted for you to check in the preview.</p>
          <input ref={input} type="file" accept=".csv,.xls,.xlsx,.pdf,.doc,.docx" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </div>
      ) : (
        <Field label="Google Sheets link" hint="The sheet must be shared as 'Anyone with the link can view'. For private sheets, download it as .xlsx and upload the file (connected Google accounts are not set up yet).">
          <Input value={v.googleSheetUrl} onChange={(e) => set("googleSheetUrl", e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
        </Field>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end border-t border-slate-100 pt-5">
        <Button onClick={submit} loading={busy} disabled={source === "file" ? !file : !v.googleSheetUrl}>Upload & extract</Button>
      </div>
    </div>
  );
}
