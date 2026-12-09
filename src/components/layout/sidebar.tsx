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
      <div className="mb-2 px-3 text-[11px] font-medium text-slate-400">{roleLabel}</div>
      {items.map((i) => {
        const active = i.href === activeHref;
        return (
          <Link
            key={i.href}
            href={i.href}
            onClick={() => setOpen(false)}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-[13px] font-medium transition-colors ${
              active ? "bg-linear-to-r from-coral/[0.14] to-coral/[0.03] font-semibold text-pearl shadow-[inset_3px_0_0_var(--coral)]" : "text-slate-600 hover:bg-[#eaf4ff] hover:text-pearl"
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
      {open && <div className="fixed inset-0 z-40 bg-navy/40 backdrop-blur-[2px] lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-white bg-[radial-gradient(420px_260px_at_0%_0%,rgb(255_133_0/0.07),transparent_70%)] text-pearl transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="relative flex h-16 items-center justify-between border-b border-line px-5">
          <Logo />
          <span aria-hidden className="bg-brand-line absolute inset-x-0 -bottom-px h-px opacity-50" />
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
