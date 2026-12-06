import { humanize } from "@/lib/format";

// Coral is reserved for actions (docs/DESIGN.md): in-progress states use indigo, "assigned" uses sky.
const tones: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  ASSIGNED: "bg-sky-50 text-sky-700 ring-sky-600/20",
  COMPLETED: "bg-sky-50 text-sky-700 ring-sky-600/20",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-600/20",
  PENDING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-600/20",
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-500/20",
  ON_HOLD: "bg-orange-50 text-orange-700 ring-orange-600/20",
  RESTRICTED: "bg-orange-50 text-orange-700 ring-orange-600/20",
  SUSPENDED: "bg-orange-50 text-orange-700 ring-orange-600/20",
  INACTIVE: "bg-slate-100 text-slate-600 ring-slate-500/20",
  ARCHIVED: "bg-slate-100 text-slate-600 ring-slate-500/20",
  REMOVED: "bg-slate-100 text-slate-500 ring-slate-500/20",
  CANCELLED: "bg-red-50 text-red-700 ring-red-600/20",
  REJECTED: "bg-red-50 text-red-700 ring-red-600/20",
  // Work / QC
  SUBMITTED: "bg-slate-100 text-slate-700 ring-slate-500/20",
  UNDER_REVIEW: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  QC_PENDING: "bg-amber-50 text-amber-800 ring-amber-600/20",
  APPROVED: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  PARTIALLY_APPROVED: "bg-lime-50 text-lime-800 ring-lime-600/20",
  REWORK_REQUIRED: "bg-orange-50 text-orange-700 ring-orange-600/20",
  REWORK_SUBMITTED: "bg-violet-50 text-violet-700 ring-violet-600/20",
  REWORK_APPROVED: "bg-teal-50 text-teal-700 ring-teal-600/20",
  FINAL_APPROVED: "bg-emerald-100 text-emerald-800 ring-emerald-700/20",
  PAYMENT_PENDING: "bg-sky-50 text-sky-700 ring-sky-600/20",
  PAYMENT_PROCESSING: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  PAID: "bg-emerald-600 text-white ring-emerald-700/20",
  ADJUSTED: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/20",
  UNMAPPED: "bg-amber-100 text-amber-900 ring-amber-600/30",
  // Imports
  SUCCESS: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  UPDATED: "bg-sky-50 text-sky-700 ring-sky-600/20",
  DUPLICATE: "bg-slate-100 text-slate-600 ring-slate-500/20",
  FAILED: "bg-red-50 text-red-700 ring-red-600/20",
  UPLOADED: "bg-slate-100 text-slate-700 ring-slate-500/20",
  VALIDATING: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  PROCESSING: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  PARTIALLY_SUCCESSFUL: "bg-orange-50 text-orange-700 ring-orange-600/20",
  QUEUED: "bg-slate-100 text-slate-700 ring-slate-500/20",
  RUNNING: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[status] ?? tones.DRAFT}`}>
      {humanize(status)}
    </span>
  );
}

export function Pill({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{children}</span>;
}
