/**
 * Automatic payout calculation.
 *
 * For every work record and recipient (candidate, vendor if any, client) the
 * engine computes one payout line from ELIGIBLE final-approved work only.
 *
 * Vendor work (the record has a vendor): TSB pays the VENDOR only. TSB owes the
 * candidate nothing (their candidate line is zero); what the vendor pays its
 * candidate is the vendor's own `teamRate`, cached on the record as `teamPayout`
 * and never part of TSB's payables.
 *
 *
 *   per-hour / per-unit rates   amount = finalApprovedQty × rate
 *   FIXED_AMOUNT                amount = rate (once per eligible work record)
 *   PERCENTAGE                  amount = rate% × client amount for the record
 *
 * All arithmetic uses Prisma.Decimal (decimal.js); each line is rounded half-up
 * to 2 dp. Floats are never used for money.
 *
 * Lines are immutable. When the inputs change (final approval, status, rates):
 *   • line not yet on a payable          → superseded by a new version
 *   • line on a still-PENDING payable    → superseded, payable totals recomputed (revision kept)
 *   • line on an approved / paid payable → NOT touched; a RECALCULATION adjustment for the
 *                                          difference is raised for finance approval
 * so completed payments are never silently rewritten.
 */
import { Prisma, type PayableStatus, type RecipientType } from "@prisma/client";
import type { Tx } from "../db";
import { BadRequest } from "../errors";
import { nextCode } from "../ids";
import { PAYOUT_ELIGIBLE } from "../work/statuses";
import { RateBook, UNIT_LABEL, unitCompatible } from "./rates";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);
export const round2 = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

type WorkRow = Prisma.WorkRecordGetPayload<{ include: { language: { select: { name: true } }; workType: { select: { name: true } } } }>;

export interface LineCalc {
  quantity: Prisma.Decimal;
  amount: Prisma.Decimal;
  rateCardId: string | null;
  unit: Prisma.PayoutLineCreateInput["unit"];
  rate: Prisma.Decimal | null;
  currency: string;
  issue: string | null;
}

/** Pure calculation for one recipient (client amount needed first for percentage rates). */
export function calculateLine(w: WorkRow, recipient: RecipientType, book: RateBook, clientAmount: Prisma.Decimal | null): LineCalc {
  const eligible = PAYOUT_ELIGIBLE.includes(w.status);
  const card = book.resolve(recipient, { projectId: w.projectId, languageId: w.languageId, workTypeId: w.workTypeId, assignmentId: w.assignmentId, workDate: w.workDate });
  const base: LineCalc = { quantity: eligible ? w.finalApprovedQty : ZERO, amount: ZERO, rateCardId: card?.id ?? null, unit: card?.unit ?? null, rate: card?.amount ?? null, currency: card?.currency ?? "INR", issue: null };
  if (!eligible) return base;
  if (!card) return { ...base, issue: `No active ${recipient.toLowerCase()} rate for ${w.language.name} · ${w.workType.name} on ${w.workDate.toISOString().slice(0, 10)}` };
  if (!unitCompatible(card.unit, w.unit))
    return { ...base, issue: `Rate ${card.code} is ${UNIT_LABEL[card.unit]} but this work is measured in ${w.unit.toLowerCase()}` };
  let amount: Prisma.Decimal;
  if (card.unit === "FIXED_AMOUNT") amount = card.amount;
  else if (card.unit === "PERCENTAGE") {
    if (clientAmount === null) return { ...base, issue: `Rate ${card.code} is a percentage of the client amount, which is not available for this work` };
    amount = clientAmount.mul(card.amount).div(100);
  } else amount = w.finalApprovedQty.mul(card.amount);
  return { ...base, amount: round2(amount) };
}

const OPEN_PAYABLE: PayableStatus[] = ["PENDING"];

/** Recomputes a payable's totals from its lines, approved adjustments and transactions; records a revision when they change. */
export async function recomputePayable(tx: Tx, payableId: string, reason: string, actorId: string | null) {
  await tx.$queryRaw`SELECT id FROM "Payable" WHERE id = ${payableId} FOR UPDATE`;
  const p = await tx.payable.findUniqueOrThrow({ where: { id: payableId } });
  const [lines, adjs, paid] = await Promise.all([
    tx.payoutLine.aggregate({ where: { payableId, status: "INCLUDED" }, _sum: { amount: true } }),
    tx.adjustment.findMany({ where: { payableId, status: "APPROVED" }, select: { type: true, amount: true } }),
    tx.paymentTransaction.aggregate({ where: { payableId }, _sum: { amount: true } }),
  ]);
  const gross = lines._sum.amount ?? ZERO;
  let adjustmentsTotal = ZERO, deductionsTotal = ZERO, advancesTotal = ZERO;
  for (const a of adjs) {
    if (a.type === "DEDUCTION") deductionsTotal = deductionsTotal.add(a.amount.abs());
    else if (a.type === "ADVANCE") advancesTotal = advancesTotal.add(a.amount.abs());
    else adjustmentsTotal = adjustmentsTotal.add(a.amount);
  }
  const finalPayable = gross.add(adjustmentsTotal).sub(deductionsTotal).sub(advancesTotal);
  const paidAmount = paid._sum.amount ?? ZERO;
  if (paidAmount.gt(Prisma.Decimal.max(finalPayable, ZERO)))
    throw BadRequest(`This change would leave ${p.code} overpaid (paid ${paidAmount}, payable ${finalPayable}). Record a recovery adjustment on a future payable instead.`);
  let status: PayableStatus = p.status;
  if (!["CANCELLED", "ON_HOLD"].includes(p.status)) {
    if (paidAmount.gt(0) && paidAmount.gte(finalPayable)) status = "PAID";
    else if (paidAmount.gt(0)) status = "PARTIALLY_PAID";
    else if (p.status === "PAID" || p.status === "PARTIALLY_PAID") status = "APPROVED";
  }
  const next = { grossAmount: gross, adjustmentsTotal, deductionsTotal, advancesTotal, finalPayable, paidAmount, pendingAmount: finalPayable.sub(paidAmount), status };
  const snap = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(next).map((k) => [k, o[k]?.toString() ?? null]));
  const before = snap(p as unknown as Record<string, unknown>);
  const after = snap(next as unknown as Record<string, unknown>);
  if (JSON.stringify(before) === JSON.stringify(after)) return p;
  const u = await tx.payable.update({ where: { id: payableId }, data: next });
  await tx.payableRevision.create({ data: { payableId, reason, before, after, actorId } });
  return u;
}

/**
 * Recalculates every recipient line for one work record and refreshes the
 * record's cached payout figures. Must run inside the transaction that changed
 * the work record (or the rates).
 */
export async function recalcWorkFinance(tx: Tx, workRecordId: string, opts: { actorId: string | null; reason: string }) {
  await tx.$queryRaw`SELECT id FROM "WorkRecord" WHERE id = ${workRecordId} FOR UPDATE`;
  const w = await tx.workRecord.findUniqueOrThrow({ where: { id: workRecordId }, include: { language: { select: { name: true } }, workType: { select: { name: true } }, assignment: { select: { teamRate: true } } } });
  const book = await RateBook.load(tx, [w.projectId]);

  const client = calculateLine(w, "CLIENT", book, null);
  // The client-reported amount is authoritative for billing when present.
  if (PAYOUT_ELIGIBLE.includes(w.status) && w.clientAmount !== null) {
    client.amount = round2(w.clientAmount);
    client.issue = null;
  }
  const clientBase = PAYOUT_ELIGIBLE.includes(w.status) ? (w.clientAmount ?? (client.issue ? null : client.amount)) : null;
  const eligible = PAYOUT_ELIGIBLE.includes(w.status);
  // Vendor work: TSB owes the candidate nothing; the vendor pays its own team.
  const candidate: LineCalc = w.vendorId
    ? { quantity: ZERO, amount: ZERO, rateCardId: null, unit: null, rate: null, currency: client.currency, issue: null }
    : calculateLine(w, "CANDIDATE", book, clientBase);
  const calcs: [RecipientType, LineCalc][] = [["CANDIDATE", candidate], ["CLIENT", client]];
  if (w.vendorId) calcs.push(["VENDOR", calculateLine(w, "VENDOR", book, clientBase)]);

  for (const [recipientType, c] of calcs) await applyLine(tx, w, recipientType, c, opts);
  // A vendor removed from the work record: its live vendor line goes to zero through the same path.
  if (!w.vendorId) {
    const stale = await tx.payoutLine.findFirst({ where: { workRecordId, recipientType: "VENDOR", status: { in: ["CALCULATED", "INCLUDED"] } } });
    if (stale) await applyLine(tx, w, "VENDOR", { quantity: ZERO, amount: ZERO, rateCardId: null, unit: null, rate: null, currency: stale.currency, issue: null }, opts, stale.vendorId);
  }

  const get = (r: RecipientType) => calcs.find((x) => x[0] === r)?.[1];
  await tx.workRecord.update({
    where: { id: workRecordId },
    data: {
      eligibleQty: eligible ? w.finalApprovedQty : ZERO,
      candidatePayout: get("CANDIDATE")?.amount ?? ZERO,
      teamPayout: w.vendorId && eligible && w.assignment.teamRate ? round2(w.finalApprovedQty.mul(w.assignment.teamRate)) : ZERO,
      vendorPayout: get("VENDOR")?.amount ?? ZERO,
      clientBillable: get("CLIENT")?.amount ?? ZERO,
      payoutCalculatedAt: new Date(),
    },
  });
}

async function applyLine(tx: Tx, w: WorkRow, recipientType: RecipientType, c: LineCalc, opts: { actorId: string | null; reason: string }, vendorOverride?: string | null) {
  const live = await tx.payoutLine.findFirst({ where: { workRecordId: w.id, recipientType, status: { in: ["CALCULATED", "INCLUDED"] } }, include: { payable: { select: { id: true, status: true } } } });
  const same = (l: { amount: Prisma.Decimal; quantity: Prisma.Decimal; rateCardId: string | null; issue: string | null }) =>
    l.amount.equals(c.amount) && l.quantity.equals(c.quantity) && l.rateCardId === c.rateCardId && (l.issue ?? null) === c.issue;
  const nothingOwed = c.amount.isZero() && !c.issue && c.quantity.isZero();

  const base = {
    workRecordId: w.id, recipientType, candidateId: w.candidateId, vendorId: recipientType === "VENDOR" ? (vendorOverride ?? w.vendorId) : null,
    projectId: w.projectId, assignmentId: w.assignmentId, languageId: w.languageId, workTypeId: w.workTypeId, workDate: w.workDate,
    quantity: c.quantity, rateCardId: c.rateCardId, unit: c.unit, rate: c.rate, amount: c.amount, currency: c.currency, issue: c.issue,
    reason: opts.reason, createdById: opts.actorId,
  };

  if (!live) {
    if (nothingOwed) return; // nothing earned, nothing to record
    // Baseline for previously-settled work: the last INCLUDED line + approved recalculation adjustments.
    const settled = await settledBaseline(tx, w.id, recipientType);
    if (settled) return raiseRecalcAdjustment(tx, w, recipientType, c, settled, base, opts);
    await tx.payoutLine.create({ data: { ...base, status: "CALCULATED", version: 1 } });
    return;
  }
  if (same(live)) return;

  if (live.status === "CALCULATED" || recipientType === "CLIENT") {
    await tx.payoutLine.update({ where: { id: live.id }, data: { status: "SUPERSEDED" } });
    if (!nothingOwed) await tx.payoutLine.create({ data: { ...base, status: "CALCULATED", version: live.version + 1, supersedesId: live.id } });
    return;
  }
  // INCLUDED on a payable
  if (live.payable && OPEN_PAYABLE.includes(live.payable.status)) {
    await tx.payoutLine.update({ where: { id: live.id }, data: { status: "SUPERSEDED" } });
    if (!nothingOwed && !c.issue)
      await tx.payoutLine.create({ data: { ...base, status: "INCLUDED", payableId: live.payableId, version: live.version + 1, supersedesId: live.id } });
    else if (c.issue) await tx.payoutLine.create({ data: { ...base, status: "CALCULATED", version: live.version + 1, supersedesId: live.id } });
    await recomputePayable(tx, live.payableId!, `Recalculated ${w.code}: ${opts.reason}`, opts.actorId);
    return;
  }
  // Approved / processing / paid payable: never rewrite it.
  const settled = await settledBaseline(tx, w.id, recipientType);
  await raiseRecalcAdjustment(tx, w, recipientType, c, settled ?? { amount: live.amount, payableId: live.payableId, lineVersion: live.version, lineId: live.id }, base, opts);
}

interface Settled {
  amount: Prisma.Decimal;
  payableId: string | null;
  lineVersion: number;
  lineId: string;
}

async function settledBaseline(tx: Tx, workRecordId: string, recipientType: RecipientType): Promise<Settled | null> {
  const included = await tx.payoutLine.findFirst({ where: { workRecordId, recipientType, status: "INCLUDED", payable: { status: { notIn: ["PENDING", "CANCELLED"] } } }, orderBy: { version: "desc" } });
  if (!included) return null;
  const adj = await tx.adjustment.aggregate({ where: { workRecordId, type: "RECALCULATION", status: "APPROVED", ...(recipientType === "VENDOR" ? { vendorId: { not: null } } : { candidateId: { not: null }, vendorId: null }) }, _sum: { amount: true } });
  const last = await tx.payoutLine.findFirst({ where: { workRecordId, recipientType }, orderBy: { version: "desc" } });
  return { amount: included.amount.add(adj._sum.amount ?? 0), payableId: included.payableId, lineVersion: last?.version ?? included.version, lineId: included.id };
}

async function raiseRecalcAdjustment(tx: Tx, w: WorkRow, recipientType: RecipientType, c: LineCalc, settled: Settled, base: Prisma.PayoutLineUncheckedCreateInput, opts: { actorId: string | null; reason: string }) {
  // Withdraw any earlier, still-unapproved recalculation for this work item (superseded by this one).
  const pendingLines = await tx.payoutLine.findMany({ where: { workRecordId: w.id, recipientType, status: "PENDING_ADJUSTMENT", adjustment: { status: "PENDING_APPROVAL" } } });
  if (pendingLines.length === 1 && pendingLines[0].amount.equals(c.amount) && (pendingLines[0].issue ?? null) === c.issue && pendingLines[0].quantity.equals(c.quantity)) return; // unchanged
  for (const l of pendingLines) {
    await tx.payoutLine.update({ where: { id: l.id }, data: { status: "SUPERSEDED" } });
    if (l.adjustmentId) await tx.adjustment.update({ where: { id: l.adjustmentId }, data: { status: "REJECTED", decisionNote: "Superseded by a newer recalculation" } });
  }
  const target = c.issue ? settled.amount : c.amount;
  const delta = target.sub(settled.amount);
  if (delta.isZero()) return;
  const adj = await tx.adjustment.create({
    data: {
      code: await nextCode(tx, "adjustment"), type: "RECALCULATION", amount: delta, reason: `${w.code}: approved work changed after payment approval (${opts.reason}). Previously ${settled.amount}, now ${target}.`,
      adjustmentDate: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), projectId: w.projectId, recipientType,
      candidateId: recipientType === "VENDOR" ? null : w.candidateId, vendorId: recipientType === "VENDOR" ? base.vendorId ?? null : null,
      workRecordId: w.id, status: "PENDING_APPROVAL", createdById: null,
    },
  });
  await tx.payoutLine.create({ data: { ...base, status: "PENDING_ADJUSTMENT", adjustmentId: adj.id, version: settled.lineVersion + 1, supersedesId: settled.lineId } });
}
