"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";

interface Item {
  id: string;
  code: string;
  fullName: string;
  city: string;
  status: string;
  vendor: { id: string; name: string } | null;
}

/** Async search over /api/candidates (respects the caller's access scope). */
export function CandidatePicker({ value, onChange, filter, status = "ACTIVE", placeholder = "Search candidates by name, ID or email…" }: { value: Item | null; onChange: (c: Item | null) => void; filter?: (c: Item) => boolean; status?: string; placeholder?: string }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const sp = new URLSearchParams({ pageSize: "15", ...(q ? { q } : {}), ...(status ? { status } : {}) });
      const r = await api<{ items: Item[] }>("GET", `/api/candidates?${sp}`);
      if (cancelled) return;
      setLoading(false);
      if (!r.ok) return setError(r.error.message);
      setError(null);
      setItems(filter ? r.data.items.filter(filter) : r.data.items);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, value, status, filter]);

  if (value)
    return (
      <div className="flex items-center justify-between rounded-md bg-brand-50 px-3 py-2 ring-1 ring-brand-200">
        <div className="text-sm">
          <span className="font-medium">{value.fullName}</span> <span className="font-mono text-xs text-slate-500">{value.code}</span>
          {value.vendor && <span className="ml-2 text-xs text-slate-500">via {value.vendor.name}</span>}
        </div>
        <button type="button" onClick={() => onChange(null)} className="text-xs font-medium text-brand-700 hover:underline">Change</button>
      </div>
    );

  return (
    <div className="rounded-md ring-1 ring-slate-300">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="block w-full rounded-t-md border-0 border-b border-slate-200 px-3 py-2 text-sm focus:ring-0 focus:outline-none" aria-label="Search candidates" />
      <ul className="max-h-56 overflow-y-auto">
        {error && <li className="px-3 py-2 text-xs text-red-600">{error}</li>}
        {loading && <li className="px-3 py-2 text-xs text-slate-500">Searching…</li>}
        {!loading && !error && items.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">No eligible candidates found.</li>}
        {!loading && items.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onChange(c)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50">
              <span><span className="font-medium">{c.fullName}</span> <span className="font-mono text-xs text-slate-500">{c.code}</span></span>
              <span className="text-xs text-slate-500">{c.vendor ? c.vendor.name : "Direct"} · {c.city}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
