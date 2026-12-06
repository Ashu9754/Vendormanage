import type { ReactNode } from "react";
import { Icon } from "../icons";

export function Alert({ tone = "error", title, children }: { tone?: "error" | "success" | "info" | "warning"; title?: string; children?: ReactNode }) {
  const tones = {
    error: "bg-red-50 text-red-800 ring-red-200",
    success: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    info: "bg-slate-50 text-slate-800 ring-slate-200",
    warning: "bg-amber-50 text-amber-900 ring-amber-200",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-lg p-3.5 text-sm ring-1 ring-inset ${tones[tone]}`}>
      <Icon name={tone === "success" ? "check" : "alert"} className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="break-words">{children}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 grid size-11 place-items-center rounded-full bg-slate-100 text-slate-400">
        <Icon name="inbox" className="size-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AccessDenied({ message = "You don't have permission to view this page." }: { message?: string }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-[var(--radius-card)] bg-white p-8 text-center ring-1 ring-line">
      <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-red-50 text-red-500">
        <Icon name="lock" className="size-5" />
      </div>
      <h2 className="text-base font-semibold">Access denied</h2>
      <p className="mt-1 text-sm text-slate-500">{message}</p>
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-slate-200/70 ${className}`} />;
}
