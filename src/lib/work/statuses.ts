import type { WorkStatus } from "@prisma/client";

export const WORK_STATUSES: WorkStatus[] = [
  "SUBMITTED", "UNDER_REVIEW", "QC_PENDING", "APPROVED", "PARTIALLY_APPROVED", "REWORK_REQUIRED", "REWORK_SUBMITTED",
  "REWORK_APPROVED", "REJECTED", "FINAL_APPROVED", "PAYMENT_PENDING", "PAYMENT_PROCESSING", "PAID", "ON_HOLD", "ADJUSTED",
];

/** Allowed manual (QC action) transitions. ON_HOLD resumes to the status it was held from. */
export const QC_TRANSITIONS: Record<WorkStatus, WorkStatus[]> = {
  SUBMITTED: ["UNDER_REVIEW", "QC_PENDING", "APPROVED", "PARTIALLY_APPROVED", "REJECTED", "REWORK_REQUIRED", "ON_HOLD"],
  UNDER_REVIEW: ["QC_PENDING", "APPROVED", "PARTIALLY_APPROVED", "REJECTED", "REWORK_REQUIRED", "ON_HOLD"],
  QC_PENDING: ["UNDER_REVIEW", "APPROVED", "PARTIALLY_APPROVED", "REJECTED", "REWORK_REQUIRED", "ON_HOLD"],
  APPROVED: ["FINAL_APPROVED", "REWORK_REQUIRED", "ADJUSTED", "ON_HOLD"],
  PARTIALLY_APPROVED: ["FINAL_APPROVED", "REWORK_REQUIRED", "ADJUSTED", "ON_HOLD"],
  REWORK_REQUIRED: ["REWORK_SUBMITTED", "REJECTED", "ON_HOLD"],
  REWORK_SUBMITTED: ["UNDER_REVIEW", "REWORK_APPROVED", "REWORK_REQUIRED", "REJECTED", "ON_HOLD"],
  REWORK_APPROVED: ["FINAL_APPROVED", "ADJUSTED", "ON_HOLD"],
  REJECTED: ["REWORK_REQUIRED", "ADJUSTED", "ON_HOLD"],
  FINAL_APPROVED: ["PAYMENT_PENDING", "ADJUSTED", "ON_HOLD"],
  PAYMENT_PENDING: ["PAYMENT_PROCESSING", "ADJUSTED", "ON_HOLD"],
  PAYMENT_PROCESSING: ["PAID", "PAYMENT_PENDING", "ON_HOLD"],
  PAID: ["ADJUSTED"],
  ON_HOLD: [], // resume → previous status (see work service)
  ADJUSTED: ["FINAL_APPROVED", "PAYMENT_PENDING", "ON_HOLD"],
};

/** Statuses whose final-approved quantity is eligible for payout. */
export const PAYOUT_ELIGIBLE: WorkStatus[] = ["FINAL_APPROVED", "PAYMENT_PENDING", "PAYMENT_PROCESSING", "PAID", "ADJUSTED"];

/** Records in these states are settled money; client reports may not change them (use an adjustment). */
export const REPORT_LOCKED: WorkStatus[] = ["PAYMENT_PROCESSING", "PAID"];

const ALIASES: Record<string, WorkStatus> = {
  submitted: "SUBMITTED", new: "SUBMITTED", delivered: "SUBMITTED", completed: "SUBMITTED", done: "SUBMITTED",
  underreview: "UNDER_REVIEW", inreview: "UNDER_REVIEW", reviewing: "UNDER_REVIEW",
  qcpending: "QC_PENDING", pending: "QC_PENDING", pendingqc: "QC_PENDING", awaitingqc: "QC_PENDING",
  approved: "APPROVED", accepted: "APPROVED", passed: "APPROVED", pass: "APPROVED", ok: "APPROVED", qcpassed: "APPROVED",
  partiallyapproved: "PARTIALLY_APPROVED", partial: "PARTIALLY_APPROVED", partiallyaccepted: "PARTIALLY_APPROVED", partialpass: "PARTIALLY_APPROVED",
  reworkrequired: "REWORK_REQUIRED", rework: "REWORK_REQUIRED", sentbackforrework: "REWORK_REQUIRED", needsrework: "REWORK_REQUIRED",
  reworksubmitted: "REWORK_SUBMITTED", resubmitted: "REWORK_SUBMITTED",
  reworkapproved: "REWORK_APPROVED", reworkaccepted: "REWORK_APPROVED",
  rejected: "REJECTED", failed: "REJECTED", fail: "REJECTED", qcfailed: "REJECTED", declined: "REJECTED",
  finalapproved: "FINAL_APPROVED", final: "FINAL_APPROVED", finalaccepted: "FINAL_APPROVED", signedoff: "FINAL_APPROVED",
  paymentpending: "PAYMENT_PENDING", payable: "PAYMENT_PENDING", duepayment: "PAYMENT_PENDING",
  paymentprocessing: "PAYMENT_PROCESSING", processing: "PAYMENT_PROCESSING", inpayment: "PAYMENT_PROCESSING",
  paid: "PAID", settled: "PAID",
  onhold: "ON_HOLD", hold: "ON_HOLD", held: "ON_HOLD",
  adjusted: "ADJUSTED", adjustment: "ADJUSTED",
};

/** Normalises a client's status wording ("QC Passed", "Sent back for rework") to a WorkStatus; null if unknown. */
export function normaliseWorkStatus(v: string): WorkStatus | null {
  const k = v.toLowerCase().replace(/[^a-z]/g, "");
  if (!k) return null;
  if (ALIASES[k]) return ALIASES[k];
  const exact = WORK_STATUSES.find((s) => s.replace(/_/g, "").toLowerCase() === k);
  return exact ?? null;
}
