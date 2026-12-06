"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { NavItem } from "@/lib/rbac";
import { Icon, Logo } from "../icons";

export function Sidebar({ items, roleLabel }: { items: NavItem[]; roleLabel: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Highlight only the most specific matching item (e.g. /projects/bulk shouldn't also light up /projects).
  const activeHref = items
    .filter((i) => pathname === i.href || pathname.startsWith(i.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 px-3 py-4">
      <div className="mb-2 px-3 text-xs font-medium text-slate-400">{roleLabel}</div>
      {items.map((i) => {
        const active = i.href === activeHref;
        return (
          <Link
            key={i.href}
            href={i.href}
            onClick={() => setOpen(false)}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-[13px] font-medium transition-colors ${
              active ? "bg-pearl/[0.04] text-coral shadow-[inset_2px_0_0_var(--coral)]" : "text-slate-500 hover:bg-pearl/[0.04] hover:text-pearl"
            }`}
          >
            <Icon name={i.icon} className={`size-[18px] ${active ? "text-coral" : "text-slate-400 group-hover:text-pearl"}`} />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <>
      <button type="button" aria-label="Open navigation" onClick={() => setOpen(true)} className="fixed left-3 top-3.5 z-40 grid size-9 place-items-center rounded-[var(--radius-control)] bg-white ring-1 ring-line lg:hidden">
        <Icon name="menu" />
      </button>
      {open && <div className="fixed inset-0 z-40 bg-ink-950/70 lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-ink-950 text-pearl transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-16 items-center justify-between border-b border-line px-5">
          <Logo />
          <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="text-slate-400 lg:hidden">
            <Icon name="x" />
          </button>
        </div>
        {nav}
        <div className="border-t border-line px-5 py-3 text-[11px] text-slate-400">© {new Date().getFullYear()} TSB Technologies</div>
      </aside>
    </>
  );
}
