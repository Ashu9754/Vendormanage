"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/format";
import { Icon } from "../icons";

interface Notification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onOut();
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, onOut]);
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notification[]; unread: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close);

  const load = useCallback(async () => {
    const r = await api<{ items: Notification[]; unread: number }>("GET", "/api/notifications");
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else setError(r.error.message);
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const markAll = async () => {
    const r = await api("POST", "/api/notifications/read", {});
    if (r.ok) load();
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => { setOpen(!open); if (!open) load(); }} aria-label="Notifications" className="relative grid size-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800">
        <Icon name="bell" className="size-5" />
        {!!data?.unread && (
          <span className="tabular absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-4 text-white">
            {data.unread > 99 ? "99+" : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 overflow-hidden rounded-[var(--radius-card)] bg-white shadow-xl shadow-black/10 ring-1 ring-line">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {!!data?.unread && (
              <button type="button" onClick={markAll} className="text-xs font-medium text-brand-600 hover:text-brand-800">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {error && <p className="p-4 text-xs text-red-600">{error}</p>}
            {!error && !data && <p className="p-4 text-xs text-slate-500">Loading…</p>}
            {data && data.items.length === 0 && <p className="p-6 text-center text-xs text-slate-500">You&apos;re all caught up.</p>}
            {data?.items.map((n) => {
              const content = (
                <div className={`border-b border-slate-50 px-4 py-3 text-left ${n.readAt ? "" : "bg-brand-50/50"}`}>
                  <div className="flex items-start gap-2">
                    {!n.readAt && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-500" />}
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-slate-800">{n.title}</p>
                      {n.body && <p className="mt-0.5 text-xs text-slate-500">{n.body}</p>}
                      <p className="mt-1 text-[11px] text-slate-400">{fmtDateTime(n.createdAt)}</p>
                    </div>
                  </div>
                </div>
              );
              return n.link ? (
                <Link key={n.id} href={n.link} onClick={() => { setOpen(false); api("POST", "/api/notifications/read", { ids: [n.id] }).then(load); }} className="block hover:bg-slate-50">
                  {content}
                </Link>
              ) : (
                <div key={n.id}>{content}</div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu({ name, email, roleLabel }: { name: string; email: string; roleLabel: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close);
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  const logout = async () => {
    setBusy(true);
    await api("POST", "/api/auth/logout");
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 hover:bg-slate-100" aria-haspopup="menu" aria-expanded={open}>
        <span className="bg-sunrise grid size-8 place-items-center rounded-full text-xs font-semibold text-white ring-2 ring-coral/20">{initials}</span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[13px] font-medium text-slate-800">{name}</span>
          <span className="block text-[11px] text-slate-500">{roleLabel}</span>
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-[var(--radius-card)] bg-white py-1 shadow-xl shadow-black/40 ring-1 ring-line">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="truncate text-[13px] font-medium">{name}</p>
            <p className="truncate text-xs text-slate-500">{email}</p>
          </div>
          <Link role="menuitem" href="/profile" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
            <Icon name="profile" /> My profile
          </Link>
          <button role="menuitem" type="button" onClick={logout} disabled={busy} className="flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] text-red-600 hover:bg-red-50">
            <Icon name="logout" /> {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}

export function Topbar(props: { name: string; email: string; roleLabel: string }) {
  return (
    <header className="sticky top-0 z-20 h-16 border-b border-line bg-white/80 backdrop-blur-md">
      {/* Same max width and gutters as <main>, so the search box lines up with page content. */}
      <div className="mx-auto flex h-full max-w-7xl items-center justify-end gap-2 px-4 sm:px-6 lg:px-8">
        <form action="/search" method="get" role="search" className="mr-auto hidden w-full max-w-md pl-12 md:block lg:pl-0">
          <input name="q" placeholder="Search IDs, names, external IDs, tasks…" aria-label="Global search" className="h-9 w-full rounded-[var(--radius-control)] border-0 bg-ink-950/50 px-3 text-sm ring-1 ring-inset ring-pearl/[0.12] placeholder:text-slate-400 hover:ring-pearl/25 focus:ring-2 focus:ring-coral focus:outline-none" />
        </form>
        <Notifications />
        <div className="mx-1 h-6 w-px bg-line" />
        <UserMenu {...props} />
      </div>
    </header>
  );
}
