import * as XLSX from "xlsx";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { toCsv } from "@/lib/imports/files";
import type { Actor } from "@/lib/rbac";
import { mappingHistory, resolveUnmapped, unmappedQueue } from "@/lib/services/external-ids";
import { assignCandidate, assignVendor, createProject, updateProject } from "@/lib/services/projects";
import { confirmReport, createReport, getReport, listReportRows, listTemplates, retryReport, saveTemplate, validateReport } from "@/lib/services/reports";
import { createVendor } from "@/lib/services/vendors";
import { getWorkRecord, qcAction, workSummary } from "@/lib/services/work";
import { makeDocx, makePdf } from "../fixtures/docs";
import { actorFor, candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";
import { createCandidate } from "@/lib/services/candidates";

async function waitForReport(id: string, timeoutMs = 120_000) {
  const start = Date.now();
  for (;;) {
    const r = await prisma.clientReport.findUniqueOrThrow({ where: { id } });
    const busy = await prisma.clientReportRun.count({ where: { reportId: id, status: { in: ["QUEUED", "RUNNING"] } } });
    if (!["PROCESSING", "VALIDATING"].includes(r.status) && busy === 0) return r;
    if (Date.now() - start > timeoutMs) throw new Error(`${r.code} still ${r.status}`);
    await new Promise((res) => setTimeout(res, 150));
  }
}

const xlsx = (rows: unknown[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Report");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
};

describe("client reports, external IDs, work & QC (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor, finance: Actor, otherPm: Actor;
  let bn: { id: string };
  let project: { id: string; code: string }, other: { id: string; code: string };
  let c1: { id: string; code: string; userId: string }, c2: { id: string; code: string };
  let vendor: { id: string; code: string };

  async function importReport(actor: Actor, buf: Buffer, name: string, opts: Record<string, unknown>, mappingOverride?: Record<string, string | null>) {
    const up = await createReport(actor, { name, buffer: buf }, { projectId: project.id, ...opts });
    const summary = await validateReport(actor, up.report.id, { mapping: { ...up.report.columnMapping, ...mappingOverride } });
    await confirmReport(actor, up.report.id);
    return { id: up.report.id, up, summary, final: await waitForReport(up.report.id) };
  }

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    bn = await prisma.language.create({ data: { name: "Bengali", code: "bn" } });
    admin = await makeUser("ADMIN");
    finance = await makeUser("FINANCE");
    otherPm = await makeUser("PROJECT_MANAGER");
    const p = await createProject(admin, {
      name: "Speech QC", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id, refs.en.id, bn.id], workTypeIds: [refs.wt.id], managerIds: [admin.id],
      candidateRate: 10, vendorRate: 12, clientBillingRate: 20, status: "ACTIVE",
    });
    project = { id: p.id, code: p.code };
    const o = await createProject(admin, {
      name: "Other project", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id], workTypeIds: [refs.wt.id], managerIds: [admin.id], candidateRate: 5, vendorRate: 6, clientBillingRate: 9, status: "ACTIVE",
    });
    other = { id: o.id, code: o.code };
    const v = await createVendor(admin, vendorInput());
    vendor = { id: v.vendor.id, code: v.vendor.code };
    await assignVendor(admin, project.id, { vendorId: vendor.id });
    const a = await createCandidate(admin, candidateInput(refs.hi.id));
    const b = await createCandidate(admin, candidateInput(refs.hi.id, { vendorId: vendor.id }));
    c1 = { id: a.candidate.id, code: a.candidate.code, userId: (await prisma.candidate.findUniqueOrThrow({ where: { id: a.candidate.id } })).userId! };
    c2 = { id: b.candidate.id, code: b.candidate.code };
    const asg = (candidateId: string, languageId: string, ext: string, pid = project.id) => assignCandidate(admin, pid, { candidateId, languageId, workTypeId: refs.wt.id, externalCandidateId: ext });
    await asg(c1.id, refs.hi.id, "HIN-78291");
    await asg(c1.id, bn.id, "BEN-82341");
    await asg(c2.id, refs.hi.id, "HIN-500");
    await asg(c1.id, refs.hi.id, "OTH-77", other.id); // same person, different external ID on another project
  }, 120_000);

  afterAll(async () => {
    const { closeQueue } = await import("@/lib/imports/queue");
    await closeQueue();
  });

  it("records external-ID mapping history and keeps IDs scoped per project", async () => {
    const hist = await mappingHistory(admin, { pageSize: 50 });
    expect(hist.items.filter((h) => h.action === "CREATED" && h.source === "assignment")).toHaveLength(4);
    const otherAsg = await prisma.candidateAssignment.findFirstOrThrow({ where: { projectId: other.id } });
    expect(otherAsg.externalCandidateId).toBe("OTH-77");
    // TSB candidate ID is untouched by external IDs.
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: c1.id } })).code).toBe(c1.code);
  });

  it("imports a CSV initial work report: auto-maps client columns, isolates bad rows, queues unknown IDs without guessing", async () => {
    const csv = toCsv([
      ["Worker ID", "Language", "Hours Worked", "Work Date", "Task ID"],
      ["HIN-78291", "Hindi", "7:30", "2027-01-04", "T-1"],
      ["BEN-82341", "Bengali", "6", "2027-01-04", "T-1"],
      ["HIN-500", "Hindi", "5", "04-01-2027", "T-1"],
      ["XYZ-1", "Hindi", "4", "2027-01-04", "T-1"], // unknown → unmapped
      ["OTH-77", "Hindi", "3", "2027-01-04", "T-1"], // valid on another project only → unmapped here
      ["HIN-78291", "Bengali", "2", "2027-01-05", "T-1"], // language mismatch with mapping
      ["HIN-78291", "Hindi", "abc", "2027-01-06", "T-1"], // bad number
      ["HIN-78291", "Hindi", "1", "2027-01-04", "T-1"], // duplicate row in same file
    ]);
    const r = await importReport(admin, csv, "initial.csv", { reportType: "INITIAL_WORK" });
    expect(r.up.report.columnMapping).toMatchObject({ externalCandidateId: "Worker ID", language: "Language", submittedQty: "Hours Worked", workDate: "Work Date", taskRef: "Task ID" });
    expect(r.summary).toMatchObject({ total: 8, willCreate: 3, unmapped: 2, invalid: 3 });
    expect(r.final).toMatchObject({ status: "PARTIALLY_SUCCESSFUL", successCount: 3, unmappedCount: 2, failedCount: 3 });

    const recs = await prisma.workRecord.findMany({ where: { projectId: project.id }, include: { assignment: true } });
    expect(recs).toHaveLength(3);
    const hin = recs.find((w) => w.assignment.externalCandidateId === "HIN-78291")!;
    expect(hin.submittedQty.toString()).toBe("7.5");
    expect(hin.status).toBe("SUBMITTED");
    expect(hin.code).toMatch(/^WRK-\d{6,}$/);
    expect(recs.find((w) => w.assignment.externalCandidateId === "HIN-500")!.vendorId).toBe(vendor.id);
    // Never auto-mapped.
    expect(await prisma.candidateAssignment.count({ where: { externalCandidateId: "XYZ-1" } })).toBe(0);
    const failed = await listReportRows(admin, r.id, { status: "FAILED" });
    const msg = failed.items.map((x) => x.errors.map((e) => e.message).join(" ")).join(" || ");
    expect(msg).toMatch(/mapped to Hindi .* but the report says Bengali/);
    expect(msg).toMatch(/"abc" is not a valid/);
    expect(msg).toMatch(/Row 2 of this report already covers/);
    const q = await unmappedQueue(admin, {});
    expect(q.items.map((i) => i.externalCandidateId).sort()).toEqual(["OTH-77", "XYZ-1"]);
  }, 60_000);

  it("blocks re-uploading the identical file", async () => {
    const csv = toCsv([["Worker ID", "Language", "Hours Worked", "Work Date", "Task ID"], ["HIN-78291", "Hindi", "7:30", "2027-01-04", "T-1"], ["BEN-82341", "Bengali", "6", "2027-01-04", "T-1"], ["HIN-500", "Hindi", "5", "04-01-2027", "T-1"], ["XYZ-1", "Hindi", "4", "2027-01-04", "T-1"], ["OTH-77", "Hindi", "3", "2027-01-04", "T-1"], ["HIN-78291", "Bengali", "2", "2027-01-05", "T-1"], ["HIN-78291", "Hindi", "abc", "2027-01-06", "T-1"], ["HIN-78291", "Hindi", "1", "2027-01-04", "T-1"]]);
    await expect(createReport(admin, { name: "again.csv", buffer: csv }, { reportType: "INITIAL_WORK", projectId: project.id })).rejects.toMatchObject({ status: 409 });
  });

  let qcReportId = "";
  it("applies an XLSX QC report via a saved, reusable mapping template with value normalisation", async () => {
    // Client uses non-standard headers; admin maps them once and saves a template.
    const head = ["Rater", "Ok Hrs", "Verdict", "Payable", "Day", "Job"];
    const first = xlsx([head, ["HIN-78291", 7.5, "QC Passed", "₹1,500", "2027-01-04", "T-1"], ["BEN-82341", 4, "Partially accepted", "800", "2027-01-04", "T-1"], ["HIN-500", 5, "Accepted", "1000", "2027-01-04", "T-1"]]);
    const up = await createReport(admin, { name: "qc-week1.xlsx", buffer: first }, { reportType: "QC", projectId: project.id });
    expect(up.report.columnMapping.externalCandidateId).toBeNull(); // "Rater" is not a known synonym
    const mapping = { externalCandidateId: "Rater", approvedQty: "Ok Hrs", status: "Verdict", clientAmount: "Payable", workDate: "Day", taskRef: "Job" };
    await validateReport(admin, up.report.id, { mapping, saveTemplate: { name: "Northwind QC" } });
    const tpl = (await listTemplates(admin)).find((t) => t.name === "Northwind QC")!;
    expect(tpl.mapping).toMatchObject(mapping);
    await confirmReport(admin, up.report.id);
    const fin = await waitForReport(up.report.id);
    expect(fin).toMatchObject({ status: "COMPLETED", updatedCount: 3 });
    qcReportId = up.report.id;
    const hin = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { externalCandidateId: "HIN-78291" } } });
    expect(hin).toMatchObject({ status: "APPROVED" });
    expect(hin.approvedQty.toString()).toBe("7.5");
    expect(hin.clientAmount?.toString()).toBe("1500");
    const ben = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { externalCandidateId: "BEN-82341" } } });
    expect(ben.status).toBe("PARTIALLY_APPROVED");
    const rev = await prisma.workRecordRevision.findFirstOrThrow({ where: { workRecordId: hin.id, reportId: up.report.id } });
    expect(rev.before).toMatchObject({ approvedQty: "0", status: "SUBMITTED" });
    expect(rev.after).toMatchObject({ approvedQty: "7.5", status: "APPROVED" });

    // Reuse the template on another upload (auto-applied mapping) and edit it.
    const reuse = await createReport(admin, { name: "qc-week2.xlsx", buffer: xlsx([head, ["HIN-78291", 3, "Accepted", "600", "2027-01-11", "T-2"]]) }, { reportType: "QC", projectId: project.id, templateId: tpl.id });
    expect(reuse.report.columnMapping).toMatchObject(mapping);
    expect(reuse.templateSuggestions[0]).toMatchObject({ name: "Northwind QC", matched: 6 });
    const edited = await saveTemplate(admin, { id: tpl.id, name: "Northwind QC v2", mapping: { ...mapping, qcRemarks: "Notes" } });
    expect(edited.name).toBe("Northwind QC v2");
  }, 60_000);

  it("never silently overwrites: a second QC report for the same work must be a declared new version", async () => {
    const head = ["Worker ID", "Accepted Hrs", "QC Status", "Date", "Task"];
    const conflicting = xlsx([head, ["HIN-78291", 7, "Approved", "2027-01-04", "T-1"]]);
    const r = await importReport(admin, conflicting, "qc-other.xlsx", { reportType: "QC" });
    expect(r.final).toMatchObject({ status: "FAILED", failedCount: 1 });
    expect(JSON.stringify((await listReportRows(admin, r.id, {})).items[0].errors)).toMatch(/already reported in RPT-.*new version/);
    const hin = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { externalCandidateId: "HIN-78291" }, taskRef: "T-1" } });
    expect(hin.approvedQty.toString()).toBe("7.5"); // unchanged

    // Correct it properly: version 2 of the original QC report.
    const v2 = await importReport(admin, xlsx([head, ["HIN-78291", 7, "Approved", "2027-01-04", "T-1"], ["BEN-82341", 4, "Partially Approved", "2027-01-04", "T-1"]]), "qc-week1-v2.xlsx", { reportType: "QC", supersedesId: qcReportId });
    expect(v2.final).toMatchObject({ status: "COMPLETED", updatedCount: 1, duplicateCount: 1 });
    const after = await prisma.workRecord.findUniqueOrThrow({ where: { id: hin.id } });
    expect(after.approvedQty.toString()).toBe("7");
    const revs = await prisma.workRecordRevision.findMany({ where: { workRecordId: hin.id }, orderBy: { createdAt: "asc" } });
    expect(revs.map((x) => (x.after as Record<string, string>).approvedQty).filter(Boolean)).toEqual(["0", "7.5", "7"]);
    // Version 1 and its original file are preserved.
    const detail = await getReport(admin, v2.id);
    expect(detail.version).toBe(2);
    expect(detail.versions.map((x) => x.version)).toEqual([1, 2]);
    const v1 = await prisma.clientReport.findUniqueOrThrow({ where: { id: qcReportId }, include: { file: true } });
    expect(v1.status).toBe("COMPLETED");
    expect(v1.file.size).toBe(v1.file.content.length);
    await expect(prisma.reportFile.update({ where: { id: v1.fileId }, data: { fileName: "x" } })).rejects.toThrow(/append-only/);
    await expect(createReport(admin, { name: "v3.xlsx", buffer: xlsx([head, ["HIN-500", 1, "Approved", "2027-01-04", "T-1"]]) }, { reportType: "QC", supersedesId: qcReportId })).rejects.toThrow(/already has a newer version/);
  }, 60_000);

  it("resolves unmapped IDs only by explicit admin action and re-processes just those rows", async () => {
    const initial = await prisma.clientReport.findFirstOrThrow({ where: { file: { fileName: "initial.csv" } } });
    // Create an assignment for the unknown ID.
    const res = await resolveUnmapped(admin, { action: "create", projectId: project.id, externalCandidateId: "XYZ-1", candidateId: c1.id, languageId: refs.en.id, workTypeId: refs.wt.id });
    expect(res).toMatchObject({ rows: 1, requeued: 1 });
    expect((await waitForReport(initial.id)).unmappedCount).toBe(1);
    // The XYZ-1 row says Hindi but the new assignment is English → the re-run reports the mismatch instead of forcing it.
    const xyzRow = await prisma.clientReportRow.findFirstOrThrow({ where: { reportId: initial.id, externalCandidateId: "XYZ-1" } });
    expect(xyzRow.status).toBe("FAILED");
    expect(JSON.stringify(xyzRow.errors)).toMatch(/mapped to English/);

    // Link OTH-77 (this project) to c2's existing assignment: replacing HIN-500 needs explicit confirmation.
    const c2asg = await prisma.candidateAssignment.findFirstOrThrow({ where: { projectId: project.id, candidateId: c2.id } });
    await expect(resolveUnmapped(admin, { action: "link", projectId: project.id, externalCandidateId: "OTH-77", assignmentId: c2asg.id })).rejects.toMatchObject({ status: 409 });
    const linked = await resolveUnmapped(admin, { action: "link", projectId: project.id, externalCandidateId: "OTH-77", assignmentId: c2asg.id, confirmReplace: true });
    expect(linked.requeued).toBe(1);
    const fin = await waitForReport(initial.id);
    expect(fin.unmappedCount).toBe(0);
    const h = await prisma.externalIdMappingHistory.findFirstOrThrow({ where: { assignmentId: c2asg.id, action: "CHANGED" } });
    expect(h).toMatchObject({ previousExternalId: "HIN-500", externalCandidateId: "OTH-77", source: "unmapped_resolution" });
    // After linking, OTH-77 points at the same assignment/date/task as row 4 (HIN-500) of this report,
    // so the duplicate-row rule rejects it rather than overwriting row 4's values.
    const oth = await prisma.clientReportRow.findFirstOrThrow({ where: { reportId: initial.id, externalCandidateId: "OTH-77" } });
    expect(oth.status).toBe("FAILED");
    expect(JSON.stringify(oth.errors)).toMatch(/Row 4 of this report already covers/);
    // Rows that were already imported were not re-processed.
    const okRows = await prisma.clientReportRow.findMany({ where: { reportId: initial.id, status: "SUCCESS" } });
    expect(okRows.every((x) => x.attempts === 1)).toBe(true);
  }, 60_000);

  it("edits a failed row and retries only that row", async () => {
    const initial = await prisma.clientReport.findFirstOrThrow({ where: { file: { fileName: "initial.csv" } } });
    const bad = await prisma.clientReportRow.findFirstOrThrow({ where: { reportId: initial.id, rowNumber: 8 } }); // "abc" hours
    const before = await prisma.workRecord.count();
    const { editReportRow } = await import("@/lib/services/reports");
    const e = await editReportRow(admin, initial.id, bad.id, { data: { submittedQty: "2.25" } });
    expect(e.readyToRetry).toBe(true);
    await retryReport(admin, initial.id, { rowIds: [bad.id] });
    await waitForReport(initial.id);
    expect((await prisma.clientReportRow.findUniqueOrThrow({ where: { id: bad.id } })).status).toBe("SUCCESS");
    expect(await prisma.workRecord.count()).toBe(before + 1);
  }, 60_000);

  it("enforces the QC workflow with full rework history and payout recalculation", async () => {
    const ben = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { externalCandidateId: "BEN-82341" } } }); // PARTIALLY_APPROVED, submitted 6, approved 4
    await qcAction(admin, ben.id, { action: "final_approve" }); // PARTIALLY_APPROVED → FINAL_APPROVED (final = approved 4)
    const fresh = await prisma.workRecord.findUniqueOrThrow({ where: { id: ben.id } });
    expect(fresh.status).toBe("FINAL_APPROVED");
    expect(fresh.eligibleQty.toString()).toBe("4");
    expect(fresh.candidatePayout.toString()).toBe("40");

    const w = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { candidateId: c2.id }, taskRef: "T-1" } }); // APPROVED 5 (vendor)
    await expect(qcAction(admin, w.id, { action: "require_rework" })).rejects.toThrow(/Remarks are required/);
    await qcAction(admin, w.id, { action: "require_rework", quantity: 2, remarks: "Fix 2 hrs of timestamps" });
    await expect(qcAction(admin, w.id, { action: "final_approve" })).rejects.toThrow(/cannot move to final approved/);
    await expect(qcAction(otherPm, w.id, { action: "submit_rework" })).rejects.toMatchObject({ status: 404 }); // not their project
    await qcAction(admin, w.id, { action: "submit_rework", quantity: 2 });
    await qcAction(admin, w.id, { action: "approve_rework", quantity: 2 });
    await qcAction(admin, w.id, { action: "hold", remarks: "Client dispute" });
    const resumed = await qcAction(admin, w.id, { action: "resume" });
    expect(resumed.status).toBe("REWORK_APPROVED");
    const fa = await qcAction(admin, w.id, { action: "final_approve", quantity: 5 });
    // Vendor work: TSB pays the vendor (5 × 12); what the vendor pays its candidate is hidden from TSB.
    expect(fa).toMatchObject({ status: "FINAL_APPROVED", finalApprovedQty: "5", eligibleQty: "5", candidatePayout: null, vendorPayout: "60" });
    await expect(qcAction(admin, w.id, { action: "paid" })).rejects.toMatchObject({ status: 403 }); // payments are Finance's
    await expect(qcAction(finance, w.id, { action: "paid" })).rejects.toThrow(/cannot move/);
    await qcAction(finance, w.id, { action: "payment_pending" });
    await qcAction(finance, w.id, { action: "payment_processing" });
    const paid = await qcAction(finance, w.id, { action: "paid" });
    expect(paid.status).toBe("PAID");
    expect(paid.history.map((h) => h.action)).toEqual(["report_import", "report_import", "require_rework", "submit_rework", "approve_rework", "hold", "resume", "final_approve", "payment_pending", "payment_processing", "paid"]);
    expect(paid.history.filter((h) => h.action.includes("rework")).map((h) => h.to)).toEqual(["REWORK_REQUIRED", "REWORK_SUBMITTED", "REWORK_APPROVED"]);
    // Status history is append-only at DB level.
    const h = await prisma.workStatusHistory.findFirstOrThrow({ where: { workRecordId: w.id } });
    await expect(prisma.workStatusHistory.delete({ where: { id: h.id } })).rejects.toThrow(/append-only/);

    // A later report cannot change settled work.
    const pay = await importReport(admin, xlsx([["Worker ID", "Final Approved", "Status", "Date", "Task"], ["OTH-77", 4, "Final Approved", "2027-01-04", "T-1"]]), "final.xlsx", { reportType: "FINAL_APPROVAL" });
    expect(JSON.stringify((await listReportRows(admin, pay.id, {})).items[0].errors)).toMatch(/settled work/);

    // Rate change recalculates eligible payouts.
    await updateProject(admin, project.id, { candidateRate: 11 });
    expect((await getWorkRecord(admin, ben.id)).candidatePayout).toBe("44");
  }, 60_000);

  it("imports PDF and DOCX reports through the same pipeline", async () => {
    const head = ["Worker ID", "Language", "Accepted Hrs", "QC Status", "Payable"];
    const data = [["HIN-78291", "Hindi", "8", "Approved", "1600"], ["BEN-82341", "Bengali", "2", "Rework", "0"]];
    const docx = await importReport(admin, await makeDocx(["Worker ID", "Language", "Hours Worked", "QC Status", "Payable"], data), "week3.docx", { reportType: "INITIAL_WORK", periodEnd: "2027-01-18" });
    expect(docx.up.report.extractionMethod).toBe("docx-table");
    expect(docx.final).toMatchObject({ successCount: 2, failedCount: 0 });
    const pdf = await importReport(admin, await makePdf(head, data.map((r) => [r[0], r[1], r[2], r[3], r[4]])), "week3-qc.pdf", { reportType: "QC", periodEnd: "2027-01-18" });
    expect(pdf.up.report.extractionMethod).toBe("pdf-text-positions");
    expect(pdf.final).toMatchObject({ updatedCount: 2, failedCount: 0 });
    const w = await prisma.workRecord.findFirstOrThrow({ where: { assignment: { externalCandidateId: "BEN-82341" }, workDate: new Date("2027-01-18T00:00:00Z") } });
    expect(w.status).toBe("REWORK_REQUIRED");
    expect(w.submittedQty.toString()).toBe("2");
  }, 60_000);

  it("processes a 500-row report with partial success and summarises work by project, candidate and vendor", async () => {
    const rows: unknown[][] = [["Worker ID", "Hours", "Date", "Task"]];
    for (let i = 0; i < 480; i++) rows.push([i % 2 ? "HIN-78291" : "OTH-77", ((i % 8) + 1).toString(), "2027-02-01", `B-${i}`]);
    for (let i = 0; i < 20; i++) rows.push(["HIN-78291", "-5", "2027-02-01", `BAD-${i}`]);
    const t0 = Date.now();
    const r = await importReport(admin, toCsv(rows as string[][]), "bulk-hours.csv", { reportType: "INITIAL_WORK" });
    expect(r.final).toMatchObject({ successCount: 480, failedCount: 20, status: "PARTIALLY_SUCCESSFUL" });
    console.info(`500-row report processed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const byVendor = await workSummary(admin, { projectId: project.id }, "vendor");
    expect(byVendor.rows.find((x) => x.key === vendor.id)?.records).toBeGreaterThanOrEqual(241);
    const byCand = await workSummary(admin, { projectId: project.id, from: "2027-02-01", to: "2027-02-01" }, "candidate");
    expect(byCand.totals.records).toBe(480);
    const cAct = await actorFor(c1.userId);
    const mine = await workSummary(cAct, {}, "project");
    expect(mine.totals.clientBillable).toBeNull(); // candidates never see client billing
    expect(mine.rows.every((x) => x.vendorPayout === null)).toBe(true);
  }, 120_000);
});
