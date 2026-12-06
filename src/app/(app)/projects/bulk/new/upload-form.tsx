"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form";
import { Icon } from "@/components/icons";

const ACCEPT = ".csv,.xls,.xlsx";
const MAX = 10 * 1024 * 1024;

export function UploadForm({ projects, defaultProjectId }: { projects: { id: string; code: string; name: string }[]; defaultProjectId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [projectId, setProjectId] = useState(projects.some((p) => p.id === defaultProjectId) ? defaultProjectId : "");
  const [mode, setMode] = useState<"CREATE" | "UPSERT">("CREATE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (f: File | undefined | null) => {
    setError(null);
    if (!f) return;
    if (!/\.(csv|xlsx?|XLSX?|CSV)$/.test(f.name)) return setError("Unsupported file type. Choose a .csv, .xls or .xlsx file.");
    if (f.size > MAX) return setError("The file is larger than 10 MB.");
    if (f.size === 0) return setError("The file is empty.");
    setFile(f);
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("mode", mode);
    if (projectId) fd.set("projectId", projectId);
    try {
      const res = await fetch("/api/imports", { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setBusy(false);
        return setError(json?.error?.message ?? `Upload failed (${res.status}).`);
      }
      router.push(`/projects/bulk/${json.import.id}`);
    } catch {
      setBusy(false);
      setError("Network error while uploading. Please try again.");
    }
  };

  return (
    <div className="space-y-6">
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload file: drag and drop or click to browse"
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition ${drag ? "border-brand-500 bg-brand-50" : "border-slate-300 hover:border-brand-400 hover:bg-slate-50"}`}
      >
        <div className="mb-3 grid size-12 place-items-center rounded-full bg-brand-50 text-brand-600"><Icon name="upload" className="size-6" /></div>
        {file ? (
          <>
            <p className="text-sm font-semibold text-slate-900">{file.name}</p>
            <p className="mt-1 text-xs text-slate-500">{(file.size / 1024).toFixed(1)} KB · click to choose a different file</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-slate-900">Drag & drop your file here, or click to browse</p>
            <p className="mt-1 text-xs text-slate-500">CSV, XLS or XLSX · up to 10 MB / 10,000 rows · first sheet, first row = headers</p>
          </>
        )}
        <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Default project" hint="Used for rows whose Project ID column is empty. Leave as 'Per row' if every row has a Project ID.">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Per row (from the file)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </Select>
        </Field>
        <fieldset>
          <legend className="mb-1.5 block text-[13px] font-medium text-slate-700">Operation</legend>
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" checked={mode === "CREATE"} onChange={() => setMode("CREATE")} className="mt-1" /><span><span className="font-medium">Create new assignments</span><span className="block text-xs text-slate-500">Rows that already exist are reported as duplicates and left unchanged.</span></span></label>
            <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" checked={mode === "UPSERT"} onChange={() => setMode("UPSERT")} className="mt-1" /><span><span className="font-medium">Create or update existing</span><span className="block text-xs text-slate-500">Existing assignments (same project, candidate, language, work type) get the file&apos;s external ID, date, status and rates.</span></span></label>
          </div>
        </fieldset>
      </div>

      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
        <div className="flex gap-3 text-xs">
          <a className="font-medium text-brand-600 hover:underline" href="/api/imports/template?format=xlsx" download>Download template (.xlsx)</a>
          <a className="font-medium text-brand-600 hover:underline" href="/api/imports/template?format=csv" download>Download template (.csv)</a>
        </div>
        <Button onClick={submit} loading={busy} disabled={!file}>Upload & detect columns</Button>
      </div>
    </div>
  );
}
