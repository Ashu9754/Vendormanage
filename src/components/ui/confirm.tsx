"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { Button } from "./button";
import { Alert } from "./feedback";

type Variant = "primary" | "secondary" | "danger" | "ghost" | "success";

/**
 * A button that opens a confirmation dialog, then calls the API. Shows the
 * server's real error on failure; refreshes (or navigates) only on success.
 */
export function ConfirmAction({
  label,
  title,
  description,
  confirmLabel = "Confirm",
  method = "POST",
  url,
  body,
  variant = "secondary",
  confirmVariant,
  size = "sm",
  redirectTo,
  withReason,
  icon,
}: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  method?: string;
  url: string;
  body?: Record<string, unknown>;
  variant?: Variant;
  confirmVariant?: Variant;
  size?: "sm" | "md";
  redirectTo?: string;
  withReason?: boolean;
  icon?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const run = async () => {
    setBusy(true);
    setError(null);
    const r = await api(method, url, withReason ? { ...body, reason } : body);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    ref.current?.close();
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  };

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => { setError(null); ref.current?.showModal(); }}>
        {icon}
        {label}
      </Button>
      <dialog ref={ref} className="m-auto w-full max-w-md rounded-xl p-0 shadow-2xl ring-1 ring-slate-200">
        <div className="p-5">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {description && <div className="mt-2 text-sm text-slate-600">{description}</div>}
          {withReason && (
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (optional, shared with the user)"
              rows={3}
              className="mt-3 block w-full rounded-[var(--radius-control)] border-0 bg-ink-950/50 px-3 py-2 text-sm text-pearl ring-1 ring-inset ring-pearl/[0.12] hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none"
            />
          )}
          {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        </div>
        <div className="flex justify-end gap-2 rounded-b-xl bg-slate-50 px-5 py-3">
          <Button type="button" variant="secondary" onClick={() => ref.current?.close()} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant={confirmVariant ?? (variant === "danger" ? "danger" : "primary")} loading={busy} onClick={run}>
            {confirmLabel}
          </Button>
        </div>
      </dialog>
    </>
  );
}
