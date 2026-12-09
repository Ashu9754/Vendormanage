import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "../icons";

/** The raised panel that holds the sign-in, forgot-password and reset-password forms. */
/** Tighter sign-in card for long forms (registration). */
export const authPanelCompact = "rounded-[24px] bg-white/95 p-5 shadow-[0_2px_4px_rgb(16_42_86/0.03),0_30px_70px_-30px_rgb(8_120_232/0.35)] ring-1 ring-[#dce7f5] backdrop-blur-sm sm:px-8 sm:py-7";
export const authPanel = "rounded-[28px] bg-white/95 p-6 shadow-[0_2px_4px_rgb(16_42_86/0.03),0_30px_70px_-30px_rgb(8_120_232/0.35)] ring-1 ring-[#dce7f5] backdrop-blur-sm sm:p-12 short:sm:p-9 tiny:sm:p-8";

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <Icon name="chevronLeft" className="size-3.5" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <div className="mt-1 text-sm text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ title, actions, children, className = "", padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={`min-w-0 rounded-[var(--radius-card)] bg-white shadow-[var(--shadow-card)] ring-1 ring-line ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 min-h-12 border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {actions}
        </header>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

export function DetailList({ items }: { items: { label: string; value: ReactNode; full?: boolean }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className={i.full ? "sm:col-span-2" : ""}>
          <dt className="text-xs font-medium text-slate-500">{i.label}</dt>
          <dd className="mt-0.5 break-words text-sm text-slate-900">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StatCard({ label, value, hint, href, tone = "default" }: { label: string; value: ReactNode; hint?: string; href?: string; tone?: "default" | "warning" }) {
  const inner = (
    <div className={`relative h-full overflow-hidden rounded-[var(--radius-card)] bg-white p-5 shadow-[var(--shadow-card)] ring-1 transition ${href ? "hover:ring-coral/40" : ""} ${tone === "warning" ? "ring-amber-300/60" : "ring-line"}`}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-px ${tone === "warning" ? "bg-amber-500/70" : "bg-brand-line opacity-60"}`} />
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`tabular mt-1.5 text-2xl font-semibold tracking-tight ${tone === "warning" ? "text-amber-600" : "text-pearl"}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function Code({ children }: { children: ReactNode }) {
  return <span className="tabular rounded-[var(--radius-chip)] bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] font-medium text-slate-700">{children}</span>;
}
