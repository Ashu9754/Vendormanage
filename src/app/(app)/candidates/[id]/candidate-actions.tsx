"use client";
import { ConfirmAction } from "@/components/ui/confirm";
import { Icon } from "@/components/icons";

export function CandidateActions({ id, status, name, canApprove, canDelete, canManageTeam = false }: { id: string; status: string; name: string; canApprove: boolean; canDelete: boolean; canManageTeam?: boolean }) {
  const url = `/api/candidates/${id}/status`;
  return (
    <>
      {canApprove && status === "PENDING_APPROVAL" && (
        <>
          <ConfirmAction label="Approve" variant="success" url={url} body={{ action: "approve" }} title={`Approve ${name}?`} description="The candidate's account will be activated and they will be notified." confirmLabel="Approve" confirmVariant="success" />
          <ConfirmAction label="Reject" variant="danger" url={url} body={{ action: "reject" }} withReason title={`Reject ${name}?`} description="The registration will be rejected and the account disabled." confirmLabel="Reject" />
        </>
      )}
      {canApprove && status === "REJECTED" && <ConfirmAction label="Approve" variant="success" url={url} body={{ action: "approve" }} title={`Approve ${name}?`} confirmLabel="Approve" confirmVariant="success" />}
      {canApprove && (status === "INACTIVE" || status === "RESTRICTED") && <ConfirmAction label="Activate" variant="success" url={url} body={{ action: "activate" }} title={`Activate ${name}?`} description="Full access will be restored." confirmLabel="Activate" confirmVariant="success" />}
      {canApprove && status === "ACTIVE" && <ConfirmAction label="Restrict" url={url} body={{ action: "restrict" }} withReason title={`Restrict ${name}?`} description="They can still sign in and view their data but cannot make changes." confirmLabel="Restrict" />}
      {canApprove && ["ACTIVE", "RESTRICTED"].includes(status) && <ConfirmAction label="Deactivate" url={url} body={{ action: "deactivate" }} withReason title={`Deactivate ${name}?`} description="They will be signed out and unable to sign in until reactivated." confirmLabel="Deactivate" confirmVariant="danger" />}
      {canManageTeam && status === "INACTIVE" && <ConfirmAction label="Reactivate" variant="success" url={url} body={{ action: "activate" }} title={`Reactivate ${name}?`} description="They can sign in and work again." confirmLabel="Reactivate" confirmVariant="success" />}
      {canManageTeam && ["ACTIVE", "PENDING_APPROVAL"].includes(status) && <ConfirmAction label="Deactivate" url={url} body={{ action: "deactivate" }} withReason title={`Deactivate ${name}?`} description="They will be signed out and unable to sign in until you reactivate them." confirmLabel="Deactivate" confirmVariant="danger" />}
      {canDelete && <ConfirmAction label="Delete" icon={<Icon name="trash" className="size-3.5" />} variant="ghost" method="DELETE" url={`/api/candidates/${id}`} redirectTo="/candidates" title={`Delete ${name}?`} description="The profile is removed from lists and the account disabled. The record and its permanent ID are retained for audit and the ID is never reused." confirmLabel="Delete" confirmVariant="danger" />}
    </>
  );
}
