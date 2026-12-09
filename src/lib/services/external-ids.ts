/**
 * External ID Mapping module.
 *
 * The live mapping (platform, project, external candidate ID → TSB candidate,
 * assignment, language) is the assignment itself; this module exposes it,
 * its append-only history, and the Unmapped Records queue. Unknown IDs are
 * NEVER auto-mapped: an admin must explicitly link them to an assignment or
 * create one, after which only the affected report rows are re-processed.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "../errors";
import { can, type Actor } from "../rbac";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { buildContext, canManageProject, isUniqueViolation, recordMapping, RowConflict, validateRow, writeAssignment } from "./assignment-core";
import { assertCan, assertCanWrite, paged, paginate } from "./context";
import { requeueRows } from "./reports";

function mappingScope(actor: Actor): Prisma.CandidateAssignmentWhereInput {
  if (can(actor.role, "assignment:manage_all") || actor.role === "FINANCE") return {};
  if (actor.role === "PROJECT_MANAGER") return { project: { managers: { some: { userId: actor.id } } } };
  return { id: "__none__" };
}

const mappingListSchema = listQuery.extend({
  projectId: z.string().optional().transform((v) => v || undefined),
  platformId: z.string().optional().transform((v) => v || undefined),
  status: z.enum(["active", "removed"]).optional().catch(undefined),
});

export async function listMappings(actor: Actor, raw: unknown) {
  assertCan(actor, "mapping:manage");
  const q = parse(mappingListSchema, raw);
  const and: Prisma.CandidateAssignmentWhereInput[] = [mappingScope(actor)];
  if (q.projectId) and.push({ projectId: q.projectId });
  if (q.platformId) and.push({ platformId: q.platformId });
  if (q.status === "active") and.push({ status: { not: "REMOVED" } });
  if (q.status === "removed") and.push({ status: "REMOVED" });
  if (q.q)
    and.push({
      OR: [
        { externalCandidateId: { contains: q.q, mode: "insensitive" } },
        { code: { contains: q.q, mode: "insensitive" } },
        { candidate: { code: { contains: q.q, mode: "insensitive" } } },
        { candidate: { fullName: { contains: q.q, mode: "insensitive" } } },
      ],
    });
  const where = { AND: and };
  const [items, total] = await prisma.$transaction([
    prisma.candidateAssignment.findMany({
      where,
      select: {
        id: true, code: true, externalCandidateId: true, status: true, updatedAt: true,
        project: { select: { id: true, code: true, name: true } },
        candidate: { select: { id: true, code: true, fullName: true } },
        language: { select: { name: true } }, workType: { select: { name: true } }, platform: { select: { name: true } },
        _count: { select: { mappingHistory: true, workRecords: true } },
      },
      orderBy: { updatedAt: "desc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.candidateAssignment.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

const historySchema = listQuery.extend({ assignmentId: z.string().optional().transform((v) => v || undefined) });

export async function mappingHistory(actor: Actor, raw: unknown) {
  assertCan(actor, "mapping:manage");
  const q = parse(historySchema, raw);
  const where: Prisma.ExternalIdMappingHistoryWhereInput = {
    assignment: mappingScope(actor),
    ...(q.assignmentId ? { assignmentId: q.assignmentId } : {}),
    ...(q.q ? { OR: [{ externalCandidateId: { contains: q.q, mode: "insensitive" } }, { previousExternalId: { contains: q.q, mode: "insensitive" } }, { sourceRef: { contains: q.q, mode: "insensitive" } }] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.externalIdMappingHistory.findMany({
      where,
      include: { actor: { select: { name: true } }, assignment: { select: { id: true, code: true, project: { select: { code: true } }, candidate: { select: { code: true, fullName: true } }, language: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.externalIdMappingHistory.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

// ─────────────── Unmapped queue ───────────────

export async function unmappedQueue(actor: Actor, raw: unknown) {
  assertCan(actor, "mapping:manage");
  const q = parse(listQuery.extend({ projectId: z.string().optional().transform((v) => v || undefined) }), raw);
  const projectFilter: Prisma.ClientReportRowWhereInput =
    can(actor.role, "assignment:manage_all") ? {} : { report: { project: { managers: { some: { userId: actor.id } } } } };
  const where: Prisma.ClientReportRowWhereInput = {
    status: "UNMAPPED",
    ...projectFilter,
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.q ? { externalCandidateId: { contains: q.q, mode: "insensitive" } } : {}),
  };
  const groups = await prisma.clientReportRow.groupBy({
    by: ["projectId", "externalCandidateId", "platformId"],
    where,
    _count: { _all: true },
    _min: { createdAt: true },
    _max: { createdAt: true },
    orderBy: { _count: { id: "desc" } },
  });
  const total = groups.length;
  const page = groups.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  const projects = await prisma.project.findMany({ where: { id: { in: page.map((g) => g.projectId!).filter(Boolean) } }, select: { id: true, code: true, name: true, languages: { select: { language: { select: { id: true, name: true } } } }, workTypes: { select: { workType: { select: { id: true, name: true } } } }, platformId: true } });
  const platforms = await prisma.platform.findMany({ where: { id: { in: page.map((g) => g.platformId!).filter(Boolean) } }, select: { id: true, name: true } });
  const items = await Promise.all(
    page.map(async (g) => {
      const reports = await prisma.clientReportRow.findMany({ where: { ...where, projectId: g.projectId, externalCandidateId: g.externalCandidateId, platformId: g.platformId }, select: { report: { select: { id: true, code: true } } }, distinct: ["reportId"], take: 10 });
      const p = projects.find((x) => x.id === g.projectId);
      return {
        key: `${g.projectId}|${g.platformId ?? ""}|${g.externalCandidateId}`,
        projectId: g.projectId, externalCandidateId: g.externalCandidateId, platformId: g.platformId,
        project: p ? { id: p.id, code: p.code, name: p.name, languages: p.languages.map((l) => l.language), workTypes: p.workTypes.map((w) => w.workType) } : null,
        platform: platforms.find((x) => x.id === g.platformId) ?? null,
        rows: g._count._all, firstSeen: g._min.createdAt, lastSeen: g._max.createdAt,
        reports: reports.map((r) => r.report),
      };
    }),
  );
  return { items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
}

const resolveSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), projectId: z.string(), externalCandidateId: z.string().min(1).max(64), platformId: z.string().nullish(), assignmentId: z.string(), confirmReplace: z.boolean().default(false) }),
  z.object({ action: z.literal("create"), projectId: z.string(), externalCandidateId: z.string().min(1).max(64), platformId: z.string().nullish(), candidateId: z.string(), languageId: z.string(), workTypeId: z.string() }),
  z.object({ action: z.literal("dismiss"), projectId: z.string(), externalCandidateId: z.string().min(1).max(64), platformId: z.string().nullish(), reason: z.string().trim().min(3).max(500) }),
]);

/**
 * Resolves one unmapped external ID by explicit admin decision, then re-queues
 * every waiting report row with that ID (only those rows).
 */
export async function resolveUnmapped(actor: Actor, raw: unknown) {
  assertCan(actor, "mapping:manage");
  assertCanWrite(actor);
  const input = parse(resolveSchema, raw);
  const ext = input.externalCandidateId.trim();
  const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true, code: true, platformId: true, managers: { select: { userId: true } } } });
  if (!project) throw NotFound("Project");
  if (!canManageProject(actor, { managerIds: new Set(project.managers.map((m) => m.userId)) })) throw Forbidden(`You do not manage ${project.code}.`);
  const waiting = await prisma.clientReportRow.findMany({ where: { status: "UNMAPPED", projectId: project.id, externalCandidateId: ext, ...(input.platformId !== undefined ? { platformId: input.platformId ?? null } : {}) }, select: { id: true, reportId: true } });
  if (!waiting.length) throw BadRequest(`There are no unmapped rows for ${ext} on ${project.code}.`);

  let assignmentCode: string | null = null;
  if (input.action === "dismiss") {
    await prisma.clientReportRow.updateMany({
      where: { id: { in: waiting.map((w) => w.id) }, status: "UNMAPPED" },
      data: { status: "FAILED", errors: [{ field: "externalCandidateId", message: `Dismissed from the unmapped queue by ${actor.name}: ${input.reason}` }] as unknown as Prisma.InputJsonValue },
    });
    for (const rid of new Set(waiting.map((w) => w.reportId))) await recount(rid);
    await audit(prisma, { actorId: actor.id, action: "external_id.dismissed", entityType: "ExternalIdMapping", entityId: null, after: { project: project.code, externalCandidateId: ext, rows: waiting.length, reason: input.reason } });
    return { action: "dismiss", rows: waiting.length, requeued: 0 };
  }

  if (input.action === "link") {
    const a = await prisma.candidateAssignment.findUnique({ where: { id: input.assignmentId } });
    if (!a || a.projectId !== project.id) throw BadRequest("Choose an assignment on the same project.", { assignmentId: ["Invalid assignment"] });
    if (a.status === "REMOVED") throw BadRequest("That assignment is removed; reactivate it first.");
    if (a.externalCandidateId !== ext) {
      // No ID yet, or a migration placeholder: linking needs no confirmation.
      const placeholder = !a.externalCandidateId || a.externalCandidateId.startsWith("LEGACY-");
      if (!placeholder && !input.confirmReplace)
        throw Conflict(`${a.code} is currently mapped to ${a.externalCandidateId}. Confirm that ${ext} should replace it (the old ID stays in the mapping history).`);
      try {
        await prisma.$transaction(async (tx) => {
          const u = await tx.candidateAssignment.update({ where: { id: a.id }, data: { externalCandidateId: ext, ...(input.platformId ? { platformId: input.platformId } : {}) } });
          await recordMapping(tx, u, "CHANGED", actor.id, { source: "unmapped_resolution" }, a.externalCandidateId);
          await audit(tx, { actorId: actor.id, action: "external_id.linked", entityType: "CandidateAssignment", entityId: a.id, before: { externalCandidateId: a.externalCandidateId }, after: { externalCandidateId: ext } });
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw Conflict(`${ext} is already mapped to another assignment on ${project.code}.`);
        throw e;
      }
    }
    assignmentCode = a.code;
  } else {
    const ctx = await buildContext(prisma, [], { projectIds: [project.id], candidateIds: [input.candidateId] });
    const res = validateRow(ctx, actor, { projectCode: project.id, candidateCode: input.candidateId, language: input.languageId, workType: input.workTypeId, platform: input.platformId ?? "", externalCandidateId: ext });
    if (!res.ok) throw BadRequest(res.errors[0].message);
    try {
      const out = await prisma.$transaction((tx) => writeAssignment(tx, actor.id, res.value, "CREATE", null, { source: "unmapped_resolution" }));
      if (out.outcome === "DUPLICATE") throw BadRequest(`This candidate already has that assignment (${out.assignment.code}).`);
      assignmentCode = out.assignment.code;
      await audit(prisma, { actorId: actor.id, action: "external_id.assignment_created", entityType: "CandidateAssignment", entityId: out.assignment.id, after: { externalCandidateId: ext, project: project.code } });
    } catch (e) {
      if (e instanceof RowConflict) throw BadRequest(e.errors[0].message);
      throw e;
    }
  }

  // Re-process only the waiting rows, report by report.
  let requeued = 0;
  const skipped: string[] = [];
  for (const rid of new Set(waiting.map((w) => w.reportId))) {
    const ids = waiting.filter((w) => w.reportId === rid).map((w) => w.id);
    try {
      await requeueRows(rid, actor.id, { rowIds: ids, statuses: ["UNMAPPED"], kind: "RETRY" });
      requeued += ids.length;
    } catch {
      skipped.push(rid); // report busy — rows stay UNMAPPED and can be retried from the report
    }
  }
  return { action: input.action, assignment: assignmentCode, rows: waiting.length, requeued, skippedReports: skipped.length };
}

async function recount(reportId: string) {
  const { refreshReportCounters } = await import("../reports/processor");
  const t = await refreshReportCounters(reportId);
  if (t.pending === 0) {
    const ok = t.success + t.updated + t.duplicate;
    await prisma.clientReport.updateMany({ where: { id: reportId, status: { notIn: ["PROCESSING", "VALIDATING", "UPLOADED"] } }, data: { status: t.failed + t.unmapped === 0 ? "COMPLETED" : ok ? "PARTIALLY_SUCCESSFUL" : "FAILED" } });
  }
}
