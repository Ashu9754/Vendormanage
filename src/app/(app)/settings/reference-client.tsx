"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { api } from "@/lib/client/api";

type Kind = "client" | "platform" | "language" | "workType";

export function AddReference({ kind, extra }: { kind: Kind; extra?: { name: string; placeholder: string } }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [x, setX] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api("POST", "/api/reference", { kind, name, ...(extra && x ? { [extra.name]: x } : {}) });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setName("");
    setX("");
    router.refresh();
  };
  return (
    <form onSubmit={submit} className="space-y-2 border-b border-slate-100 p-4">
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Name" />
        {extra && <Input value={x} onChange={(e) => setX(e.target.value)} placeholder={extra.placeholder} aria-label={extra.placeholder} className="max-w-40" />}
        <Button type="submit" loading={busy} disabled={!name.trim()}>Add</Button>
      </div>
      {error && <Alert>{error}</Alert>}
    </form>
  );
}

export function ToggleActive({ kind, id, isActive }: { kind: "client" | "platform"; id: string; isActive: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async () => {
    setBusy(true);
    const r = await api("PATCH", `/api/reference/${kind}/${id}`, { isActive: !isActive });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={toggle} disabled={busy} className="text-xs font-medium text-brand-600 hover:underline disabled:opacity-50">
        {isActive ? "Deactivate" : "Activate"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
