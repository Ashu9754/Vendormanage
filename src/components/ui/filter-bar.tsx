"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Icon } from "../icons";
import { controlLook } from "./form";

// Filters size to their content (capped), so several fit on one row; on phones each takes a full row.
const inline = `${controlLook} h-9 w-full sm:w-auto sm:max-w-64`;

export interface FilterDef {
  name: string;
  label: string;
  options: { value: string; label: string }[];
}

/** Search box + select filters synced to the URL query string. */
export function FilterBar({ filters = [], placeholder = "Search…", dateRange = false }: { filters?: FilterDef[]; placeholder?: string; dateRange?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [pending, start] = useTransition();

  const push = (updates: Record<string, string>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`));
  };

  useEffect(() => {
    if ((sp.get("q") ?? "") === q) return;
    const t = setTimeout(() => push({ q }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = filters.some((f) => sp.get(f.name)) || !!sp.get("q") || !!sp.get("from") || !!sp.get("to");

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
      <div className="relative min-w-56 flex-1">
        <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label="Search"
          className={`${controlLook} block h-9 w-full pl-8`}
        />
      </div>
      {filters.map((f) => (
        <select
          key={f.name}
          aria-label={f.label}
          value={sp.get(f.name) ?? ""}
          onChange={(e) => push({ [f.name]: e.target.value })}
          className={`${inline} pr-8`}
        >
          <option value="">{f.label}: All</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ))}
      {dateRange && (
        <span className="flex items-center gap-2 text-xs text-slate-500">
          <input type="date" aria-label="From date" value={sp.get("from") ?? ""} onChange={(e) => push({ from: e.target.value })} className={inline} />
          to
          <input type="date" aria-label="To date" value={sp.get("to") ?? ""} onChange={(e) => push({ to: e.target.value })} className={inline} />
        </span>
      )}
      {active && (
        <button
          type="button"
          onClick={() => {
            setQ("");
            push(Object.fromEntries([["q", ""], ["from", ""], ["to", ""], ...filters.map((f) => [f.name, ""])]));
          }}
          className="h-9 rounded-[var(--radius-control)] px-3 text-xs font-medium text-slate-500 hover:bg-pearl/[0.04] hover:text-pearl"
        >
          Clear
        </button>
      )}
      {pending && <span className="size-4 animate-spin rounded-full border-2 border-brand-500 border-r-transparent" aria-label="Loading" />}
    </div>
  );
}
