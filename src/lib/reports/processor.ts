/**
 * Processes one client-report run. Mirrors the bulk-assignment processor:
 * each row in its OWN transaction with a row lock; data errors stay on the
 * row; infrastructure errors abort the run so the queue retries it safely.
 */
import { Prisma, type ReportRowStatus } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { notifyProjectStaff, notifyUsers } from "../notify";
import type { Actor } from "../rbac";
import { isUniqueViolation } from "../services/assignment-core";
import { applyReportRow, WorkConflict } from "../work/core";
import { parseReportRow, type FieldError } from "./fields";
import { buildReportRowContext, resolveReportRow, type ReportRowContext } from "./row-context";
import { plural } from "../format";

const CHUNK = 250;

function isInfrastructureError(e: unknown) {
  if (e instanceof Prisma.PrismaClientInitializationError || e instanceof Prisma.PrismaClientRustPanicError || e instanceof Prisma.PrismaClientUnknownRequestError) return true;
  if (e instanceof Prisma.PrismaClientKnownRequestError) return e.code.startsWith("P1") || e.code === "P2024" || e.code === "P2028";
  return false;
}

export async function refreshReportCounters(reportId: string, runId?: string) {
  const c = (rows: { status: ReportRowStatus; _count: { _all: number } }[], s: ReportRowStatus) => rows.find((r) => r.status === s)?._count._all ?? 0;
  const all = await prisma.clientReportRow.groupBy({ by: ["status"], where: { reportId }, _count: { _all: true } });
  const t = { success: c(all, "SUCCESS"), updated: c(all, "UPDATED"), duplicate: c(all, "DUPLICATE"), unmapped: c(all, "UNMAPPED"), failed: c(all, "FAILED"), pending: c(all, "PENDING") };
  await prisma.clientReport.update({
    where: { id: reportId },
    data: { successCount: t.success, updatedCount: t.updated, duplicateCount: t.duplicate, unmappedCount: t.unmapped, failedCount: t.failed, pendingCount: t.pending },
  });
  if (runId) {
    const mine = await prisma.clientReportRow.groupBy({ by: ["status"], where: { runId }, _count: { _all: true } });
    await prisma.clientReportRun.update({
      where: { id: runId },
      data: { successCount: c(mine, "SUCCESS"), updatedCount: c(mine, "UPDATED"), duplicateCount: c(mine, "DUPLICATE"), unmappedCount: c(mine, "UNMAPPED"), failedCount: c(mine, "FAILED") },
    });
  }
  return t;
}

type ReportRec = { id: string; code: string; reportType: Prisma.ClientReportGetPayload<object>["reportType"]; defaultUnit: "HOURS" | "UNITS"; projectCode: string | null; periodEnd: Date | null; ancestors: Set<string> };

async function processRow(ctx: ReportRowContext, actor: Actor, rep: ReportRec, runId: string, row: { id: string; data: Prisma.JsonValue }): Promise<boolean> {
  const parsed = parseReportRow((row.data ?? {}) as Record<string, string>, { reportType: rep.reportType, defaultProjectCode: rep.projectCode, periodEnd: rep.periodEnd });
  const resolution = parsed.ok ? resolveReportRow(ctx, actor, parsed.value) : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ClientReportRow" WHERE id = ${row.id} AND status = 'PENDING' AND "runId" = ${runId} FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return false;
        const done = { attempts: { increment: 1 }, processedAt: new Date() };
        const fail = (errors: FieldError[], extra: Prisma.ClientReportRowUpdateInput = {}) =>
          tx.clientReportRow.update({ where: { id: row.id }, data: { ...done, ...extra, status: "FAILED", errors: errors as unknown as Prisma.InputJsonValue } });

        if (!parsed.ok) {
          await fail(parsed.errors, { externalCandidateId: parsed.partial.externalId || null });
          return true;
        }
        const r = resolution!;
        const ctxCols = { projectId: r.projectId, platformId: r.platformId, externalCandidateId: parsed.value.externalId };
        if (r.kind === "ERROR") {
          await fail(r.errors, ctxCols);
          return true;
        }
        if (r.kind === "UNMAPPED") {
          // Never guessed: parked in the Unmapped queue until an admin maps the ID.
          await tx.clientReportRow.update({ where: { id: row.id }, data: { ...done, ...ctxCols, status: "UNMAPPED", errors: [{ field: "externalCandidateId", message: r.message }] } });
          return true;
        }
        const workDate = parsed.value.workDate!;
        const taskRef = parsed.value.taskRef;
        // Two rows of the same report for the same work item are a data error, not an overwrite.
        const existing = await tx.workRecord.findUnique({ where: { assignmentId_workDate_taskRef: { assignmentId: r.assignment.id, workDate, taskRef } }, select: { id: true, code: true } });
        if (existing) {
          const sibling = await tx.clientReportRow.findFirst({ where: { reportId: rep.id, workRecordId: existing.id, id: { not: row.id }, status: { in: ["SUCCESS", "UPDATED", "DUPLICATE"] } }, select: { rowNumber: true } });
          if (sibling) {
            await fail([{ field: "row", message: `Row ${sibling.rowNumber} of this report already covers ${existing.code} (same worker, date and task); duplicate rows in one report are not allowed` }], { ...ctxCols, assignmentId: r.assignment.id });
            return true;
          }
        }
        try {
          const { outcome, workRecord } = await applyReportRow(tx, {
            report: { id: rep.id, code: rep.code, reportType: rep.reportType, ancestors: rep.ancestors, defaultUnit: rep.defaultUnit },
            rowId: row.id,
            assignment: r.assignment,
            workDate,
            taskRef,
            values: parsed.value.values,
            rates: r.rates,
            actorId: actor.id,
          });
          await tx.clientReportRow.update({
            where: { id: row.id },
            data: {
              ...done, ...ctxCols, assignmentId: r.assignment.id, workRecordId: workRecord.id,
              status: outcome === "CREATED" ? "SUCCESS" : outcome === "UPDATED" ? "UPDATED" : "DUPLICATE",
              errors: outcome === "DUPLICATE" ? [{ field: "row", message: `${workRecord.code} already has exactly these values; nothing changed` }] : Prisma.DbNull,
            },
          });
        } catch (e) {
          if (!(e instanceof WorkConflict)) throw e;
          await fail([{ field: e.field as FieldError["field"], message: e.message }], { ...ctxCols, assignmentId: r.assignment.id });
        }
        return true;
      });
    } catch (e) {
      if (isUniqueViolation(e) && attempt === 0) continue; // concurrent create of the same work record → re-evaluate
      if (isInfrastructureError(e)) throw e;
      await prisma.clientReportRow.updateMany({
        where: { id: row.id, status: "PENDING", runId },
        data: { status: "FAILED", attempts: { increment: 1 }, processedAt: new Date(), errors: [{ field: "row", message: `Unexpected error: ${(e as Error).message.slice(0, 300)}` }] },
      });
      return true;
    }
  }
  return false;
}

async function ancestorsOf(reportId: string) {
  const out = new Set<string>();
  let cur = await prisma.clientReport.findUnique({ where: { id: reportId }, select: { supersedesId: true } });
  while (cur?.supersedesId && !out.has(cur.supersedesId)) {
    out.add(cur.supersedesId);
    cur = await prisma.clientReport.findUnique({ where: { id: cur.supersedesId }, select: { supersedesId: true } });
  }
  return out;
}

export async function processReportRun(runId: string): Promise<void> {
  const run = await prisma.clientReportRun.findUnique({ where: { id: runId }, include: { report: { include: { project: { select: { code: true } } } } } });
  if (!run || run.status === "COMPLETED") return;
  const claimed = await prisma.clientReportRun.updateMany({
    where: { id: runId, status: { in: ["QUEUED", "RUNNING", "FAILED"] } },
    data: { status: "RUNNING", startedAt: run.startedAt ?? new Date(), attempts: { increment: 1 }, error: null },
  });
  if (claimed.count !== 1) return;
  const u = await prisma.user.findUnique({ where: { id: run.triggeredById }, include: { candidate: { select: { id: true } }, vendor: { select: { id: true } } } });
  const actor: Actor | null = u && { id: u.id, role: u.role, status: u.status, name: u.name, email: u.email, candidateId: u.candidate?.id ?? null, vendorId: u.vendor?.id ?? null };
  const rep: ReportRec = {
    id: run.reportId, code: run.report.code, reportType: run.report.reportType, defaultUnit: run.report.defaultUnit,
    projectCode: run.report.project?.code ?? null, periodEnd: run.report.periodEnd, ancestors: await ancestorsOf(run.reportId),
  };

  for (;;) {
    const rows = await prisma.clientReportRow.findMany({ where: { runId, status: "PENDING" }, select: { id: true, data: true }, orderBy: { rowNumber: "asc" }, take: CHUNK });
    if (!rows.length) break;
    if (!actor || actor.status !== "ACTIVE") {
      await prisma.clientReportRow.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: "PENDING" }, data: { status: "FAILED", processedAt: new Date(), errors: [{ field: "row", message: "The user who started this import is no longer active" }] } });
    } else {
      const parsed = rows.map((r) => parseReportRow((r.data ?? {}) as Record<string, string>, { reportType: rep.reportType, defaultProjectCode: rep.projectCode, periodEnd: rep.periodEnd }));
      const ctx = await buildReportRowContext(prisma, parsed.flatMap((p) => (p.ok ? [p.value] : [])));
      let progressed = 0;
      for (const row of rows) {
        if (await processRow(ctx, actor, rep, runId, row)) progressed++;
        if (progressed > 0 && progressed % 50 === 0) await refreshReportCounters(rep.id, runId);
      }
      if (progressed === 0) await new Promise((r) => setTimeout(r, 300));
    }
    await refreshReportCounters(rep.id, runId);
  }

  const t = await refreshReportCounters(rep.id, runId);
  const ok = t.success + t.updated + t.duplicate;
  const status = t.pending > 0 ? "PROCESSING" : t.failed + t.unmapped === 0 ? "COMPLETED" : ok > 0 ? "PARTIALLY_SUCCESSFUL" : "FAILED";
  // Eligible payouts for every work record this report touched (already recalculated per record).
  const touched = await prisma.clientReportRow.findMany({ where: { reportId: rep.id, workRecordId: { not: null } }, select: { workRecordId: true }, distinct: ["workRecordId"] });
  const agg = await prisma.workRecord.aggregate({
    where: { id: { in: touched.map((x) => x.workRecordId!) } },
    _sum: { eligibleQty: true, candidatePayout: true, vendorPayout: true, clientBillable: true },
    _count: { _all: true },
  });
  const payoutSummary = {
    workRecords: agg._count._all,
    eligibleQty: (agg._sum.eligibleQty ?? 0).toString(),
    candidatePayout: (agg._sum.candidatePayout ?? 0).toString(),
    vendorPayout: (agg._sum.vendorPayout ?? 0).toString(),
    clientBillable: (agg._sum.clientBillable ?? 0).toString(),
    calculatedAt: new Date().toISOString(),
  };
  await prisma.$transaction(async (tx) => {
    await tx.clientReportRun.update({ where: { id: runId }, data: { status: "COMPLETED", finishedAt: new Date() } });
    await tx.clientReport.update({ where: { id: rep.id }, data: { status, finishedAt: status === "PROCESSING" ? null : new Date(), payoutSummary } });
    const r = await tx.clientReportRun.findUniqueOrThrow({ where: { id: runId } });
    await audit(tx, { actorId: run.triggeredById, action: "report.run_completed", entityType: "ClientReport", entityId: rep.id, after: { runId, kind: run.kind, created: r.successCount, updated: r.updatedCount, duplicates: r.duplicateCount, unmapped: r.unmappedCount, failed: r.failedCount, reportStatus: status } });
    if (r.unmappedCount > 0) {
      const projects = await tx.clientReportRow.findMany({ where: { runId, status: "UNMAPPED", projectId: { not: null } }, select: { projectId: true }, distinct: ["projectId"] });
      for (const p of projects)
        await notifyProjectStaff(tx, p.projectId!, { type: "mapping.required", title: `${rep.code}: ${plural(r.unmappedCount, "row")} ${r.unmappedCount === 1 ? "needs" : "need"} external ID mapping`, body: "Unknown external IDs are waiting in the Unmapped queue.", link: "/external-ids?tab=unmapped" });
    }
    await notifyUsers(tx, [run.triggeredById, run.report.uploadedById], {
      type: r.failedCount > 0 ? "import.partial_failure" : "import.completed",
      title: `Report ${rep.code} ${status === "COMPLETED" ? "imported" : status === "FAILED" ? "failed" : "imported with issues"}`,
      body: `${r.successCount} created, ${r.updatedCount} updated, ${r.duplicateCount} unchanged, ${r.unmappedCount} unmapped, ${r.failedCount} failed`,
      link: `/reports/${rep.id}`,
    });
  });
}

export async function markReportRunFailed(runId: string, error: string) {
  const run = await prisma.clientReportRun.findUnique({ where: { id: runId } });
  if (!run || run.status === "COMPLETED") return;
  const t = await refreshReportCounters(run.reportId, runId);
  await prisma.clientReportRun.update({ where: { id: runId }, data: { status: "FAILED", error: error.slice(0, 1000), finishedAt: new Date() } });
  await prisma.clientReport.update({
    where: { id: run.reportId },
    data: {
      lastError: `Processing stopped: ${error.slice(0, 500)}. ${plural(t.pending, "row")} ${t.pending === 1 ? "is" : "are"} still pending — use Resume to continue.`,
      status: t.pending > 0 ? "PROCESSING" : t.failed + t.unmapped === 0 ? "COMPLETED" : t.success + t.updated + t.duplicate > 0 ? "PARTIALLY_SUCCESSFUL" : "FAILED",
    },
  });
}
