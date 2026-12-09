"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CandidatePicker } from "@/components/forms/candidate-picker";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/format";

type Opt = { id: string; name: string };
interface Item { projectId: string; projectCode: string; externalCandidateId: string; platformId: string | null; languages: Opt[]; workTypes: Opt[]; rows: number }
interface Asg { id: string; code: string; externalCandidateId: string; candidate: { code: string; fullName: string }; language: { name: string }; workType: { name: string } }

export function ResolveButton({ item }: { item: Item }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [mode, setMode] = useState<"link" | "create" | "dismiss">("link");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Asg[]>([]);
  const [assignment, setAssignment] = useState<Asg | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [cand, setCand] = useState<Parameters<Parameters<typeof CandidatePicker>[0]["onChange"]>[0]>(null);
  const [languageId, setLanguageId] = useState(item.languages.length === 1 ? item.languages[0].id : "");
  const [workTypeId, setWorkTypeId] = useState(item.workTypes.length === 1 ? item.workTypes[0].id : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const search = async () => {
    const r = await api<{ items: Asg[] }>("GET", `/api/external-ids?projectId=${item.projectId}&status=active&pageSize=10&q=${encodeURIComponent(q)}`);
    if (r.ok) setResults(r.data.items);
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    const base = { projectId: item.projectId, externalCandidateId: item.externalCandidateId, platformId: item.platformId };
    const body =
      mode === "link" ? { ...base, action: "link", assignmentId: assignment?.id, confirmReplace } :
      mode === "create" ? { ...base, action: "create", candidateId: cand?.id, languageId, workTypeId } :
      { ...base, action: "dismiss", reason };
    const r = await api<{ rows: number; requeued: number; assignment?: string }>("POST", "/api/external-ids/resolve", body);
    setBusy(false);
    if (!r.ok) {
      if (r.status === 409 && mode === "link") setConfirmReplace(false);
      return setError(r.error.message);
    }
    setDone(mode === "dismiss" ? `${plural(r.data.rows, "row")} dismissed.` : `Mapped to ${r.data.assignment}. ${plural(r.data.requeued, "waiting row")} re-queued for import.`);
    router.refresh();
  };
  const ready = mode === "link" ? !!assignment : mode === "create" ? !!cand && !!languageId && !!workTypeId : reason.trim().length >= 3;

  return (
    <>
      <Button size="sm" onClick={() => { setDone(null); setError(null); ref.current?.showModal(); }}>Resolve</Button>
      <dialog ref={ref} className="m-auto w-full max-w-xl rounded-xl p-0 text-left shadow-2xl ring-1 ring-slate-200">
        <div className="space-y-4 p-5">
          <div>
            <h3 className="text-base font-semibold">Resolve <span className="font-mono">{item.externalCandidateId}</span></h3>
            <p className="text-xs text-slate-500">{item.projectCode} · {plural(item.rows, "report row")} waiting</p>
          </div>
          {done ? (
            <Alert tone="success">{done}</Alert>
          ) : (
            <>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                {([["link", "Link to existing assignment"], ["create", "Create assignment"], ["dismiss", "Dismiss"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => { setMode(k); setError(null); }} className={`flex-1 rounded-md py-1.5 font-medium ${mode === k ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500"}`}>{l}</button>
                ))}
              </div>
              {mode === "link" && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search candidate ID, name or assignment…" onKeyDown={(e) => e.key === "Enter" && search()} />
                    <Button variant="secondary" onClick={search}>Search</Button>
                  </div>
                  <ul className="max-h-56 overflow-y-auto rounded-md ring-1 ring-slate-200">
                    {results.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">Search this project&apos;s assignments.</li>}
                    {results.map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => { setAssignment(a); setConfirmReplace(false); }} className={`flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 ${assignment?.id === a.id ? "bg-brand-50" : ""}`}>
                          <span><b>{a.candidate.code}</b> {a.candidate.fullName} · {a.language.name} · {a.workType.name}</span>
                          <span className="font-mono text-xs text-slate-500">{a.code} · {a.externalCandidateId ?? "—"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {assignment && !assignment.externalCandidateId.startsWith("LEGACY-") && assignment.externalCandidateId !== item.externalCandidateId && (
                    <label className="flex items-start gap-2 text-xs text-amber-900">
                      <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-0.5" />
                      {assignment.code} is currently mapped to <b className="font-mono">{assignment.externalCandidateId ?? "—"}</b>. Replace it with {item.externalCandidateId}. The old ID stays in the mapping history.
                    </label>
                  )}
                </div>
              )}
              {mode === "create" && (
                <div className="space-y-3">
                  <Field label="TSB candidate"><CandidatePicker value={cand} onChange={setCand} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Language"><Select value={languageId} onChange={(e) => setLanguageId(e.target.value)}><option value="">Select…</option>{item.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
                    <Field label="Work type"><Select value={workTypeId} onChange={(e) => setWorkTypeId(e.target.value)}><option value="">Select…</option>{item.workTypes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
                  </div>
                </div>
              )}
              {mode === "dismiss" && (
                <Field label="Reason (recorded on each row)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Not a TSB worker — client error" /></Field>
              )}
              {error && <Alert>{error}</Alert>}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 rounded-b-xl bg-slate-50 px-5 py-3">
          <Button variant="secondary" onClick={() => ref.current?.close()}>{done ? "Close" : "Cancel"}</Button>
          {!done && <Button variant={mode === "dismiss" ? "danger" : "primary"} onClick={submit} loading={busy} disabled={!ready}>{mode === "dismiss" ? "Dismiss rows" : "Map & re-import"}</Button>}
        </div>
      </dialog>
    </>
  );
}
