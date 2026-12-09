/**
 * End-to-end business workflow through the real services, with the database
 * checked after every step:
 * registration → approval → vendor → project → bulk assignment → external IDs →
 * initial report → unmapped resolution → QC report → rework → final approval →
 * rate calculation → payables → partial and full payments → reports, dashboards,
 * search, notifications → independent financial verification.
 */
import { Prisma } from "@prisma/client";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { verifyFinance } from "@/lib/finance/verify";
import { toCsv } from "@/lib/imports/files";
import type { Actor } from "@/lib/rbac";
import { buildCatalogReport, exportCatalogReport } from "@/lib/reports/catalog";
import { registerCandidate } from "@/lib/services/auth";
import { changeCandidateStatus, createCandidate } from "@/lib/services/candidates";
import { dashboardStats } from "@/lib/services/dashboard";
import { resolveUnmapped, unmappedQueue } from "@/lib/services/external-ids";
import { generatePayables, getPayable, payableAction, recordPayment } from "@/lib/services/finance";
import { confirmImport, createImport, validateImport } from "@/lib/services/imports";
import { assignVendor, createProject } from "@/lib/services/projects";
import { confirmReport, createReport, validateReport } from "@/lib/services/reports";
import { globalSearch } from "@/lib/services/search";
import { createVendor } from "@/lib/services/vendors";
import { qcAction } from "@/lib/services/work";
import { actorFor, candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

const today = new Date().toISOString().slice(0, 10);
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

async function settle<T extends { status: string }>(read: () => Promise<T>, busy: string[], timeoutMs = 60_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const r = await read();
    if (!busy.includes(r.status)) return r;
    if (Date.now() - start > timeoutMs) throw new Error(`still ${r.status}`);
    await new Promise((res) => setTimeout(res, 150));
  }
}
const waitImport = (id: string) => settle(() => prisma.assignmentImport.findUniqueOrThrow({ where: { id } }), ["PROCESSING", "VALIDATING", "QUEUED"]);
const waitReport = (id: string) => settle(() => prisma.clientReport.findUniqueOrThrow({ where: { id } }), ["PROCESSING", "VALIDATING", "QUEUED"]);

describe("end-to-end business workflow (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor, pm: Actor, fin1: Actor, fin2: Actor, candActor: Actor, vendorActor: Actor;
  let c1: { id: string; code: string }, c2: { id: string; code: string };
  let vendor: { id: string; code: string };
  let project: { id: string; code: string };
  let initialReportId = "";
  const work: Record<string, string> = {};

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    admin = await makeUser("ADMIN");
    pm = await makeUser("PROJECT_MANAGER");
    fin1 = await makeUser("FINANCE");
    fin2 = await makeUser("FINANCE");
  }, 60_000);

  it("1. candidate self-registers, gets a permanent ID, and is approved", async () => {
    const reg = await registerCandidate(candidateInput(refs.hi.id, { languageIds: [refs.hi.id, refs.en.id], password: "Secur3pass" }), { ip: "e2e" });
    expect(reg.code).toMatch(/^CAND-\d{4,}$/);
    const row = await prisma.candidate.findUniqueOrThrow({ where: { code: reg.code } });
    expect(row.status).toBe("PENDING_APPROVAL");
    expect(await prisma.notification.count({ where: { userId: admin.id, type: "candidate.registered" } })).toBe(1);
    await changeCandidateStatus(admin, row.id, { action: "approve" });
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("ACTIVE");
    c1 = { id: row.id, code: row.code };
    candActor = await actorFor(row.userId!);
  });

  it("2. vendor partner and a vendor candidate are created", async () => {
    const v = await createVendor(admin, vendorInput());
    vendor = { id: v.vendor.id, code: v.vendor.code };
    expect(vendor.code).toMatch(/^VND-\d{4,}$/);
    vendorActor = await actorFor((await prisma.vendor.findUniqueOrThrow({ where: { id: vendor.id } })).userId!);
    const c = await createCandidate(admin, candidateInput(refs.hi.id, { vendorId: vendor.id }));
    c2 = { id: c.candidate.id, code: c.candidate.code };
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: c2.id } })).vendorId).toBe(vendor.id);
  });

  it("3. project is created with a manager and rates; the manager is notified", async () => {
    // Only the Super Admin sets client billing rates, so the owner creates the project.
    const p = await createProject(await makeUser("SUPER_ADMIN"), {
      name: "E2E Speech", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id, refs.en.id], workTypeIds: [refs.wt.id], managerIds: [pm.id],
      candidateRate: 500, vendorRate: 100, clientBillingRate: 900, status: "ACTIVE",
    });
    project = { id: p.id, code: p.code };
    expect(project.code).toMatch(/^TSB-PRJ-\d{4,}$/);
    await assignVendor(admin, project.id, { vendorId: vendor.id });
    expect(await prisma.notification.count({ where: { userId: pm.id, type: "project.manager_assigned" } })).toBe(1);
  });

  it("4. bulk assignment: valid rows persist with ASN IDs and external IDs; the bad row fails alone", async () => {
    const csv = toCsv([
      ["Project ID", "Candidate ID", "External Candidate ID", "Language", "Work Type", "Vendor ID", "Assignment Date"],
      [project.code, c1.code, "EXT-A1", "Hindi", "Transcription", "", today],
      [project.code, c2.code, "EXT-B1", "Hindi", "Transcription", vendor.code, today],
      [project.code, "CAND-999999", "EXT-X", "Hindi", "Transcription", "", today],
    ]);
    const up = await createImport(admin, { name: "e2e-assign.csv", buffer: csv }, { mode: "CREATE" });
    await validateImport(admin, up.import.id, { mapping: up.mapping, mode: "CREATE" });
    await confirmImport(admin, up.import.id);
    const imp = await waitImport(up.import.id);
    expect(imp).toMatchObject({ status: "PARTIALLY_SUCCESSFUL", successCount: 2, failedCount: 1 });
    const asg = await prisma.candidateAssignment.findMany({ where: { projectId: project.id }, orderBy: { code: "asc" } });
    expect(asg.map((a) => a.externalCandidateId).sort()).toEqual(["EXT-A1", "EXT-B1"]);
    expect(asg.every((a) => /^ASN-\d{5,}$/.test(a.code))).toBe(true);
    expect(asg.find((a) => a.externalCandidateId === "EXT-B1")!.vendorId).toBe(vendor.id);
    expect(await prisma.externalIdMappingHistory.count({ where: { assignment: { projectId: project.id }, action: "CREATED" } })).toBe(2);
    expect(await prisma.assignmentImportRow.count({ where: { importId: imp.id, status: "FAILED" } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: admin.id, type: "import.partial_failure" } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: candActor.id, type: "assignment.created" } })).toBe(1);
  }, 60_000);

  it("5. initial client report creates work; an unknown external ID is queued, not guessed", async () => {
    const csv = toCsv([
      ["Worker ID", "Language", "Hours Worked", "Work Date", "Task ID"],
      ["EXT-A1", "Hindi", "8", "2027-03-01", "T-1"],
      ["EXT-B1", "Hindi", "6", "2027-03-01", "T-1"],
      ["NEW-EN", "English", "4", "2027-03-01", "T-1"],
    ]);
    const up = await createReport(pm, { name: "e2e-initial.csv", buffer: csv }, { projectId: project.id, reportType: "INITIAL_WORK" });
    await validateReport(pm, up.report.id, { mapping: up.report.columnMapping });
    await confirmReport(pm, up.report.id);
    const r = await waitReport(up.report.id);
    expect(r).toMatchObject({ successCount: 2, unmappedCount: 1, failedCount: 0 });
    initialReportId = r.id;
    const recs = await prisma.workRecord.findMany({ where: { projectId: project.id }, include: { assignment: true } });
    expect(recs).toHaveLength(2);
    for (const w of recs) work[w.assignment.externalCandidateId!] = w.id;
    expect(recs.every((w) => w.status === "SUBMITTED")).toBe(true);
    expect((await unmappedQueue(pm, {})).items.map((i) => i.externalCandidateId)).toEqual(["NEW-EN"]);
    expect(await prisma.notification.count({ where: { userId: pm.id, type: "mapping.required" } })).toBeGreaterThanOrEqual(1);
    // The original file is preserved byte-for-byte.
    const file = await prisma.reportFile.findFirstOrThrow({ where: { report: { id: r.id } } });
    expect(Buffer.from(file.content).equals(csv)).toBe(true);
  }, 60_000);

  it("6. admin resolves the unmapped ID; only that row is re-processed", async () => {
    const res = await resolveUnmapped(admin, { action: "create", projectId: project.id, externalCandidateId: "NEW-EN", candidateId: c1.id, languageId: refs.en.id, workTypeId: refs.wt.id });
    expect(res).toMatchObject({ rows: 1, requeued: 1 });
    const r = await waitReport(initialReportId);
    expect(r.unmappedCount).toBe(0);
    const en = await prisma.workRecord.findFirstOrThrow({ where: { projectId: project.id, assignment: { externalCandidateId: "NEW-EN" } } });
    expect(en.submittedQty.toString()).toBe("4");
    work["NEW-EN"] = en.id;
    const rows = await prisma.clientReportRow.findMany({ where: { reportId: initialReportId, status: "SUCCESS" } });
    expect(rows.filter((x) => x.attempts === 1)).toHaveLength(2);
  }, 60_000);

  it("7. QC report approves work; rework cycle and final approval run through QC actions", async () => {
    const csv = toCsv([
      ["Worker ID", "Approved Hours", "Status", "Work Date", "Task ID"],
      ["EXT-A1", "8", "Approved", "2027-03-01", "T-1"],
      ["EXT-B1", "6", "Approved", "2027-03-01", "T-1"],
    ]);
    const up = await createReport(pm, { name: "e2e-qc.csv", buffer: csv }, { projectId: project.id, reportType: "QC" });
    await validateReport(pm, up.report.id, { mapping: { externalCandidateId: "Worker ID", approvedQty: "Approved Hours", status: "Status", workDate: "Work Date", taskRef: "Task ID" } });
    await confirmReport(pm, up.report.id);
    expect(await waitReport(up.report.id)).toMatchObject({ status: "COMPLETED", updatedCount: 2 });
    expect((await prisma.workRecord.findUniqueOrThrow({ where: { id: work["EXT-A1"] } })).status).toBe("APPROVED");
    // Nothing is payable before final approval.
    expect(await prisma.payoutLine.count({ where: { projectId: project.id, amount: { gt: 0 } } })).toBe(0);

    // Rework on the English record (candidate is notified), then approval.
    await qcAction(pm, work["NEW-EN"], { action: "require_rework", quantity: 1, remarks: "Fix speaker labels" });
    expect(await prisma.notification.count({ where: { userId: candActor.id, type: "work.rework_required" } })).toBe(1);
    await qcAction(pm, work["NEW-EN"], { action: "submit_rework", quantity: 1 });
    await qcAction(pm, work["NEW-EN"], { action: "approve_rework", quantity: 1 });

    await qcAction(admin, work["EXT-A1"], { action: "final_approve", quantity: 7.5 });
    await qcAction(admin, work["EXT-B1"], { action: "final_approve", quantity: 6 });
    await qcAction(admin, work["NEW-EN"], { action: "final_approve", quantity: 4 });
    const recs = await prisma.workRecord.findMany({ where: { projectId: project.id } });
    expect(recs.every((w) => w.status === "FINAL_APPROVED")).toBe(true);
    expect(recs.reduce((a, w) => a.add(w.finalApprovedQty), D(0)).toString()).toBe("17.5");
    expect(await prisma.workStatusHistory.count({ where: { workRecordId: work["NEW-EN"] } })).toBeGreaterThanOrEqual(4);
    expect(await prisma.notification.count({ where: { userId: candActor.id, type: "work.final_approved" } })).toBe(2);
  }, 60_000);

  it("8. payouts are calculated from final-approved quantities and project rates", async () => {
    const line = (id: string, r: "CANDIDATE" | "VENDOR" | "CLIENT") => prisma.payoutLine.findFirst({ where: { workRecordId: id, recipientType: r, status: { in: ["CALCULATED", "INCLUDED"] } } });
    expect((await line(work["EXT-A1"], "CANDIDATE"))!.amount.toString()).toBe("3750"); // 7.5 × 500
    expect((await line(work["EXT-A1"], "CLIENT"))!.amount.toString()).toBe("6750"); // 7.5 × 900
    expect(await line(work["EXT-A1"], "VENDOR")).toBeNull(); // direct candidate
    expect(await line(work["EXT-B1"], "CANDIDATE")).toBeNull(); // vendor candidate: the vendor pays them, not TSB
    expect((await line(work["EXT-B1"], "VENDOR"))!.amount.toString()).toBe("600"); // 6 × 100
    expect((await line(work["NEW-EN"], "CANDIDATE"))!.amount.toString()).toBe("2000"); // 4 × 500
  });

  it("9. payables are generated and approved (maker-checker); partial and full payments settle them", async () => {
    const gen = await generatePayables(fin1, { projectId: project.id });
    expect(gen.payables).toBe(2); // the direct candidate and the vendor; the vendor's candidate is the vendor's to pay
    const p1 = await prisma.payable.findFirstOrThrow({ where: { candidateId: c1.id } });
    expect(await prisma.payable.count({ where: { candidateId: c2.id } })).toBe(0);
    const pv = await prisma.payable.findFirstOrThrow({ where: { vendorId: vendor.id } });
    expect([p1.grossAmount, pv.grossAmount].map(String)).toEqual(["5750", "600"]);
    for (const p of [p1, pv]) await payableAction(fin2, p.id, { action: "approve" });

    await recordPayment(fin1, p1.id, { amount: "3000", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "E2E-UTR-1" });
    const d = await getPayable(fin1, p1.id);
    expect(d.status).toBe("PARTIALLY_PAID");
    expect([d.paidAmount, d.pendingAmount].map(String)).toEqual(["3000", "2750"]);
    expect(await prisma.notification.count({ where: { userId: candActor.id, type: "payment.completed" } })).toBe(1);

    await recordPayment(fin1, pv.id, { amount: "600", paymentDate: today, method: "BANK_TRANSFER", transactionReference: "E2E-UTR-2" });
    expect((await getPayable(fin1, pv.id)).status).toBe("PAID");
    // Audit keeps references masked.
    const a = await prisma.auditLog.findFirstOrThrow({ where: { action: "payment.recorded", entityId: p1.id } });
    expect(JSON.stringify(a.after)).not.toContain("E2E-UTR-1");
  });

  it("10. reports, dashboards and search agree with the database and respect roles", async () => {
    const cw = await buildCatalogReport(admin, "candidate-work", { projectId: project.id });
    const finalIdx = cw.columns.indexOf("Final approved");
    expect(cw.totals![finalIdx]).toBe("17.50");
    const payIdx = cw.columns.indexOf("Candidate payout");
    expect(cw.totals![payIdx]).toBe("5750.00"); // TSB-paid candidate payouts only (3,750 + 2,000)
    // Vendor sees only its own candidate, and no client billing.
    const vw = await buildCatalogReport(vendorActor, "candidate-work", {});
    expect(vw.rows.map((r) => r[0])).toEqual([c2.code]);
    expect(vw.columns).not.toContain("Client billable");
    await expect(buildCatalogReport(vendorActor, "candidate-payouts", {})).rejects.toMatchObject({ status: 403 });
    await expect(buildCatalogReport(candActor, "candidate-work", {})).rejects.toMatchObject({ status: 403 });
    const errs = await buildCatalogReport(admin, "import-errors", {});
    expect(errs.rows.some((r) => r[0] === "Bulk assignment" && /CAND-999999|not found/i.test(r.join(" ")))).toBe(true);

    const pending = await buildCatalogReport(fin1, "pending-payments", { projectId: project.id });
    expect(JSON.stringify(pending.rows)).toContain("2750.00");
    for (const fmt of ["csv", "xlsx", "pdf"]) {
      const f = await exportCatalogReport(admin, "project-work", fmt, {});
      expect(f.buffer.length).toBeGreaterThan(100);
      if (fmt === "pdf") expect(Buffer.from(f.buffer).subarray(0, 4).toString()).toBe("%PDF");
    }

    const cd = await dashboardStats(candActor);
    if (cd.kind !== "candidate" || !("money" in cd)) throw new Error("candidate dashboard missing");
    expect([cd.money.earned, cd.money.paid].map((x) => D(x).toString())).toEqual(["5750", "3000"]);
    const vd = await dashboardStats(vendorActor);
    if (vd.kind !== "vendor" || !("money" in vd)) throw new Error("vendor dashboard missing");
    expect(D(vd.money.paid).toString()).toBe("600");

    const s = await globalSearch(admin, { q: "EXT-A1" });
    expect(s.groups.find((g) => g.key === "assignments")!.items).toHaveLength(1);
    const sv = await globalSearch(vendorActor, { q: "EXT-A1" });
    expect(sv.groups.find((g) => g.key === "assignments")).toBeUndefined();
    expect(sv.groups.find((g) => g.key === "payments")).toBeUndefined();
  }, 60_000);

  it("11. independent verification: every stored payout and payable matches a full recalculation", async () => {
    const v = await verifyFinance(prisma, { projectIds: [project.id] });
    expect(v.issues).toEqual([]);
    expect(v).toMatchObject({ ok: true, workChecked: 3, payablesChecked: 2 }); // no candidate payable for the vendor's candidate
    const tx = await prisma.paymentTransaction.aggregate({ where: { payable: { projectId: project.id } }, _sum: { amount: true } });
    const paid = await prisma.payable.aggregate({ where: { projectId: project.id }, _sum: { paidAmount: true, pendingAmount: true } });
    expect(tx._sum.amount!.toString()).toBe("3600"); // 3,000 to the direct candidate + 600 to the vendor
    expect(paid._sum.paidAmount!.toString()).toBe("3600");
    expect(paid._sum.pendingAmount!.toString()).toBe("2750");
    // History is append-only.
    await expect(prisma.paymentTransaction.deleteMany({ where: { payable: { projectId: project.id } } })).rejects.toThrow(/append-only/);
  });
});
