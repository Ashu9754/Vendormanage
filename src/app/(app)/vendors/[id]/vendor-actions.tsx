"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CandidatePicker } from "@/components/forms/candidate-picker";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/feedback";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client/api";

export function VendorActions({ id, status, name }: { id: string; status: string; name: string }) {
  const url = `/api/vendors/${id}/status`;
  return (
    <>
      {["PENDING_APPROVAL", "REJECTED"].includes(status) && <ConfirmAction label="Approve" variant="success" url={url} body={{ action: "approve" }} title={`Approve ${name}?`} description="The vendor account will be activated and notified." confirmLabel="Approve" confirmVariant="success" />}
      {status === "PENDING_APPROVAL" && <ConfirmAction label="Reject" variant="danger" url={url} body={{ action: "reject" }} title={`Reject ${name}?`} confirmLabel="Reject" />}
      {["INACTIVE", "SUSPENDED"].includes(status) && <ConfirmAction label="Activate" variant="success" url={url} body={{ action: "activate" }} title={`Activate ${name}?`} confirmLabel="Activate" confirmVariant="success" />}
      {status === "ACTIVE" && <ConfirmAction label="Suspend" url={url} body={{ action: "suspend" }} title={`Suspend ${name}?`} description="The vendor can sign in but cannot make changes or receive new assignments." confirmLabel="Suspend" />}
      {["ACTIVE", "SUSPENDED"].includes(status) && <ConfirmAction label="Deactivate" url={url} body={{ action: "deactivate" }} title={`Deactivate ${name}?`} description="The vendor will be signed out and unable to sign in." confirmLabel="Deactivate" confirmVariant="danger" />}
      <ConfirmAction label="Delete" icon={<Icon name="trash" className="size-3.5" />} variant="ghost" method="DELETE" url={`/api/vendors/${id}`} redirectTo="/vendors" title={`Delete ${name}?`} description="The vendor is removed from lists, its account is disabled and its candidates become direct. The record and its VND ID are retained and never reused." confirmLabel="Delete" confirmVariant="danger" />
    </>
  );
}

export function AddTeamMember({ vendorId }: { vendorId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Parameters<Parameters<typeof CandidatePicker>[0]["onChange"]>[0]>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Icon name="plus" className="size-3.5" />Link existing candidate</Button>;
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    setError(null);
    const r = await api("POST", `/api/vendors/${vendorId}/team`, { candidateId: sel.id, action: "add" });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setOpen(false);
    setSel(null);
    router.refresh();
  };
  return (
    <div className="w-full space-y-3 border-b border-slate-100 p-4">
      <CandidatePicker value={sel} onChange={setSel} status="" filter={(c) => !c.vendor} placeholder="Search candidates without a vendor…" />
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button size="sm" onClick={save} loading={busy} disabled={!sel}>Link to vendor</Button>
      </div>
    </div>
  );
}
