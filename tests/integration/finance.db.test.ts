import { Prisma } from "@prisma/client";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { nextCode } from "@/lib/ids";
import type { Actor } from "@/lib/rbac";
import { createCandidate } from "@/lib/services/candidates";
import {
  batchAction, createAdjustment, createBatch, createRate, decideAdjustment, financeDashboard, generatePayables, getPayable,
  listPayables, payableAction, recordBatchPayments, recordPayment, retireRate,
} from "@/lib/services/finance";
import { assignCandidate, assignVendor, createProject } from "@/lib/services/projects";
import { createVendor } from "@/lib/services/vendors";
import { qcAction } from "@/lib/services/work";
import { actorFor, candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

const today = new Date().toISOString().slice(0, 10);

describe("finance: rates, payouts, payments, adjustments, batches (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor, fin1: Actor, fin2: Actor, pm: Actor, candActor: Actor;
  let bn: { id: string };
  let project: { id: string; code: string };
  let c1: { id: string }, c2: { id: string };
  let vendor: { id: string };
  let a1hi: { id: string }, a1bn: { id: string }, a2hi: { id: string }, avhi: { id: string };
  let cv: { id: string };
  let p1 = "";

  /** Creates an approved work record and final-approves it through the real QC action (which runs the payout engine). */
  async function finalWork(assignmentId: string, date: string, qty: string, opts: { unit?: "HOURS" | "UNITS"; final?: string } = {}) {
    const a = await prisma.candidateAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
    const w = await prisma.workRecord.create({
      data: {
        code: await nextCode(prisma, "work"), assignmentId, projectId: a.projectId, candidateId: a.candidateId, vendorId: a.vendorId, languageId: a.languageId, workTypeId: a.workTypeId,
        workDate: new Date(`${date}T00:00:00Z`), unit: opts.unit ?? "HOURS", submittedQty: qty, approvedQty: qty, status: "APPROVED",
      },
    });
    await qcAction(admin, w.id, { action: "final_approve", quantity: opts.final ?? qty });
    return w;
  }
  const line = (workRecordId: string, recipientType: "CANDIDATE" | "VENDOR" | "CLIENT") => prisma.payoutLine.findFirstOrThrow({ where: { workRecordId, recipientType, status: { in: ["CALCULATED", "INCLUDED"] } } });

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    bn = await prisma.language.create({ data: { name: "Bengali", code: "bn" } });
    admin = await makeUser("ADMIN");
    fin1 = await makeUser("FINANCE");
    fin2 = await makeUser("FINANCE");
    pm = await makeUser("PROJECT_MANAGER");
    // Only the Super Admin sets client billing rates, so the owner creates the project.
    const p = await createProject(await makeUser("SUPER_ADMIN"), {
      name: "Payout project", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id, bn.id, refs.en.id], workTypeIds: [refs.wt.id], managerIds: [admin.id],
      candidateRate: 500, vendorRate: 100, clientBillingRate: 900, status: "ACTIVE",
    });
    project = { id: p.id, code: p.code };
    const v = await createVendor(admin, vendorInput());
    vendor = { id: v.vendor.id };
    await assignVendor(admin, project.id, { vendorId: vendor.id });
    const x = await createCandidate(admin, candidateInput(refs.hi.id));
    const y = await createCandidate(admin, candidateInput(refs.hi.id));
    const z = await createCandidate(admin, candidateInput(refs.hi.id, { vendorId: vendor.id }));
    c1 = { id: x.candidate.id };
    c2 = { id: y.candidate.id };
    cv = { id: z.candidate.id };
    candActor = await actorFor((await prisma.candidate.findUniqueOrThrow({ where: { id: c1.id } })).userId!);
    const asg = (candidateId: string, languageId: string, ext: string) => assignCandidate(admin, project.id, { candidateId, languageId, workTypeId: refs.wt.id, externalCandidateId: ext });
    a1hi = await asg(c1.id, refs.hi.id, "HIN-1");
    a1bn = await asg(c1.id, bn.id, "BEN-1");
    a2hi = await asg(c2.id, refs.hi.id, "HIN-2");
    avhi = await asg(cv.id, refs.hi.id, "HIN-V");
    // Language-specific candidate rates (the brief's example).
    await createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "600", projectId: project.id, languageId: refs.hi.id, effectiveFrom: "2027-01-01" });
    await createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "650", projectId: project.id, languageId: bn.id, effectiveFrom: "2027-01-01" });
  }, 120_000);

  it("calculates payouts from final-approved work only: Hindi 5 h × ₹600 + Bengali 6 h × ₹650 = ₹6,900", async () => {
    // Not final-approved yet → nothing is payable.
    const pending = await prisma.workRecord.create({ data: { code: await nextCode(prisma, "work"), assignmentId: a1hi.id, projectId: project.id, candidateId: c1.id, languageId: refs.hi.id, workTypeId: refs.wt.id, workDate: new Date("2027-01-03T00:00:00Z"), submittedQty: 9, approvedQty: 9, status: "APPROVED" } });
    await qcAction(admin, pending.id, { action: "hold", remarks: "awaiting client" });
    expect(await prisma.payoutLine.count({ where: { workRecordId: pending.id } })).toBe(0);

    const hi = await finalWork(a1hi.id, "2027-01-05", "5");
    const bnw = await finalWork(a1bn.id, "2027-01-05", "6");
    expect((await line(hi.id, "CANDIDATE")).amount.toString()).toBe("3000");
    expect((await line(bnw.id, "CANDIDATE")).amount.toString()).toBe("3900");
    expect((await line(hi.id, "CLIENT")).amount.toString()).toBe("4500"); // 5 × project client rate 900
    expect(await prisma.payoutLine.count({ where: { workRecordId: hi.id, recipientType: "VENDOR" } })).toBe(0); // direct candidate

    const gen = await generatePayables(fin1, { projectId: project.id });
    expect(gen.payables).toBe(1);
    const p = await prisma.payable.findFirstOrThrow({ where: { candidateId: c1.id } });
    expect(p.grossAmount.toString()).toBe("6900");
    expect(p).toMatchObject({ recipientType: "CANDIDATE", status: "PENDING", vendorId: null });
    expect(p.finalPayable.toString()).toBe("6900");
    expect(p.code).toMatch(/^PAY-\d{5,}$/);
    // Approval locks the payable's contents: later work goes to a new payable.
    await payableAction(fin2, p.id, { action: "approve" });
    p1 = p.id;
  });

  it("keeps candidate and vendor payouts in separate financial records; TSB pays a vendor's candidate through the vendor only", async () => {
    const w = await finalWork(a2hi.id, "2027-01-06", "5");
    expect((await line(w.id, "CANDIDATE")).amount.toString()).toBe("3000"); // Hindi language rate
    expect(await prisma.payoutLine.count({ where: { workRecordId: w.id, recipientType: "VENDOR" } })).toBe(0); // direct candidate
    const vw = await finalWork(avhi.id, "2027-01-06", "5");
    expect((await line(vw.id, "VENDOR")).amount.toString()).toBe("500"); // project default vendor rate 100
    // TSB owes the vendor's candidate nothing: the vendor sets and pays their rate.
    expect(await prisma.payoutLine.count({ where: { workRecordId: vw.id, recipientType: "CANDIDATE", status: { in: ["CALCULATED", "INCLUDED"] } } })).toBe(0);
    await generatePayables(fin1, { projectId: project.id });
    expect(await prisma.payable.count({ where: { candidateId: cv.id } })).toBe(0);
    const cand = await prisma.payable.findFirstOrThrow({ where: { candidateId: c2.id } });
    const vend = await prisma.payable.findFirstOrThrow({ where: { vendorId: vendor.id } });
    expect(cand.id).not.toBe(vend.id);
    expect(cand).toMatchObject({ recipientType: "CANDIDATE", vendorId: null });
    expect(vend).toMatchObject({ recipientType: "VENDOR", candidateId: null });
    expect(cand.grossAmount.toString()).toBe("3000");
    expect(vend.grossAmount.toString()).toBe("500");
    // The database refuses a payable for both.
    await expect(prisma.payable.create({ data: { code: await nextCode(prisma, "payable"), recipientType: "CANDIDATE", candidateId: c2.id, vendorId: vendor.id, projectId: project.id } })).rejects.toThrow(/payable_single_recipient/);
  });

  it("resolves the most specific rate by effective date and preserves rate history", async () => {
    const vb = await createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "700", projectId: project.id, languageId: refs.hi.id, effectiveFrom: "2027-02-01" });
    const old = await prisma.rateCard.findFirstOrThrow({ where: { projectId: project.id, languageId: refs.hi.id, amount: 600 } });
    expect(old.effectiveTo?.toISOString().slice(0, 10)).toBe("2027-01-31");
    expect(vb.card.replacesId).toBe(old.id);
    const feb = await finalWork(a1hi.id, "2027-02-02", "2");
    expect((await line(feb.id, "CANDIDATE")).amount.toString()).toBe("1400");
    // January work keeps the January rate.
    const jan = await prisma.workRecord.findFirstOrThrow({ where: { assignmentId: a1hi.id, workDate: new Date("2027-01-05T00:00:00Z") } });
    expect((await line(jan.id, "CANDIDATE")).amount.toString()).toBe("3000");
    // Assignment-specific beats language-specific.
    await createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "720.5", projectId: project.id, assignmentId: a1hi.id, effectiveFrom: "2027-02-01" });
    expect((await line(feb.id, "CANDIDATE")).amount.toString()).toBe("1441");
    // Overlap for the same scope starting earlier is refused; cards are immutable.
    await expect(createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "1", projectId: project.id, languageId: refs.hi.id, effectiveFrom: "2027-01-15" })).rejects.toMatchObject({ status: 409 });
    await expect(prisma.rateCard.update({ where: { id: old.id }, data: { amount: 1 } })).rejects.toThrow(/immutable/);
    // Unit mismatch and missing rates are flagged, never paid.
    const units = await finalWork(a1bn.id, "2027-02-03", "10", { unit: "UNITS" });
    expect((await line(units.id, "CANDIDATE")).issue).toMatch(/per approved hour but this work is measured in units/);
    const gen = await generatePayables(fin1, { projectId: project.id });
    expect(gen.linesMissingRates).toBeGreaterThanOrEqual(1);
    expect((await line(units.id, "CANDIDATE")).status).toBe("CALCULATED");
  });

  it("uses exact decimal arithmetic (half-up to paise, no floating point)", async () => {
    await createRate(fin1, { recipientType: "CANDIDATE", unit: "PER_APPROVED_HOUR", amount: "10.0050", projectId: project.id, languageId: refs.en.id, effectiveFrom: "2027-01-01" });
    const c3 = await createCandidate(admin, candidateInput(refs.en.id));
    const a3 = await assignCandidate(admin, project.id, { candidateId: c3.candidate.id, languageId: refs.en.id, workTypeId: refs.wt.id, externalCandidateId: "ENG-3" });
    const ws = await Promise.all(["0.1", "0.2", "3"].map((q, i) => finalWork(a3.id, `2027-01-1${i}`, q)));
    const amounts = await Promise.all(ws.map(async (w) => (await line(w.id, "CANDIDATE")).amount.toString()));
    expect(amounts).toEqual(["1", "2", "30.02"]); // 1.0005→1.00, 2.001→2.00, 30.015→30.02
    await generatePayables(fin1, { projectId: project.id, recipientType: "CANDIDATE" });
    const p = await prisma.payable.findFirstOrThrow({ where: { candidateId: c3.candidate.id } });
    expect(p.grossAmount.toString()).toBe("33.02");
  });

  it("supports partial payments (₹10,000 payable → ₹6,000 paid → ₹4,000 pending) and blocks overpayment", async () => {
    const p = await prisma.payable.findUniqueOrThrow({ where: { id: p1 } });
    expect(p.status).toBe("APPROVED");
    // The February work generated later sits on a separate, not-yet-approved payable that cannot be paid.
    const feb = await prisma.payable.findFirstOrThrow({ where: { candidateId: c1.id, status: "PENDING" } });
    await expect(recordPayment(fin1, feb.id, { amount: "100", paymentDate: today, method: "CASH" })).rejects.toThrow(/approved payments/);
    // 6,900 + approved ₹3,100 rework adjustment = 10,000 (maker-checker enforced).
    const adj = await createAdjustment(fin1, { type: "REWORK", amount: "3100", reason: "Extra rework hours agreed with client", adjustmentDate: today, projectId: project.id, recipientType: "CANDIDATE", candidateId: c1.id, payableId: p.id });
    await expect(decideAdjustment(fin1, adj.id, { decision: "approve" })).rejects.toMatchObject({ status: 403 });
    await decideAdjustment(fin2, adj.id, { decision: "approve" });
    let d = await getPayable(fin1, p.id);
    expect(d.status).toBe("ADJUSTED");
    expect(d.adjustmentsTotal.toString()).toBe("3100");
    expect(d.finalPayable.toString()).toBe("10000");

    await recordPayment(fin1, p.id, { amount: "6000", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "UTR-0001" });
    d = await getPayable(fin1, p.id);
    expect(d).toMatchObject({ status: "PARTIALLY_PAID" });
    expect(d.paidAmount.toString()).toBe("6000");
    expect(d.pendingAmount.toString()).toBe("4000");
    await expect(recordPayment(fin1, p.id, { amount: "4000.01", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "UTR-0002" })).rejects.toThrow(/exceeds the pending amount 4000.00/);
    await recordPayment(fin1, p.id, { amount: "4000", paymentDate: today, method: "UPI", transactionReference: "UPI-777" });
    d = await getPayable(fin1, p.id);
    expect(d).toMatchObject({ status: "PAID" });
    expect(d.pendingAmount.toString()).toBe("0");
    expect(d.transactions.map((t) => t.amount.toString())).toEqual(["6000", "4000"]);
    // The database itself refuses an overpaid payable and edits to transactions.
    await expect(prisma.payable.update({ where: { id: p.id }, data: { paidAmount: 10001, pendingAmount: -1 } })).rejects.toThrow(/payable_no_overpayment/);
    await expect(prisma.paymentTransaction.update({ where: { id: d.transactions[0].id }, data: { amount: 1 } })).rejects.toThrow(/append-only/);
  });

  it("rejects duplicate transactions and makes retries idempotent, even under concurrency", async () => {
    const p = await prisma.payable.findFirstOrThrow({ where: { candidateId: c2.id } });
    await payableAction(fin2, p.id, { action: "approve" });
    await expect(recordPayment(fin1, p.id, { amount: "10", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "UTR-0001" })).rejects.toMatchObject({ status: 409 });
    const first = await recordPayment(fin1, p.id, { amount: "1000", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "UTR-5000", idempotencyKey: "click-1" });
    const again = await recordPayment(fin1, p.id, { amount: "1000", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "UTR-5000", idempotencyKey: "click-1" });
    expect(again).toMatchObject({ duplicate: true });
    expect(again.transaction.id).toBe(first.transaction.id);
    // Pending is 2,000: two concurrent ₹1,500 payments → exactly one succeeds.
    const res = await Promise.allSettled([
      recordPayment(fin1, p.id, { amount: "1500", paymentDate: today, method: "CASH", remarks: "a" }),
      recordPayment(fin2, p.id, { amount: "1500", paymentDate: today, method: "CASH", remarks: "b" }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const d = await getPayable(fin1, p.id);
    expect(d.paidAmount.toString()).toBe("2500");
    expect(d.pendingAmount.toString()).toBe("500");
  });

  it("recalculates when final approval changes: unpaid totals update with history; paid amounts are never rewritten", async () => {
    // Vendor payable is still PENDING → updated in place (with a revision and the old line kept).
    const vw = await prisma.workRecord.findFirstOrThrow({ where: { assignmentId: avhi.id } });
    const vend = await prisma.payable.findFirstOrThrow({ where: { vendorId: vendor.id } });
    await qcAction(admin, vw.id, { action: "adjust", finalApprovedQty: 4, remarks: "Client re-measured audio" });
    const vAfter = await prisma.payable.findUniqueOrThrow({ where: { id: vend.id } });
    expect(vAfter.grossAmount.toString()).toBe("400");
    const vLines = await prisma.payoutLine.findMany({ where: { workRecordId: vw.id, recipientType: "VENDOR" }, orderBy: { version: "asc" } });
    expect(vLines.map((l) => [l.version, l.status, l.amount.toString()])).toEqual([[1, "SUPERSEDED", "500"], [2, "INCLUDED", "400"]]);
    expect(await prisma.payableRevision.count({ where: { payableId: vend.id, reason: { contains: "Recalculated" } } })).toBe(1);

    // Candidate payable already has payments → untouched; a RECALCULATION adjustment is raised instead.
    const w = await prisma.workRecord.findFirstOrThrow({ where: { assignmentId: a2hi.id } });
    await qcAction(admin, w.id, { action: "adjust", finalApprovedQty: 4, remarks: "Client re-measured audio" });
    const cand = await prisma.payable.findFirstOrThrow({ where: { candidateId: c2.id } });
    expect(cand.grossAmount.toString()).toBe("3000");
    const adj = await prisma.adjustment.findFirstOrThrow({ where: { workRecordId: w.id, type: "RECALCULATION", candidateId: c2.id } });
    expect(adj).toMatchObject({ status: "PENDING_APPROVAL" });
    expect(adj.amount.toString()).toBe("-600"); // 4 h × 600 = 2,400 vs 3,000 already approved
    const pendLine = await prisma.payoutLine.findFirstOrThrow({ where: { workRecordId: w.id, recipientType: "CANDIDATE", status: "PENDING_ADJUSTMENT" } });
    expect(pendLine.amount.toString()).toBe("2400");
    // Recalculating again with the same inputs does not duplicate the adjustment.
    const { recalculateProjectPayouts } = await import("@/lib/services/work");
    await recalculateProjectPayouts(project.id);
    expect(await prisma.adjustment.count({ where: { workRecordId: w.id, type: "RECALCULATION", status: "PENDING_APPROVAL" } })).toBe(1);
    // Approval applies it to the open payable: 3,000 − 600 = 2,400 payable, 2,500 already paid → refused (would overpay).
    await expect(decideAdjustment(fin1, adj.id, { decision: "approve" })).rejects.toThrow(/overpaid/);
    const stillPaid = await getPayable(fin1, cand.id);
    expect(stillPaid.paidAmount.toString()).toBe("2500");
    expect(stillPaid.transactions).toHaveLength(2);
  });

  it("runs payment batches: one recipient type, maker-checker approval, payments, statement-ready totals", async () => {
    const vend = await prisma.payable.findFirstOrThrow({ where: { vendorId: vendor.id } });
    await payableAction(fin1, vend.id, { action: "approve" });
    const candOpen = await prisma.payable.findFirstOrThrow({ where: { candidateId: c2.id } });
    await expect(createBatch(fin1, { name: "Mixed", recipientType: "VENDOR", payableIds: [vend.id, candOpen.id] })).rejects.toThrow(/batched separately/);
    const b = await createBatch(fin1, { name: "Vendor payouts Jan", recipientType: "VENDOR", payableIds: [vend.id] });
    expect(b.totalAmount.toString()).toBe("400");
    await expect(createBatch(fin2, { name: "Dup", recipientType: "VENDOR", payableIds: [vend.id] })).rejects.toThrow(/another open batch/);
    await expect(batchAction(fin1, b.id, { action: "approve" })).rejects.toMatchObject({ status: 403 });
    await batchAction(fin2, b.id, { action: "approve" });
    expect((await prisma.payable.findUniqueOrThrow({ where: { id: vend.id } })).status).toBe("PROCESSING");
    const r = await recordBatchPayments(fin1, b.id, { paymentDate: today, method: "BANK_TRANSFER", items: b.items.map((i) => ({ itemId: i.id, transactionReference: "UTR-VB-1" })) });
    expect(r.results.every((x) => x.ok)).toBe(true);
    expect(r.batch.status).toBe("COMPLETED");
    expect(r.batch.paidAmount.toString()).toBe("400");
    expect((await prisma.payable.findUniqueOrThrow({ where: { id: vend.id } })).status).toBe("PAID");
    // Re-submitting the batch payment is a no-op (idempotent per item).
    const again = await recordBatchPayments(fin1, b.id, { paymentDate: today, method: "BANK_TRANSFER", items: b.items.map((i) => ({ itemId: i.id, transactionReference: "UTR-VB-1" })) }).catch((e) => e);
    expect(String(again.message ?? "")).toMatch(/approved batches/);
    expect(await prisma.paymentTransaction.count({ where: { batchId: b.id } })).toBe(1);
  });

  it("restricts finance to Finance/Admin and reports dashboard totals that match the database", async () => {
    await expect(listPayables(pm, {})).rejects.toMatchObject({ status: 403 });
    await expect(listPayables(candActor, {})).rejects.toMatchObject({ status: 403 });
    await expect(createRate(pm, { recipientType: "CANDIDATE", unit: "PER_TASK", amount: "1", projectId: project.id, effectiveFrom: "2027-01-01" })).rejects.toMatchObject({ status: 403 });
    const dash = await financeDashboard(fin1);
    const paid = await prisma.paymentTransaction.aggregate({ _sum: { amount: true } });
    expect(dash.totalPaid).toBe(paid._sum.amount!.toString());
    const pend = await prisma.payable.aggregate({ where: { status: { not: "CANCELLED" } }, _sum: { pendingAmount: true } });
    expect(new Prisma.Decimal(dash.pendingTotal).equals(pend._sum.pendingAmount!)).toBe(true);
    expect(dash.pendingAdjustments).toBeGreaterThanOrEqual(1);
    // Retiring a rate recalculates affected work: the assignment override goes away → back to the language rate.
    const ov = await prisma.rateCard.findFirstOrThrow({ where: { assignmentId: a1hi.id, status: "ACTIVE" } });
    await retireRate(fin1, ov.id);
    const feb = await prisma.workRecord.findFirstOrThrow({ where: { assignmentId: a1hi.id, workDate: new Date("2027-02-02T00:00:00Z") } });
    expect((await line(feb.id, "CANDIDATE")).amount.toString()).toBe("1400");
  });

  it("generates every finance report from database records and exports CSV, XLSX and PDF", async () => {
    const { buildFinanceReport, exportFinanceReport, FINANCE_REPORTS } = await import("@/lib/finance/reports");
    const cand = await buildFinanceReport(fin1, "candidate-payouts", {});
    const db = await prisma.payable.aggregate({ where: { recipientType: "CANDIDATE", status: { not: "CANCELLED" } }, _sum: { finalPayable: true, paidAmount: true, pendingAmount: true } });
    const col = (name: string) => cand.columns.indexOf(name);
    expect(cand.totals![col("Final payable")]).toBe(db._sum.finalPayable!.toFixed(2));
    expect(cand.totals![col("Paid")]).toBe(db._sum.paidAmount!.toFixed(2));
    expect(cand.totals![col("Pending")]).toBe(db._sum.pendingAmount!.toFixed(2));
    const hist = await buildFinanceReport(fin1, "payment-history", {});
    const paid = await prisma.paymentTransaction.aggregate({ _sum: { amount: true }, _count: { _all: true } });
    expect(hist.rows).toHaveLength(paid._count._all);
    expect(hist.totals!.at(-1)).toBe(paid._sum.amount!.toFixed(2));
    expect(hist.rows.every((r) => !r.includes("UTR-0001"))).toBe(true); // references are masked
    const batch = await prisma.paymentBatch.findFirstOrThrow();
    for (const type of Object.keys(FINANCE_REPORTS)) {
      for (const format of ["csv", "xlsx", "pdf"]) {
        const out = await exportFinanceReport(fin1, type, format, { batchId: batch.id });
        expect(out.buffer.length).toBeGreaterThan(100);
        if (format === "pdf") expect(out.buffer.subarray(0, 5).toString()).toBe("%PDF-");
        if (format === "xlsx") expect(out.buffer[0]).toBe(0x50);
      }
    }
    await expect(buildFinanceReport(pm, "payment-history", {})).rejects.toMatchObject({ status: 403 });
  });
});
