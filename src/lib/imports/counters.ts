import type { ImportRowStatus } from "@prisma/client";
import type { prisma } from "../db";

type CountDb = Pick<typeof prisma, "assignmentImportRow" | "assignmentImport" | "assignmentImportRun">;

export async function refreshCounters(db: CountDb, importId: string, runId?: string) {
  const all = await db.assignmentImportRow.groupBy({ by: ["status"], where: { importId }, _count: { _all: true } });
  const c = (rows: typeof all, s: ImportRowStatus) => rows.find((r) => r.status === s)?._count._all ?? 0;
  await db.assignmentImport.update({
    where: { id: importId },
    data: { successCount: c(all, "SUCCESS"), updatedCount: c(all, "UPDATED"), failedCount: c(all, "FAILED"), duplicateCount: c(all, "DUPLICATE"), pendingCount: c(all, "PENDING") },
  });
  if (runId) {
    const mine = await db.assignmentImportRow.groupBy({ by: ["status"], where: { runId }, _count: { _all: true } });
    await db.assignmentImportRun.update({
      where: { id: runId },
      data: { successCount: c(mine, "SUCCESS"), updatedCount: c(mine, "UPDATED"), failedCount: c(mine, "FAILED"), duplicateCount: c(mine, "DUPLICATE") },
    });
  }
  return { success: c(all, "SUCCESS"), updated: c(all, "UPDATED"), failed: c(all, "FAILED"), duplicate: c(all, "DUPLICATE"), pending: c(all, "PENDING") };
}

