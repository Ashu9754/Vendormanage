import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "../icons";

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-line text-sm">
        <thead className="bg-ink-950/40">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-slate-500">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-pearl/[0.05] [&>tr]:transition-colors [&>tr:hover]:bg-pearl/[0.025]">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`whitespace-nowrap px-4 py-3 align-middle text-slate-700 ${className}`}>{children}</td>;
}

/** URL-driven pagination for server-rendered lists. */
export function Pagination({ page, pageCount, total, pageSize, basePath, params }: { page: number; pageCount: number; total: number; pageSize: number; basePath: string; params: Record<string, string | undefined> }) {
  const href = (p: number) => {
    const sp = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1] && e[0] !== "page"));
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const link = "inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-pearl ring-1 ring-inset ring-pearl/30 hover:bg-pearl/5 hover:ring-pearl/60";
  const disabled = "inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium ring-1 ring-inset ring-slate-200 text-slate-300";
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
      <span className="tabular">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link className={link} href={href(page - 1)}><Icon name="chevronLeft" className="size-3.5" />Prev</Link> : <span className={disabled}><Icon name="chevronLeft" className="size-3.5" />Prev</span>}
        <span className="tabular px-1">
          Page {page} / {pageCount}
        </span>
        {page < pageCount ? <Link className={link} href={href(page + 1)}>Next<Icon name="chevronRight" className="size-3.5" /></Link> : <span className={disabled}>Next<Icon name="chevronRight" className="size-3.5" /></span>}
      </div>
    </div>
  );
}
