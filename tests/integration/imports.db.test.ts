import * as XLSX from "xlsx";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { nextCode } from "@/lib/ids";
import { toCsv } from "@/lib/imports/files";
import { processRun } from "@/lib/imports/processor";
import type { Actor } from "@/lib/rbac";
import { createVendor } from "@/lib/services/vendors";
import { assignCandidate, createProject } from "@/lib/services/projects";
import { confirmImport, createImport, editImportRow, getImport, listImportRows, retryImport, validateImport } from "@/lib/services/imports";
import { makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

const HEADER = ["Project ID", "Candidate ID", "External Candidate ID", "Language", "Work Type", "Vendor ID", "Assignment Date"];
const csv = (rows: (string | number)[][]) => toCsv([HEADER, ...rows]);

/** Waits until the background run has finished (real queue path, no shortcuts). */
async function waitForImport(id: string, timeoutMs = 240_000) {
  const start = Date.now();
  for (;;) {
    const imp = await prisma.assignmentImport.findUniqueOrThrow({ where: { id } });
    const runs = await prisma.assignmentImportRun.count({ where: { importId: id, status: { in: ["QUEUED", "RUNNING"] } } });
    if (imp.status !== "PROCESSING" && imp.status !== "VALIDATING" && runs === 0) return imp;
    if (Date.now() - start > timeoutMs) throw new Error(`Import ${imp.code} still ${imp.status} after ${timeoutMs}ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function upload(actor: Actor, buf: Buffer, name = "assignments.csv", mode: "CREATE" | "UPSERT" = "CREATE") {
  const up = await createImport(actor, { name, buffer: buf }, { mode });
  const summary = await validateImport(actor, up.import.id, { mapping: up.mapping, mode });
  return { id: up.import.id, up, summary };
}

async function runImport(actor: Actor, buf: Buffer, name?: string, mode: "CREATE" | "UPSERT" = "CREATE") {
  const u = await upload(actor, buf, name, mode);
  await confirmImport(actor, u.id);
  return { ...u, final: await waitForImport(u.id) };
}

describe("bulk assignment engine (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor;
  let bn: { id: string }, qa: { id: string };
  let project: { id: string; code: string };
  let other: { id: string; code: string };
  let cands: { id: string; code: string }[] = [];
  let vendorCand: { id: string; code: string };
  let vendor: { id: string; code: string };

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    bn = await prisma.language.create({ data: { name: "Bengali", code: "bn" } });
    qa = await prisma.workType.create({ data: { name: "Quality Review" } });
    admin = await makeUser("ADMIN");
    const p = await createProject(admin, {
      name: "Multilingual ASR", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id, refs.en.id, bn.id], workTypeIds: [refs.wt.id, qa.id], managerIds: [admin.id],
      candidateRate: 10, vendorRate: 12, clientBillingRate: 20, status: "ACTIVE",
    });
    project = { id: p.id, code: p.code };
    const o = await createProject(admin, {
      name: "Other", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.en.id], workTypeIds: [refs.wt.id], managerIds: [admin.id],
      candidateRate: 1, vendorRate: 1, clientBillingRate: 1, status: "ACTIVE",
    });
    other = { id: o.id, code: o.code };

    // 700 active candidates inserted directly (bcrypt-free) with real permanent IDs.
    const data = [];
    for (let i = 0; i < 700; i++) {
      data.push({ code: await nextCode(prisma, "candidate"), fullName: `Bulk Candidate ${i}`, email: `bulk${i}@t.local`, mobile: "9876543210", state: "KA", city: "Blr", status: "ACTIVE" as const });
    }
    await prisma.candidate.createMany({ data });
    cands = await prisma.candidate.findMany({ where: { email: { startsWith: "bulk" } }, select: { id: true, code: true }, orderBy: { code: "asc" } });

    const v = await createVendor(admin, vendorInput());
    vendor = { id: v.vendor.id, code: v.vendor.code };
    const vc = await prisma.candidate.create({ data: { code: await nextCode(prisma, "candidate"), fullName: "Vendor Cand", email: "vc@t.local", mobile: "9876543210", state: "KA", city: "Blr", status: "ACTIVE", vendorId: vendor.id } });
    vendorCand = { id: vc.id, code: vc.code };
  }, 120_000);

  afterAll(async () => {
    const { closeQueue } = await import("@/lib/imports/queue");
    await closeQueue();
  });

  it("imports 1,000 rows (500 candidates × Hindi & English) and persists every assignment", async () => {
    const rows = cands.slice(0, 500).flatMap((c, i) => [
      [project.code, c.code, `HIN-${10000 + i}`, "Hindi", "Transcription", "", "2027-01-15"],
      [project.code, c.code, `ENG-${10000 + i}`, "en", "transcription", "", "15-01-2027"],
    ]);
    const t0 = Date.now();
    const { id, summary, final } = await runImport(admin, csv(rows), "thousand.csv");
    expect(summary).toMatchObject({ total: 1000, willCreate: 1000, invalid: 0, duplicates: 0 });
    expect(final.status).toBe("COMPLETED");
    expect(final).toMatchObject({ totalRows: 1000, successCount: 1000, failedCount: 0, duplicateCount: 0, pendingCount: 0 });

    const created = await prisma.candidateAssignment.findMany({ where: { importId: id }, select: { code: true, candidateId: true, assignmentDate: true } });
    expect(created).toHaveLength(1000);
    expect(new Set(created.map((a) => a.code)).size).toBe(1000);
    expect(created.every((a) => /^ASN-\d{5,}$/.test(a.code))).toBe(true);
    expect(created[0].assignmentDate.toISOString().slice(0, 10)).toBe("2027-01-15");
    // Multi-language: each candidate holds two assignments on the same project.
    const perCand = await prisma.candidateAssignment.groupBy({ by: ["candidateId"], where: { projectId: project.id }, _count: { _all: true } });
    expect(perCand.every((g) => g._count._all === 2)).toBe(true);
    console.info(`1,000-row import processed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }, 300_000);

  it("re-uploading the same file creates nothing (idempotent duplicates)", async () => {
    const before = await prisma.candidateAssignment.count();
    const rows = cands.slice(0, 500).flatMap((c, i) => [
      [project.code, c.code, `HIN-${10000 + i}`, "Hindi", "Transcription", "", "2027-01-15"],
      [project.code, c.code, `ENG-${10000 + i}`, "English", "Transcription", "", "2027-01-15"],
    ]);
    const { summary, final } = await runImport(admin, csv(rows), "thousand-again.csv");
    expect(summary.duplicates).toBe(1000);
    expect(final).toMatchObject({ status: "COMPLETED", successCount: 0, duplicateCount: 1000, failedCount: 0 });
    expect(await prisma.candidateAssignment.count()).toBe(before);
  }, 300_000);

  it("processes rows independently: valid rows persist while invalid rows fail with precise errors", async () => {
    const [a, b, c, d, e] = cands.slice(500, 505);
    const rows = [
      [project.code, a.code, "BEN-1", "Bengali", "Transcription", "", ""], // ok
      [project.code, b.code, "BEN-2", "Bengali", "Transcription", "", ""], // ok
      [project.code, c.code, "BEN-3", "Bengali", "Quality Review", "", ""], // ok
      [project.code, "CAND-9999", "BEN-4", "Bengali", "Transcription", "", ""], // invalid candidate
      ["TSB-PRJ-9999", d.code, "BEN-5", "Bengali", "Transcription", "", ""], // invalid project
      [project.code, d.code, "BEN-6", "", "Transcription", "", ""], // missing language
      [project.code, d.code, "TAM-1", "Tamil", "Transcription", "", ""], // unknown language
      [other.code, d.code, "OTH-1", "Hindi", "Transcription", "", ""], // language not in project
      [project.code, e.code, "X".repeat(70), "Bengali", "Transcription", "", ""], // external ID too long
      [project.code, e.code, "HIN-10000", "Bengali", "Transcription", "", ""], // external ID mapped to another assignment
      [project.code, vendorCand.code, "BEN-9", "Bengali", "Transcription", "", ""], // vendor not on project
      [project.code, d.code, "BEN-10", "Bengali", "Transcription", vendor.code, ""], // vendor mismatch
      [project.code, e.code, "BEN-11", "Bengali", "Transcription", "", "31-02-2027"], // invalid date
      [project.code, a.code, "BEN-1", "Bengali", "Transcription", "", ""], // in-file duplicate of row 2
    ];
    const { id, summary, final } = await runImport(admin, csv(rows), "mixed.csv");
    expect(summary).toMatchObject({ willCreate: 3, duplicates: 1, invalid: 10 });
    expect(final).toMatchObject({ status: "PARTIALLY_SUCCESSFUL", successCount: 3, duplicateCount: 1, failedCount: 10 });
    expect(await prisma.candidateAssignment.count({ where: { importId: id } })).toBe(3);

    const failed = await listImportRows(admin, id, { status: "FAILED", pageSize: 50 });
    const msg = (n: number) => failed.items.find((r) => r.rowNumber === n)!.errors.map((x) => x.message).join(" | ");
    expect(msg(5)).toMatch(/Candidate "CAND-9999" does not exist/);
    expect(msg(6)).toMatch(/Project "TSB-PRJ-9999" does not exist/);
    expect(msg(7)).toMatch(/Language is required/);
    expect(msg(8)).toMatch(/Language "Tamil" is not recognised/);
    expect(msg(9)).toMatch(/Hindi is not a language of project/);
    expect(msg(10)).toMatch(/External ID "X+" is invalid/);
    expect(msg(11)).toMatch(/already mapped to ASN-/);
    expect(msg(12)).toMatch(/vendor .* is not assigned to project/i);
    expect(msg(13)).toMatch(/belongs to vendor|direct candidate/);
    expect(msg(14)).toMatch(/Assignment date "31-02-2027" is invalid/);
  }, 120_000);

  it("retries only edited/selected failed rows and never re-processes successful ones", async () => {
    const imp = await prisma.assignmentImport.findFirstOrThrow({ where: { fileName: "mixed.csv" } });
    const before = await prisma.candidateAssignment.count();
    const successAttempts = await prisma.assignmentImportRow.findMany({ where: { importId: imp.id, status: "SUCCESS" }, select: { id: true, attempts: true } });
    const failed = await listImportRows(admin, imp.id, { status: "FAILED", pageSize: 50 });
    const badCand = failed.items.find((r) => r.rowNumber === 5)!;
    const badLang = failed.items.find((r) => r.rowNumber === 7)!;

    // Fix two rows: correct the candidate ID, and add the missing language.
    const fixed1 = await editImportRow(admin, imp.id, badCand.id, { data: { candidateCode: cands[510].code } });
    expect(fixed1.readyToRetry).toBe(true);
    const fixed2 = await editImportRow(admin, imp.id, badLang.id, { data: { language: "Bengali" } });
    expect(fixed2.readyToRetry).toBe(true);
    await expect(editImportRow(admin, imp.id, successAttempts[0].id, { data: { language: "Hindi" } })).rejects.toMatchObject({ status: 400 });

    await retryImport(admin, imp.id, { rowIds: [badCand.id, badLang.id] });
    const after = await waitForImport(imp.id);
    expect(after).toMatchObject({ status: "PARTIALLY_SUCCESSFUL", successCount: 5, failedCount: 8 });
    expect(await prisma.candidateAssignment.count()).toBe(before + 2);
    // Successful rows were not touched.
    const again = await prisma.assignmentImportRow.findMany({ where: { id: { in: successAttempts.map((s) => s.id) } }, select: { id: true, attempts: true } });
    expect(again.map((r) => r.attempts)).toEqual(successAttempts.map((s) => s.attempts));

    // Retrying all remaining failed rows without fixes: they fail again, nothing is duplicated.
    await retryImport(admin, imp.id, {});
    const final = await waitForImport(imp.id);
    expect(final).toMatchObject({ successCount: 5, failedCount: 8 });
    expect(await prisma.candidateAssignment.count()).toBe(before + 2);
    const detail = await getImport(admin, imp.id);
    expect(detail.runs.map((r) => r.kind)).toEqual(["INITIAL", "RETRY", "RETRY"]);
    expect(detail.runs[1]).toMatchObject({ rowCount: 2, successCount: 2, failedCount: 0 });
  }, 120_000);

  it("only updates an existing assignment when the import is explicitly in update mode", async () => {
    const c = cands[0]; // already has HIN-10000 for Hindi/Transcription
    const rows = [[project.code, c.code, "HIN-55555", "Hindi", "Transcription", "", ""]];
    const create = await runImport(admin, csv(rows), "change-ext.csv", "CREATE");
    expect(create.final).toMatchObject({ status: "FAILED", failedCount: 1 });
    const failedRow = await prisma.assignmentImportRow.findFirstOrThrow({ where: { importId: create.id } });
    expect(JSON.stringify(failedRow.errors)).toMatch(/Update existing/);

    const upsert = await runImport(admin, csv(rows), "change-ext.csv", "UPSERT");
    expect(upsert.final).toMatchObject({ status: "COMPLETED", updatedCount: 1 });
    const a = await prisma.candidateAssignment.findFirstOrThrow({ where: { projectId: project.id, candidateId: c.id, languageId: refs.hi.id } });
    expect(a.externalCandidateId).toBe("HIN-55555");
    expect(await prisma.candidateAssignment.count({ where: { projectId: project.id, candidateId: c.id } })).toBe(2);
  }, 120_000);

  it("concurrent imports of overlapping rows never create duplicates", async () => {
    const before = await prisma.candidateAssignment.count();
    const rows = cands.slice(520, 720 > cands.length ? cands.length : 720).map((c, i) => [project.code, c.code, `CON-${i}`, "English", "Quality Review", "", ""]);
    const n = rows.length;
    const u1 = await upload(admin, csv(rows), "concurrent-a.csv");
    const u2 = await upload(admin, csv(rows), "concurrent-b.csv");
    await Promise.all([confirmImport(admin, u1.id), confirmImport(admin, u2.id)]);
    const [f1, f2] = await Promise.all([waitForImport(u1.id), waitForImport(u2.id)]);
    expect(f1.successCount + f2.successCount).toBe(n);
    expect(f1.duplicateCount + f2.duplicateCount).toBe(n);
    expect(f1.failedCount + f2.failedCount).toBe(0);
    expect(await prisma.candidateAssignment.count()).toBe(before + n);
  }, 240_000);

  it("a run picked up by two workers at once processes each row exactly once", async () => {
    const before = await prisma.candidateAssignment.count();
    const rows = cands.slice(600, 650).map((c, i) => [project.code, c.code, `DBL-${i}`, "Hindi", "Quality Review", "", ""]);
    const u = await upload(admin, csv(rows), "double-worker.csv");
    await confirmImport(admin, u.id); // starts one runner
    const run = await prisma.assignmentImportRun.findFirstOrThrow({ where: { importId: u.id } });
    await Promise.all([processRun(run.id), processRun(run.id)]); // two more racing the first
    const final = await waitForImport(u.id);
    expect(final).toMatchObject({ successCount: 50, duplicateCount: 0, failedCount: 0 });
    expect(await prisma.candidateAssignment.count()).toBe(before + 50);
    const attempts = await prisma.assignmentImportRow.findMany({ where: { importId: u.id }, select: { attempts: true } });
    expect(attempts.every((r) => r.attempts === 1)).toBe(true);
  }, 120_000);

  it("rejects bad files and blocks double confirmation", async () => {
    await expect(createImport(admin, { name: "a.pdf", buffer: Buffer.from("x") })).rejects.toMatchObject({ status: 400 });
    await expect(createImport(admin, { name: "a.csv", buffer: Buffer.alloc(0) })).rejects.toMatchObject({ status: 400 });
    await expect(createImport(admin, { name: "a.xlsx", buffer: Buffer.from("not a zip") })).rejects.toMatchObject({ status: 400 });
    await expect(createImport(admin, { name: "a.csv", buffer: toCsv([HEADER]) })).rejects.toThrow(/no data rows/);
    const u = await upload(admin, csv([[project.code, cands[690].code, "ONE-1", "Hindi", "Transcription", "", ""]]));
    await Promise.all([confirmImport(admin, u.id), confirmImport(admin, u.id)].map((p) => p.catch((e) => e)))
      .then((res) => expect(res.filter((r) => r instanceof Error && /already been started/.test(r.message))).toHaveLength(1));
    expect((await waitForImport(u.id)).successCount).toBe(1);
  }, 60_000);

  it("reads XLSX and legacy XLS files, including real date cells and header detection", async () => {
    for (const bookType of ["xlsx", "biff8"] as const) {
      const c = cands[691 + (bookType === "xlsx" ? 0 : 1)];
      const ws = XLSX.utils.aoa_to_sheet([["Candidate", "Ext ID", "Lang", "Task Type", "Project", "Date"], [c.code, `X-${bookType}`, "Hindi", "Transcription", project.code, new Date(Date.UTC(2027, 2, 9))]], { cellDates: true });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "S");
      const buf = XLSX.write(wb, { type: "buffer", bookType }) as Buffer;
      const up = await createImport(admin, { name: `file.${bookType === "xlsx" ? "xlsx" : "xls"}`, buffer: buf });
      expect(up.mapping).toMatchObject({ candidateCode: "Candidate", externalCandidateId: "Ext ID", language: "Lang", workType: "Task Type", projectCode: "Project", assignmentDate: "Date" });
      await validateImport(admin, up.import.id, { mapping: up.mapping });
      await confirmImport(admin, up.import.id);
      const f = await waitForImport(up.import.id);
      expect(f.successCount).toBe(1);
      const a = await prisma.candidateAssignment.findFirstOrThrow({ where: { externalCandidateId: `X-${bookType}` } });
      expect(a.assignmentDate.toISOString().slice(0, 10)).toBe("2027-03-09");
    }
  }, 60_000);

  it("individual assignment supports several languages per candidate on one project", async () => {
    const c = cands[695];
    const hi = await assignCandidate(admin, project.id, { candidateId: c.id, languageId: refs.hi.id, workTypeId: refs.wt.id, externalCandidateId: "HIN-78291" });
    const bnA = await assignCandidate(admin, project.id, { candidateId: c.id, languageId: bn.id, workTypeId: refs.wt.id, externalCandidateId: "BEN-82341", candidateRate: "14.5" });
    expect(hi.code).not.toBe(bnA.code);
    expect(bnA.candidateRate?.toString()).toBe("14.5");
    await expect(assignCandidate(admin, project.id, { candidateId: c.id, languageId: bn.id, workTypeId: refs.wt.id, externalCandidateId: "BEN-82341" })).rejects.toMatchObject({ status: 400 });
    await expect(assignCandidate(admin, project.id, { candidateId: cands[696].id, languageId: bn.id, workTypeId: refs.wt.id, externalCandidateId: "BEN-82341" })).rejects.toThrow(/already mapped/);
    // Same external ID on the same platform for a different candidate in another project is an incorrect mapping.
    await expect(assignCandidate(admin, other.id, { candidateId: cands[696].id, languageId: refs.en.id, workTypeId: refs.wt.id, externalCandidateId: "HIN-78291" })).rejects.toThrow(/belongs to candidate/);
  });
});

const redisUrl = process.env.TEST_REDIS_URL;
describe.skipIf(!redisUrl)("bulk import through BullMQ + Redis", () => {
  it("processes an import via the real queue and worker", async () => {
    const prevDriver = process.env.IMPORT_QUEUE_DRIVER;
    const prevUrl = process.env.REDIS_URL;
    process.env.IMPORT_QUEUE_DRIVER = "bullmq";
    process.env.REDIS_URL = redisUrl;
    const q = await import("@/lib/imports/queue");
    await q.closeQueue();
    q.startImportWorker({ concurrency: 2 });
    try {
      const admin = await makeUser("ADMIN");
      const project = await prisma.project.findFirstOrThrow({ where: { name: "Multilingual ASR" } });
      const free = await prisma.candidate.findMany({ where: { email: { startsWith: "bulk6" } }, take: 20, orderBy: { code: "desc" } });
      const rows = free.map((c, i) => [project.code, c.code, `RQ-${i}`, "Bengali", "Quality Review", "", ""]);
      const u = await upload(admin, csv(rows), "redis.csv");
      await confirmImport(admin, u.id);
      const f = await waitForImport(u.id, 60_000);
      expect(f).toMatchObject({ successCount: rows.length, failedCount: 0 });
      const run = await prisma.assignmentImportRun.findFirstOrThrow({ where: { importId: u.id } });
      expect(run).toMatchObject({ status: "COMPLETED", attempts: 1 });
      const { Queue } = await import("bullmq");
      const u2 = new URL(redisUrl!);
      const inspect = new Queue(q.QUEUE_NAME, { connection: { host: u2.hostname, port: Number(u2.port), db: Number(u2.pathname.slice(1) || 0) } });
      // BullMQ marks the job completed just after processRun() returns, so poll briefly.
      let job = await inspect.getJob(`run-${run.id}`);
      for (let i = 0; i < 50 && !job?.finishedOn; i++) {
        await new Promise((r) => setTimeout(r, 100));
        job = await inspect.getJob(`run-${run.id}`);
      }
      expect(job).toBeTruthy();
      expect(job!.finishedOn).toBeTruthy(); // proves the BullMQ worker (not an inline call) processed it
      expect(job!.attemptsMade).toBe(1);
      await inspect.close();
    } finally {
      await q.closeQueue();
      process.env.IMPORT_QUEUE_DRIVER = prevDriver;
      process.env.REDIS_URL = prevUrl;
    }
  }, 90_000);
});
