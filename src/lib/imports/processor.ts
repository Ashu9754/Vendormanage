/**
 * Processes one import run. Each row gets its OWN transaction:
 *   lock the row (FOR UPDATE SKIP LOCKED, only if still PENDING for this run)
 *   → validate → create/update/skip the assignment → record the row outcome.
 * A failure in one row never rolls back another. Rows already finished are
 * never re-processed, so a crashed or duplicated job is safe to re-run.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { notifyUsers } from "../notify";
import type { Actor } from "../rbac";
import { buildContext, isUniqueViolation, RowConflict, validateRow, writeAssignment, type AssignmentContext, type AssignmentRowInput, type RowError } from "../services/assignment-core";
import { refreshCounters } from "./counters";
import { plural } from "../format";

const CHUNK = 250;

type RowRec = { id: string; rowNumber: number; data: Prisma.JsonValue };
type ImportRec = { id: string; code: string; mode: "CREATE" | "UPSERT"; projectCode: string | null };

/** Infrastructure errors (DB unreachable, pool timeout) abort the run so the queue can retry it; data errors stay on the row. */
function isInfrastructureError(e: unknown) {
  if (e instanceof Prisma.PrismaClientInitializationError || e instanceof Prisma.PrismaClientRustPanicError) return true;
  if (e instanceof Prisma.PrismaClientKnownRequestError) return e.code.startsWith("P1") || e.code === "P2024" || e.code === "P2028";
  if (e instanceof Prisma.PrismaClientUnknownRequestError) return true;
  return false;
}

async function processRow(ctx: AssignmentContext, actor: Actor, imp: ImportRec, runId: string, row: RowRec): Promise<boolean> {
  const data = (row.data ?? {}) as AssignmentRowInput;
  const v = validateRow(ctx, actor, data, { defaultProjectCode: imp.projectCode });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "AssignmentImportRow"
          WHERE id = ${row.id} AND status = 'PENDING' AND "runId" = ${runId}
          FOR UPDATE SKIP LOCKED`;
        if (locked.length === 0) return false; // finished already, or another worker holds it
        const done = { attempts: { increment: 1 }, processedAt: new Date() };
        if (!v.ok) {
          await tx.assignmentImportRow.update({ where: { id: row.id }, data: { ...done, status: "FAILED", errors: v.errors as unknown as Prisma.InputJsonValue } });
          return true;
        }
        try {
          const { outcome, assignment } = await writeAssignment(tx, actor.id, v.value, imp.mode, imp.id, { source: "bulk_import", sourceRef: imp.code });
          const notes: RowError[] | null =
            outcome === "DUPLICATE" ? [{ field: "row", message: `Identical assignment already exists (${assignment.code}); nothing changed` }] : null;
          await tx.assignmentImportRow.update({
            where: { id: row.id },
            data: {
              ...done,
              status: outcome === "CREATED" ? "SUCCESS" : outcome === "UPDATED" ? "UPDATED" : "DUPLICATE",
              assignmentId: assignment.id,
              errors: notes ? (notes as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            },
          });
          if (outcome === "CREATED" && v.value.projectStatus !== "DRAFT")
            await notifyUsers(tx, [v.value.candidateUserId], {
              type: "assignment.created",
              title: `You have been assigned to ${v.value.projectName} — ${v.value.languageName} (${assignment.code})`,
              link: `/projects/${v.value.projectId}`,
            });
        } catch (e) {
          if (!(e instanceof RowConflict)) throw e;
          await tx.assignmentImportRow.update({ where: { id: row.id }, data: { ...done, status: "FAILED", errors: e.errors as unknown as Prisma.InputJsonValue } });
        }
        return true;
      });
    } catch (e) {
      // Another row/import inserted the same assignment concurrently: re-evaluate once (it becomes a duplicate).
      if (isUniqueViolation(e) && attempt === 0) continue;
      if (isInfrastructureError(e)) throw e;
      // Any other unexpected error is isolated to this row.
      await prisma.assignmentImportRow.updateMany({
        where: { id: row.id, status: "PENDING", runId },
        data: { status: "FAILED", attempts: { increment: 1 }, processedAt: new Date(), errors: [{ field: "row", message: `Unexpected error: ${(e as Error).message.slice(0, 300)}` }] },
      });
      return true;
    }
  }
  return false;
}

async function loadActor(userId: string): Promise<Actor | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, include: { candidate: { select: { id: true } }, vendor: { select: { id: true } } } });
  if (!u) return null;
  return { id: u.id, role: u.role, status: u.status, name: u.name, email: u.email, candidateId: u.candidate?.id ?? null, vendorId: u.vendor?.id ?? null };
}

export async function processRun(runId: string): Promise<void> {
  const run = await prisma.assignmentImportRun.findUnique({ where: { id: runId }, include: { import: { include: { project: { select: { code: true } } } } } });
  if (!run || run.status === "COMPLETED") return;
  const claimed = await prisma.assignmentImportRun.updateMany({
    where: { id: runId, status: { in: ["QUEUED", "RUNNING", "FAILED"] } },
    data: { status: "RUNNING", startedAt: run.startedAt ?? new Date(), attempts: { increment: 1 }, error: null },
  });
  if (claimed.count !== 1) return;

  const imp: ImportRec = { id: run.importId, code: run.import.code, mode: run.import.mode, projectCode: run.import.project?.code ?? null };
  // Authorise as the person who triggered this run, re-checked now (they may have been deactivated since).
  const actor = await loadActor(run.triggeredById);

  for (;;) {
    const rows = await prisma.assignmentImportRow.findMany({
      where: { runId, status: "PENDING" },
      select: { id: true, rowNumber: true, data: true },
      orderBy: { rowNumber: "asc" },
      take: CHUNK,
    });
    if (rows.length === 0) break;
    if (!actor || actor.status !== "ACTIVE") {
      await prisma.assignmentImportRow.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, status: "PENDING" },
        data: { status: "FAILED", processedAt: new Date(), errors: [{ field: "row", message: "The user who started this import is no longer active" }] },
      });
    } else {
      const ctx = await buildContext(prisma, rows.map((r) => ({ ...(r.data as AssignmentRowInput), projectCode: (r.data as AssignmentRowInput).projectCode || imp.projectCode || "" })));
      let progressed = 0;
      for (const row of rows) {
        if (await processRow(ctx, actor, imp, runId, row)) progressed++;
        if (progressed > 0 && progressed % 50 === 0) await refreshCounters(prisma, imp.id, runId); // live progress
      }
      // Every row in this chunk is locked by another worker: back off instead of spinning.
      if (progressed === 0) await new Promise((r) => setTimeout(r, 300));
    }
    await refreshCounters(prisma, imp.id, runId); // progress for the UI
  }

  const totals = await refreshCounters(prisma, imp.id, runId);
  const status = totals.pending > 0 ? "PROCESSING" : totals.failed === 0 ? "COMPLETED" : totals.success + totals.updated + totals.duplicate > 0 ? "PARTIALLY_SUCCESSFUL" : "FAILED";
  await prisma.$transaction(async (tx) => {
    await tx.assignmentImportRun.update({ where: { id: runId }, data: { status: "COMPLETED", finishedAt: new Date() } });
    await tx.assignmentImport.update({ where: { id: imp.id }, data: { status, finishedAt: status === "PROCESSING" ? null : new Date() } });
    const r = await tx.assignmentImportRun.findUniqueOrThrow({ where: { id: runId } });
    await audit(tx, {
      actorId: run.triggeredById,
      action: "import.run_completed",
      entityType: "AssignmentImport",
      entityId: imp.id,
      after: { runId, kind: run.kind, created: r.successCount, updated: r.updatedCount, duplicates: r.duplicateCount, failed: r.failedCount, importStatus: status },
    });
    await notifyUsers(tx, [run.triggeredById, run.import.uploadedById], {
      type: r.failedCount > 0 ? "import.partial_failure" : "import.completed",
      title: `Import ${imp.code} ${status === "COMPLETED" ? "completed" : status === "FAILED" ? "failed" : "finished with errors"}`,
      body: `${r.successCount} created, ${r.updatedCount} updated, ${r.duplicateCount} duplicates, ${r.failedCount} failed`,
      link: `/projects/bulk/${imp.id}`,
    });
  });
}

/** Called when the queue gives up on a run: rows already processed stay; pending rows can be resumed. */
export async function markRunFailed(runId: string, error: string) {
  const run = await prisma.assignmentImportRun.findUnique({ where: { id: runId } });
  if (!run || run.status === "COMPLETED") return;
  const totals = await refreshCounters(prisma, run.importId, runId);
  const anyOk = totals.success + totals.updated + totals.duplicate > 0;
  await prisma.assignmentImportRun.update({ where: { id: runId }, data: { status: "FAILED", error: error.slice(0, 1000), finishedAt: new Date() } });
  await prisma.assignmentImport.update({
    where: { id: run.importId },
    data: {
      lastError: `Processing stopped: ${error.slice(0, 500)}. ${plural(totals.pending, "row")} ${totals.pending === 1 ? "is" : "are"} still pending — use Resume to continue.`,
      // Keep PROCESSING while rows are pending so "Resume" is offered; otherwise settle the status.
      status: totals.pending > 0 ? "PROCESSING" : totals.failed === 0 ? "COMPLETED" : anyOk ? "PARTIALLY_SUCCESSFUL" : "FAILED",
    },
  });
}
