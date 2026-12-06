/**
 * Work-record engine shared by the report processor and QC actions.
 * Every change writes a revision (previous → current values) and, when the
 * status moves, a status-history event. Payouts are recalculated in the same
 * transaction, so a record is never left with stale eligible amounts.
 */
import { Prisma, type ReportType, type WorkStatus, type WorkUnit } from "@prisma/client";
import type { Tx } from "../db";
import { nextCode } from "../ids";
import { recalcWorkFinance } from "../finance/engine";
import { PAYOUT_ELIGIBLE, REPORT_LOCKED } from "./statuses";

export const QTY_FIELDS = ["submittedQty", "approvedQty", "rejectedQty", "reworkQty", "finalApprovedQty"] as const;
export type QtyField = (typeof QTY_FIELDS)[number];

/** Values a report row may carry. `undefined` = column absent/blank → existing value kept. */
export interface WorkValues {
  unit?: WorkUnit;
  submittedQty?: number;
  approvedQty?: number;
  rejectedQty?: number;
  reworkQty?: number;
  finalApprovedQty?: number;
  clientAmount?: number;
  status?: WorkStatus;
  qcRemarks?: string;
  approvalDate?: Date;
}

export interface Rates {
  candidateRate: Prisma.Decimal;
  vendorRate: Prisma.Decimal;
  clientBillingRate: Prisma.Decimal;
}

export class WorkConflict extends Error {
  constructor(public field: string, message: string) {
    super(message);
  }
}

const D = (n: number | string | Prisma.Decimal) => new Prisma.Decimal(n);
const ZERO = D(0);

type RecordState = {
  status: WorkStatus;
  vendorId: string | null;
  finalApprovedQty: Prisma.Decimal;
  clientAmount: Prisma.Decimal | null;
};

export function computePayout(r: RecordState, rates: Rates) {
  const eligible = PAYOUT_ELIGIBLE.includes(r.status);
  const eligibleQty = eligible ? r.finalApprovedQty : ZERO;
  return {
    eligibleQty,
    candidatePayout: eligibleQty.mul(rates.candidateRate).toDecimalPlaces(2),
    vendorPayout: r.vendorId ? eligibleQty.mul(rates.vendorRate).toDecimalPlaces(2) : ZERO,
    clientBillable: eligible ? (r.clientAmount ?? eligibleQty.mul(rates.clientBillingRate)).toDecimalPlaces(2) : ZERO,
    payoutCalculatedAt: new Date(),
  };
}

/** Status a new record gets when the report row has no status column. */
function defaultStatus(type: ReportType, v: WorkValues): WorkStatus {
  switch (type) {
    case "INITIAL_WORK":
      return "SUBMITTED";
    case "QC": {
      if (v.approvedQty !== undefined && v.submittedQty !== undefined) {
        if (v.approvedQty === 0 && (v.rejectedQty ?? 0) > 0) return "REJECTED";
        if (v.approvedQty >= v.submittedQty) return "APPROVED";
        if (v.approvedQty > 0) return "PARTIALLY_APPROVED";
      }
      return "QC_PENDING";
    }
    case "REWORK":
      return "REWORK_SUBMITTED";
    case "FINAL_APPROVAL":
      return "FINAL_APPROVED";
    case "PAYMENT":
      return "PAYMENT_PENDING";
    case "FINAL_SETTLEMENT":
      return "PAID";
  }
}

/** Quantity consistency on the merged record. */
function checkQuantities(m: Record<QtyField, Prisma.Decimal>) {
  if (m.submittedQty.gt(0)) {
    if (m.approvedQty.add(m.rejectedQty).gt(m.submittedQty))
      throw new WorkConflict("approvedQty", `Approved (${m.approvedQty}) + rejected (${m.rejectedQty}) exceed submitted (${m.submittedQty})`);
    if (m.finalApprovedQty.gt(m.submittedQty)) throw new WorkConflict("finalApprovedQty", `Final approved (${m.finalApprovedQty}) exceeds submitted (${m.submittedQty})`);
  }
}

const snapshot = (r: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, r[k] instanceof Prisma.Decimal ? (r[k] as Prisma.Decimal).toString() : r[k] instanceof Date ? (r[k] as Date).toISOString().slice(0, 10) : r[k] ?? null]));

export interface ApplyReportInput {
  report: { id: string; code: string; reportType: ReportType; ancestors: Set<string>; defaultUnit: WorkUnit };
  rowId: string;
  assignment: { id: string; projectId: string; candidateId: string; vendorId: string | null; languageId: string; workTypeId: string };
  workDate: Date;
  taskRef: string;
  values: WorkValues;
  rates?: Rates; // no longer used: payouts come from rate cards (finance engine)
  actorId: string;
}

/**
 * Applies one client-report row to its work record (create or update).
 * Never silently overwrites: if a DIFFERENT report of the same type already set
 * this record, the row is rejected unless this report is a declared new version
 * of that one. Settled (paid/processing) work cannot be changed by a report.
 */
export async function applyReportRow(tx: Tx, input: ApplyReportInput): Promise<{ outcome: "CREATED" | "UPDATED" | "DUPLICATE"; workRecord: { id: string; code: string } }> {
  const { report, assignment, values } = input;
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "WorkRecord" WHERE "assignmentId" = ${assignment.id} AND "workDate" = ${input.workDate} AND "taskRef" = ${input.taskRef} FOR UPDATE`;
  const existing = locked.length ? await tx.workRecord.findUniqueOrThrow({ where: { id: locked[0].id } }) : null;

  if (!existing) {
    const status = values.status ?? defaultStatus(report.reportType, values);
    const q = Object.fromEntries(QTY_FIELDS.map((f) => [f, D(values[f] ?? 0)])) as Record<QtyField, Prisma.Decimal>;
    checkQuantities(q);
    const clientAmount = values.clientAmount !== undefined ? D(values.clientAmount) : null;
    const created = await tx.workRecord.create({
      data: {
        code: await nextCode(tx, "work"),
        assignmentId: assignment.id, projectId: assignment.projectId, candidateId: assignment.candidateId, vendorId: assignment.vendorId,
        languageId: assignment.languageId, workTypeId: assignment.workTypeId,
        workDate: input.workDate, taskRef: input.taskRef, unit: values.unit ?? report.defaultUnit,
        ...q, clientAmount, status, qcRemarks: values.qcRemarks ?? null, approvalDate: values.approvalDate ?? null,
        reportRefs: { [report.reportType]: report.id },
      },
    });
    const after = snapshot(created as unknown as Record<string, unknown>, [...QTY_FIELDS, "clientAmount", "status", "qcRemarks", "approvalDate", "unit"]);
    await tx.workRecordRevision.create({ data: { workRecordId: created.id, source: "report", reportId: report.id, reportRowId: input.rowId, before: Prisma.DbNull, after, actorId: input.actorId } });
    await tx.workStatusHistory.create({ data: { workRecordId: created.id, fromStatus: null, toStatus: status, action: "report_import", reportId: report.id, actorId: input.actorId, remarks: `Created from ${report.code}` } });
    await recalcWorkFinance(tx, created.id, { actorId: input.actorId, reason: report.code });
    return { outcome: "CREATED", workRecord: created };
  }

  if (REPORT_LOCKED.includes(existing.status))
    throw new WorkConflict("status", `${existing.code} is ${existing.status.toLowerCase().replace("_", " ")}; client reports cannot change settled work — record an adjustment instead`);

  const refs = (existing.reportRefs ?? {}) as Record<string, string>;
  const prior = refs[report.reportType];
  if (prior && prior !== report.id && !report.ancestors.has(prior)) {
    const priorReport = await tx.clientReport.findUnique({ where: { id: prior }, select: { code: true } });
    throw new WorkConflict(
      "row",
      `${existing.code} was already reported in ${priorReport?.code ?? "another report"} (${report.reportType.replace("_", " ").toLowerCase()} report). Upload this file as a new version of ${priorReport?.code ?? "that report"} to change it.`,
    );
  }

  // Which provided values actually differ?
  const data: Prisma.WorkRecordUpdateInput = {};
  const changed: string[] = [];
  for (const f of QTY_FIELDS) {
    if (values[f] === undefined) continue;
    if (!existing[f].equals(values[f]!)) {
      data[f] = D(values[f]!);
      changed.push(f);
    }
  }
  if (values.clientAmount !== undefined && !(existing.clientAmount?.equals(values.clientAmount) ?? false)) {
    data.clientAmount = D(values.clientAmount);
    changed.push("clientAmount");
  }
  if (values.status && values.status !== existing.status) {
    data.status = values.status;
    changed.push("status");
  }
  if (values.qcRemarks !== undefined && values.qcRemarks !== (existing.qcRemarks ?? "")) {
    data.qcRemarks = values.qcRemarks;
    changed.push("qcRemarks");
  }
  if (values.approvalDate && existing.approvalDate?.getTime() !== values.approvalDate.getTime()) {
    data.approvalDate = values.approvalDate;
    changed.push("approvalDate");
  }
  if (values.unit && values.unit !== existing.unit) {
    data.unit = values.unit;
    changed.push("unit");
  }
  if (!changed.length) return { outcome: "DUPLICATE", workRecord: existing };

  const merged = Object.fromEntries(QTY_FIELDS.map((f) => [f, data[f] !== undefined ? D(data[f] as Prisma.Decimal) : existing[f]])) as Record<QtyField, Prisma.Decimal>;
  checkQuantities(merged);
  const status = (data.status as WorkStatus | undefined) ?? existing.status;
  const updated = await tx.workRecord.update({
    where: { id: existing.id },
    data: { ...data, reportRefs: { ...refs, [report.reportType]: report.id } },
  });
  await tx.workRecordRevision.create({
    data: {
      workRecordId: existing.id, source: "report", reportId: report.id, reportRowId: input.rowId, actorId: input.actorId,
      before: snapshot(existing as unknown as Record<string, unknown>, changed),
      after: snapshot(updated as unknown as Record<string, unknown>, changed),
    },
  });
  if (data.status)
    await tx.workStatusHistory.create({ data: { workRecordId: existing.id, fromStatus: existing.status, toStatus: status, action: "report_import", reportId: report.id, actorId: input.actorId, remarks: `Updated from ${report.code}` } });
  await recalcWorkFinance(tx, existing.id, { actorId: input.actorId, reason: report.code });
  return { outcome: "UPDATED", workRecord: updated };
}

/** Effective rates for an assignment: assignment override, else project rate. */
export function effectiveRates(
  a: { candidateRate: Prisma.Decimal | string | null; vendorRate: Prisma.Decimal | string | null; clientBillingRate: Prisma.Decimal | string | null },
  p: { candidateRate: Prisma.Decimal; vendorRate: Prisma.Decimal; clientBillingRate: Prisma.Decimal },
): Rates {
  return {
    candidateRate: a.candidateRate !== null ? D(a.candidateRate) : p.candidateRate,
    vendorRate: a.vendorRate !== null ? D(a.vendorRate) : p.vendorRate,
    clientBillingRate: a.clientBillingRate !== null ? D(a.clientBillingRate) : p.clientBillingRate,
  };
}
