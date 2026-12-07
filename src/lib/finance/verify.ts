/**
 * Read-only financial consistency check. Recomputes, independently of the
 * stored totals, what every work record and payable should hold and reports
 * every difference. It never writes. Used by `npm run finance:verify`, after
 * a backup restore, and by the end-to-end test.
 */
import { Prisma, type RecipientType } from "@prisma/client";
import type { Db } from "../db";
import { PAYOUT_ELIGIBLE } from "../work/statuses";
import { calculateLine, round2 } from "./engine";
import { RateBook } from "./rates";

const ZERO = new Prisma.Decimal(0);
export interface FinanceIssue {
  kind: "payable" | "work" | "line";
  code: string;
  field: string;
  stored: string;
  expected: string;
}

export async function verifyFinance(db: Db, opts: { projectIds?: string[] } = {}) {
  const issues: FinanceIssue[] = [];
  const notes: string[] = [];
  const projects = opts.projectIds ?? (await db.project.findMany({ select: { id: true } })).map((p) => p.id);
  let workChecked = 0, payablesChecked = 0;

  for (const projectId of projects) {
    const book = await RateBook.load(db, [projectId]);
    const works = await db.workRecord.findMany({ where: { projectId }, include: { language: { select: { name: true } }, workType: { select: { name: true } } } });
    const lines = await db.payoutLine.findMany({ where: { projectId, status: { in: ["CALCULATED", "INCLUDED"] } } });
    const recalcAdj = new Set((await db.adjustment.findMany({ where: { projectId, type: "RECALCULATION", status: "PENDING_APPROVAL" }, select: { workRecordId: true } })).map((a) => a.workRecordId));
    for (const w of works) {
      workChecked++;
      const eligible = PAYOUT_ELIGIBLE.includes(w.status);
      const client = calculateLine(w, "CLIENT", book, null);
      if (eligible && w.clientAmount !== null) {
        client.amount = round2(w.clientAmount);
        client.issue = null;
      }
      const clientBase = eligible ? (w.clientAmount ?? (client.issue ? null : client.amount)) : null;
      // Vendor work: TSB owes the candidate nothing (the vendor pays its own team).
      const candidate = w.vendorId ? { ...calculateLine(w, "CANDIDATE", book, clientBase), amount: ZERO, issue: null } : calculateLine(w, "CANDIDATE", book, clientBase);
      const expected: [RecipientType, ReturnType<typeof calculateLine>][] = [["CANDIDATE", candidate], ["CLIENT", client]];
      if (w.vendorId) expected.push(["VENDOR", calculateLine(w, "VENDOR", book, clientBase)]);
      const cache: Record<RecipientType, Prisma.Decimal> = { CANDIDATE: w.candidatePayout, VENDOR: w.vendorPayout, CLIENT: w.clientBillable };
      for (const [r, c] of expected) {
        if (!cache[r].equals(c.amount)) issues.push({ kind: "work", code: w.code, field: `${r.toLowerCase()} payout (cached)`, stored: cache[r].toFixed(2), expected: c.amount.toFixed(2) });
        const live = lines.find((l) => l.workRecordId === w.id && l.recipientType === r);
        const liveAmount = live?.amount ?? ZERO;
        if (!liveAmount.equals(c.amount)) {
          // An approved/paid payable is never rewritten: the difference waits in a RECALCULATION adjustment.
          if (recalcAdj.has(w.id)) notes.push(`${w.code} ${r.toLowerCase()}: line ${liveAmount.toFixed(2)} vs rates ${c.amount.toFixed(2)}, covered by a pending recalculation adjustment`);
          else if (live?.status === "INCLUDED" && !(await isOpenPayable(db, live.payableId))) notes.push(`${w.code} ${r.toLowerCase()}: settled at ${liveAmount.toFixed(2)}; current rates give ${c.amount.toFixed(2)} (approved adjustment history applies)`);
          else issues.push({ kind: "line", code: w.code, field: `${r.toLowerCase()} payout line`, stored: liveAmount.toFixed(2), expected: c.amount.toFixed(2) });
        }
        if (live && live.rate && live.unit && !["FIXED_AMOUNT", "PERCENTAGE"].includes(live.unit) && !live.issue && !round2(live.quantity.mul(live.rate)).equals(live.amount))
          issues.push({ kind: "line", code: w.code, field: `${r.toLowerCase()} quantity × rate`, stored: live.amount.toFixed(2), expected: round2(live.quantity.mul(live.rate)).toFixed(2) });
      }
    }

    const payables = await db.payable.findMany({ where: { projectId } });
    for (const p of payables) {
      payablesChecked++;
      const [inc, adjs, paid] = await Promise.all([
        db.payoutLine.aggregate({ where: { payableId: p.id, status: "INCLUDED" }, _sum: { amount: true } }),
        db.adjustment.findMany({ where: { payableId: p.id, status: "APPROVED" }, select: { type: true, amount: true } }),
        db.paymentTransaction.aggregate({ where: { payableId: p.id }, _sum: { amount: true } }),
      ]);
      let adjustmentsTotal = ZERO, deductionsTotal = ZERO, advancesTotal = ZERO;
      for (const a of adjs) {
        if (a.type === "DEDUCTION") deductionsTotal = deductionsTotal.add(a.amount.abs());
        else if (a.type === "ADVANCE") advancesTotal = advancesTotal.add(a.amount.abs());
        else adjustmentsTotal = adjustmentsTotal.add(a.amount);
      }
      const gross = inc._sum.amount ?? ZERO;
      const finalPayable = gross.add(adjustmentsTotal).sub(deductionsTotal).sub(advancesTotal);
      const paidAmount = paid._sum.amount ?? ZERO;
      const exp = { grossAmount: gross, adjustmentsTotal, deductionsTotal, advancesTotal, finalPayable, paidAmount, pendingAmount: finalPayable.sub(paidAmount) };
      for (const [k, v] of Object.entries(exp)) {
        const s = (p as unknown as Record<string, Prisma.Decimal>)[k];
        if (!s.equals(v)) issues.push({ kind: "payable", code: p.code, field: k, stored: s.toFixed(2), expected: v.toFixed(2) });
      }
      const expStatus = ["CANCELLED", "ON_HOLD"].includes(p.status) ? p.status : paidAmount.gt(0) && paidAmount.gte(finalPayable) ? "PAID" : paidAmount.gt(0) ? "PARTIALLY_PAID" : null;
      if (expStatus && expStatus !== p.status) issues.push({ kind: "payable", code: p.code, field: "status", stored: p.status, expected: expStatus });
      if (!expStatus && ["PAID", "PARTIALLY_PAID"].includes(p.status)) issues.push({ kind: "payable", code: p.code, field: "status", stored: p.status, expected: "no payment recorded" });
    }
  }
  return { ok: issues.length === 0, workChecked, payablesChecked, issues, notes };
}

async function isOpenPayable(db: Db, payableId: string | null) {
  if (!payableId) return true;
  const p = await db.payable.findUnique({ where: { id: payableId }, select: { status: true } });
  return !p || p.status === "PENDING";
}
