/**
 * Bulk Assignment imports.
 *
 * Lifecycle:  upload (UPLOADED) → map columns + validate preview (VALIDATING → UPLOADED)
 *             → confirm (PROCESSING, queued) → worker → COMPLETED | PARTIALLY_SUCCESSFUL | FAILED
 *             → edit failed rows → retry selected failed rows (PROCESSING again) …
 *
 * Every row is processed in its own transaction by the worker (see imports/processor.ts);
 * there is never an all-or-nothing transaction over the file.
 */
import { Prisma, type ImportRowStatus, type ImportStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import { applyMapping, detectMapping, IMPORT_FIELDS, mappingProblems, type ColumnMapping } from "../imports/columns";
import { templateFile, toCsv, toXlsx } from "../imports/files";
import { detectFileType, parseSpreadsheet } from "../imports/parse-file";
import { enqueueRun } from "../imports/queue";
import { refreshCounters } from "../imports/counters";
import { can, type Actor } from "../rbac";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { buildContext, canManageProject, ROW_FIELDS, validateRow, type AssignmentRowInput, type RowError } from "./assignment-core";
import { assertCan, assertCanWrite, paged, paginate, type RequestMeta } from "./context";

const ACTIVE_STATUSES: ImportStatus[] = ["VALIDATING", "PROCESSING"];
const STALE_MS = 5 * 60 * 1000;

function assertImporter(actor: Actor) {
  assertCan(actor, "assignment:import");
  assertCanWrite(actor);
}

/** Admins see every import; project managers see the imports they uploaded. */
function importScope(actor: Actor): Prisma.AssignmentImportWhereInput {
  if (can(actor.role, "assignment:manage_all")) return {};
  if (actor.role === "PROJECT_MANAGER") return { uploadedById: actor.id };
  return { id: "__none__" };
}

async function loadImport(actor: Actor, id: string) {
  assertCan(actor, "assignment:import");
  const imp = await prisma.assignmentImport.findFirst({
    where: { AND: [importScope(actor), { id }] },
    include: { project: { select: { id: true, code: true, name: true } } },
  });
  if (!imp) throw NotFound("Import");
  return imp;
}

async function resolveDefaultProject(actor: Actor, projectId: string | null | undefined) {
  if (!projectId) return null;
  const ctx = await buildContext(prisma, [], { projectIds: [projectId] });
  const p = ctx.projects.get(projectId);
  if (!p) throw BadRequest("Default project not found.", { projectId: ["Project not found"] });
  if (!canManageProject(actor, p)) throw Forbidden(`You are not authorised to assign candidates on ${p.code}.`);
  return { id: p.id, code: p.code };
}

// ─────────────── Upload ───────────────

export async function createImport(
  actor: Actor,
  file: { name: string; buffer: Buffer },
  opts: { projectId?: string | null; mode?: "CREATE" | "UPSERT" } = {},
  meta: RequestMeta = {},
) {
  assertImporter(actor);
  const type = detectFileType(file.name, file.buffer);
  const sheet = parseSpreadsheet(file.buffer, type);
  const project = await resolveDefaultProject(actor, opts.projectId);
  const mapping = detectMapping(sheet.headers);

  const imp = await prisma.$transaction(
    async (tx) => {
      const code = await nextCode(tx, "import");
      const created = await tx.assignmentImport.create({
        data: {
          code,
          fileName: file.name.slice(0, 255),
          fileType: type,
          fileSize: file.buffer.length,
          mode: opts.mode ?? "CREATE",
          projectId: project?.id ?? null,
          headers: sheet.headers,
          columnMapping: mapping as Prisma.InputJsonValue,
          totalRows: sheet.rows.length,
          pendingCount: sheet.rows.length,
          uploadedById: actor.id,
        },
      });
      for (let i = 0; i < sheet.rows.length; i += 1000) {
        await tx.assignmentImportRow.createMany({
          data: sheet.rows.slice(i, i + 1000).map((r) => ({
            importId: created.id,
            rowNumber: r.rowNumber,
            raw: r.raw,
            data: applyMapping(r.raw, mapping),
          })),
        });
      }
      await audit(tx, { actorId: actor.id, action: "import.uploaded", entityType: "AssignmentImport", entityId: created.id, after: { code, fileName: file.name, rows: sheet.rows.length }, ipAddress: meta.ip });
      return created;
    },
    { timeout: 60_000 },
  );

  return {
    import: await getImport(actor, imp.id),
    headers: sheet.headers,
    mapping,
    preview: sheet.rows.slice(0, 20),
  };
}

// ─────────────── Read ───────────────

export async function getImport(actor: Actor, id: string) {
  const imp = await loadImport(actor, id);
  const runs = await prisma.assignmentImportRun.findMany({
    where: { importId: id },
    include: { triggeredBy: { select: { name: true } } },
    orderBy: { queuedAt: "asc" },
  });
  const uploadedBy = await prisma.user.findUnique({ where: { id: imp.uploadedById }, select: { name: true } });
  const latest = runs[runs.length - 1];
  const lastActivity = await prisma.assignmentImportRow.aggregate({ where: { importId: id }, _max: { processedAt: true } });
  const activityAt = lastActivity._max.processedAt ?? latest?.startedAt ?? latest?.queuedAt ?? null;
  const stale =
    imp.status === "PROCESSING" &&
    !!latest &&
    (latest.status === "FAILED" || (!!activityAt && Date.now() - activityAt.getTime() > STALE_MS));
  return {
    id: imp.id,
    code: imp.code,
    fileName: imp.fileName,
    fileType: imp.fileType,
    fileSize: imp.fileSize,
    mode: imp.mode,
    status: imp.status,
    project: imp.project,
    headers: imp.headers,
    columnMapping: (imp.columnMapping ?? {}) as ColumnMapping,
    totals: {
      total: imp.totalRows,
      success: imp.successCount,
      updated: imp.updatedCount,
      failed: imp.failedCount,
      duplicate: imp.duplicateCount,
      pending: imp.pendingCount,
      processed: imp.totalRows - imp.pendingCount,
    },
    validationSummary: imp.validationSummary as ValidationSummary | null,
    validatedAt: imp.validatedAt,
    lastError: imp.lastError,
    uploadedBy: uploadedBy?.name ?? null,
    createdAt: imp.createdAt,
    startedAt: imp.startedAt,
    finishedAt: imp.finishedAt,
    canResume: stale,
    runs: runs.map((r) => ({
      id: r.id, kind: r.kind, status: r.status, rowCount: r.rowCount, successCount: r.successCount, updatedCount: r.updatedCount,
      failedCount: r.failedCount, duplicateCount: r.duplicateCount, attempts: r.attempts, error: r.error,
      triggeredBy: r.triggeredBy.name, queuedAt: r.queuedAt, startedAt: r.startedAt, finishedAt: r.finishedAt,
    })),
  };
}
export type ImportDetail = Awaited<ReturnType<typeof getImport>>;

const importListSchema = listQuery.extend({
  status: z.enum(["UPLOADED", "VALIDATING", "PROCESSING", "PARTIALLY_SUCCESSFUL", "COMPLETED", "FAILED"]).optional().catch(undefined),
});

export async function listImports(actor: Actor, raw: unknown) {
  assertCan(actor, "assignment:import");
  const q = parse(importListSchema, raw);
  const and: Prisma.AssignmentImportWhereInput[] = [importScope(actor)];
  if (q.status) and.push({ status: q.status });
  if (q.q) and.push({ OR: [{ code: { contains: q.q, mode: "insensitive" } }, { fileName: { contains: q.q, mode: "insensitive" } }] });
  const where = { AND: and };
  const [items, total] = await prisma.$transaction([
    prisma.assignmentImport.findMany({
      where,
      include: { project: { select: { id: true, code: true, name: true } }, uploadedBy: { select: { name: true } }, _count: { select: { runs: true } } },
      orderBy: { createdAt: "desc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.assignmentImport.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

const rowListSchema = listQuery.extend({
  status: z.enum(["PENDING", "SUCCESS", "UPDATED", "DUPLICATE", "FAILED"]).optional().catch(undefined),
});

export async function listImportRows(actor: Actor, importId: string, raw: unknown) {
  await loadImport(actor, importId);
  const q = parse(rowListSchema, { pageSize: 50, ...(raw as object) });
  const where: Prisma.AssignmentImportRowWhereInput = { importId, ...(q.status ? { status: q.status } : {}) };
  if (q.q) {
    where.OR = ROW_FIELDS.map((f) => ({ data: { path: [f], string_contains: q.q } }));
  }
  const [rows, total] = await prisma.$transaction([
    prisma.assignmentImportRow.findMany({
      where,
      include: { assignment: { select: { id: true, code: true } } },
      orderBy: { rowNumber: "asc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.assignmentImportRow.count({ where }),
  ]);
  return paged(
    rows.map((r) => ({
      id: r.id, rowNumber: r.rowNumber, status: r.status, data: r.data as Record<string, string>, raw: r.raw as Record<string, string>,
      errors: (r.errors ?? []) as unknown as RowError[], assignment: r.assignment, attempts: r.attempts, editedAt: r.editedAt, processedAt: r.processedAt,
    })),
    total, q.page, q.pageSize,
  );
}

// ─────────────── Mapping & validation preview ───────────────

export interface ValidationSummary {
  total: number;
  willCreate: number;
  willUpdate: number;
  duplicates: number;
  invalid: number;
  errorsByField: Record<string, number>;
  issues: { rowNumber: number; errors: RowError[] }[];
  preview: { rowNumber: number; data: Record<string, string>; outcome: "create" | "update" | "duplicate" | "invalid"; errors: RowError[] }[];
}

const mappingSchema = z.object({
  mapping: z.record(z.string(), z.string().nullable()),
  mode: z.enum(["CREATE", "UPSERT"]).default("CREATE"),
  projectId: z.string().nullish(),
});

/**
 * Applies the column mapping to every row (one SQL statement) and dry-runs the
 * validation engine against current data. Nothing is written to assignments.
 */
export async function validateImport(actor: Actor, importId: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  const imp = await loadImport(actor, importId);
  const input = parse(mappingSchema, raw);
  const project = await resolveDefaultProject(actor, input.projectId);
  const mapping: ColumnMapping = {};
  for (const def of IMPORT_FIELDS) mapping[def.field] = input.mapping[def.field] || null;
  const problems = mappingProblems(mapping, imp.headers, !!project);
  if (problems.length) throw BadRequest(problems[0], { mapping: problems });

  const locked = await prisma.assignmentImport.updateMany({ where: { id: importId, status: "UPLOADED", startedAt: null }, data: { status: "VALIDATING" } });
  if (locked.count !== 1) throw Conflict("This import has already been confirmed or is being validated.");

  try {
    // Re-derive every row's mapped data from its raw cells in a single statement.
    const pairs = IMPORT_FIELDS.map((d) =>
      mapping[d.field] ? Prisma.sql`${d.field}::text, coalesce(btrim(raw ->> ${mapping[d.field]}), '')` : Prisma.sql`${d.field}::text, ''`,
    );
    await prisma.$executeRaw`UPDATE "AssignmentImportRow" SET data = jsonb_build_object(${Prisma.join(pairs)}), "updatedAt" = now() WHERE "importId" = ${importId}`;

    const rows = await prisma.assignmentImportRow.findMany({ where: { importId }, select: { rowNumber: true, data: true }, orderBy: { rowNumber: "asc" } });
    const summary = await dryRun(actor, rows.map((r) => ({ rowNumber: r.rowNumber, data: r.data as AssignmentRowInput })), project?.code ?? null, input.mode);

    await prisma.assignmentImport.update({
      where: { id: importId },
      data: {
        status: "UPLOADED",
        mode: input.mode,
        projectId: project?.id ?? null,
        columnMapping: mapping as Prisma.InputJsonValue,
        validationSummary: summary as unknown as Prisma.InputJsonValue,
        validatedAt: new Date(),
      },
    });
    await audit(prisma, { actorId: actor.id, action: "import.validated", entityType: "AssignmentImport", entityId: importId, after: { willCreate: summary.willCreate, willUpdate: summary.willUpdate, duplicates: summary.duplicates, invalid: summary.invalid }, ipAddress: meta.ip });
    return summary;
  } catch (e) {
    await prisma.assignmentImport.updateMany({ where: { id: importId, status: "VALIDATING" }, data: { status: "UPLOADED" } });
    throw e;
  }
}

/** Predicts each row's outcome against the current database plus earlier rows in the same file. */
async function dryRun(actor: Actor, rows: { rowNumber: number; data: AssignmentRowInput }[], defaultProjectCode: string | null, mode: "CREATE" | "UPSERT"): Promise<ValidationSummary> {
  const ctx = await buildContext(prisma, rows.map((r) => ({ ...r.data, projectCode: r.data.projectCode || defaultProjectCode || "" })));
  const projectIds = [...new Set([...ctx.projects.values()].map((p) => p.id))];
  const existing = await prisma.candidateAssignment.findMany({
    where: { projectId: { in: projectIds } },
    select: { code: true, projectId: true, candidateId: true, languageId: true, workTypeId: true, platformId: true, externalCandidateId: true, status: true },
  });
  const byScope = new Map(existing.map((a) => [`${a.projectId}|${a.candidateId}|${a.languageId}|${a.workTypeId}`, a]));
  // External IDs are optional: only assignments that have one can collide on it.
  const byExt = new Map(existing.filter((a) => a.externalCandidateId).map((a) => [`${a.projectId}|${a.externalCandidateId}`, a]));

  const summary: ValidationSummary = { total: rows.length, willCreate: 0, willUpdate: 0, duplicates: 0, invalid: 0, errorsByField: {}, issues: [], preview: [] };
  for (const row of rows) {
    const res = validateRow(ctx, actor, row.data, { defaultProjectCode });
    let outcome: ValidationSummary["preview"][number]["outcome"];
    let errors: RowError[] = [];
    if (!res.ok) {
      outcome = "invalid";
      errors = res.errors;
    } else {
      const v = res.value;
      const scopeKey = `${v.projectId}|${v.candidateId}|${v.languageId}|${v.workTypeId}`;
      const extKey = v.externalCandidateId ? `${v.projectId}|${v.externalCandidateId}` : null;
      const cur = byScope.get(scopeKey);
      const extHolder = extKey ? byExt.get(extKey) : undefined;
      if (extHolder && extHolder !== cur) {
        outcome = "invalid";
        errors = [{ field: "externalCandidateId", message: `External ID ${v.externalCandidateId} is already mapped to ${extHolder.code}` }];
      } else if (cur && cur.status !== "REMOVED" && (!v.externalCandidateId || cur.externalCandidateId === v.externalCandidateId) && cur.platformId === v.platformId) {
        outcome = mode === "UPSERT" ? "update" : "duplicate";
      } else if (cur && cur.status !== "REMOVED" && mode === "CREATE") {
        outcome = "invalid";
        errors = [{ field: "externalCandidateId", message: `Already assigned as ${cur.code}${cur.externalCandidateId ? ` with external ID ${cur.externalCandidateId}` : ""}; use "Update existing" mode to change it` }];
      } else {
        outcome = cur ? "update" : "create";
        // Track this row so later rows in the same file see it.
        const synthetic = { code: `row ${row.rowNumber}`, projectId: v.projectId, candidateId: v.candidateId, languageId: v.languageId, workTypeId: v.workTypeId, platformId: v.platformId, externalCandidateId: v.externalCandidateId ?? cur?.externalCandidateId ?? null, status: "ASSIGNED" as const };
        if (cur && v.externalCandidateId && cur.externalCandidateId) byExt.delete(`${cur.projectId}|${cur.externalCandidateId}`);
        byScope.set(scopeKey, synthetic);
        if (synthetic.externalCandidateId) byExt.set(`${v.projectId}|${synthetic.externalCandidateId}`, synthetic);
      }
    }
    if (outcome === "create") summary.willCreate++;
    else if (outcome === "update") summary.willUpdate++; // UPSERT dry run counts identical rows as possible updates; worker reports unchanged ones as duplicates
    else if (outcome === "duplicate") summary.duplicates++;
    else {
      summary.invalid++;
      for (const e of errors) summary.errorsByField[e.field] = (summary.errorsByField[e.field] ?? 0) + 1;
      if (summary.issues.length < 200) summary.issues.push({ rowNumber: row.rowNumber, errors });
    }
    if (summary.preview.length < 25) summary.preview.push({ rowNumber: row.rowNumber, data: row.data as Record<string, string>, outcome, errors });
  }
  return summary;
}

// ─────────────── Confirm / retry / resume ───────────────

export async function confirmImport(actor: Actor, importId: string, meta: RequestMeta = {}) {
  assertImporter(actor);
  const imp = await loadImport(actor, importId);
  if (!imp.validatedAt) throw BadRequest("Map the columns and review the validation summary before confirming.");
  const run = await prisma.$transaction(async (tx) => {
    // Conditional transition guards against double-confirm (two clicks, two tabs).
    const ok = await tx.assignmentImport.updateMany({
      where: { id: importId, status: "UPLOADED", startedAt: null },
      data: { status: "PROCESSING", startedAt: new Date(), lastError: null },
    });
    if (ok.count !== 1) throw Conflict("This import has already been started.");
    const r = await tx.assignmentImportRun.create({ data: { importId, kind: "INITIAL", rowCount: imp.totalRows, triggeredById: actor.id } });
    await tx.assignmentImportRow.updateMany({ where: { importId, status: "PENDING" }, data: { runId: r.id } });
    await audit(tx, { actorId: actor.id, action: "import.confirmed", entityType: "AssignmentImport", entityId: importId, after: { runId: r.id, rows: imp.totalRows }, ipAddress: meta.ip });
    return r;
  });
  await enqueueOrFail(importId, run.id);
  return getImport(actor, importId);
}

const editSchema = z.object({
  data: z.object(Object.fromEntries(ROW_FIELDS.map((f) => [f, z.string().max(200).optional()])) as Record<(typeof ROW_FIELDS)[number], z.ZodOptional<z.ZodString>>),
});

/** Edits a failed row's mapped values and re-validates it immediately (no write until retried). */
export async function editImportRow(actor: Actor, importId: string, rowId: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  const imp = await loadImport(actor, importId);
  if (ACTIVE_STATUSES.includes(imp.status)) throw Conflict("Rows cannot be edited while the import is being processed.");
  const row = await prisma.assignmentImportRow.findFirst({ where: { id: rowId, importId } });
  if (!row) throw NotFound("Row");
  if (row.status !== "FAILED") throw BadRequest("Only failed rows can be edited. Successful rows are never re-processed.");
  const { data } = parse(editSchema, raw);
  const next = { ...(row.data as Record<string, string>) };
  for (const [k, v] of Object.entries(data)) if (v !== undefined) next[k] = v.trim();
  const ctx = await buildContext(prisma, [{ ...next, projectCode: next.projectCode || imp.project?.code || "" }]);
  const res = validateRow(ctx, actor, next, { defaultProjectCode: imp.project?.code });
  const errors: RowError[] = res.ok ? [] : res.errors;
  const updated = await prisma.assignmentImportRow.update({
    where: { id: rowId },
    data: { data: next, errors: errors as unknown as Prisma.InputJsonValue, editedAt: new Date(), editedById: actor.id },
  });
  await audit(prisma, { actorId: actor.id, action: "import.row_edited", entityType: "AssignmentImport", entityId: importId, before: { rowNumber: row.rowNumber, data: row.data }, after: { data: next }, ipAddress: meta.ip });
  return { id: updated.id, rowNumber: updated.rowNumber, status: updated.status, data: next, errors, readyToRetry: res.ok };
}

const retrySchema = z.object({ rowIds: z.array(z.string()).max(10_000).optional() });

/** Re-queues failed rows only (all, or the selected ones). Successful rows are never touched. */
export async function retryImport(actor: Actor, importId: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  await loadImport(actor, importId);
  const { rowIds } = parse(retrySchema, raw ?? {});
  const run = await prisma.$transaction(async (tx) => {
    const ok = await tx.assignmentImport.updateMany({
      where: { id: importId, status: { in: ["PARTIALLY_SUCCESSFUL", "FAILED", "COMPLETED"] } },
      data: { status: "PROCESSING", lastError: null, finishedAt: null },
    });
    if (ok.count !== 1) throw Conflict("This import is not in a state that can be retried (it may already be processing).");
    const r = await tx.assignmentImportRun.create({ data: { importId, kind: "RETRY", triggeredById: actor.id } });
    const moved = await tx.assignmentImportRow.updateMany({
      where: { importId, status: "FAILED", ...(rowIds?.length ? { id: { in: rowIds } } : {}) },
      data: { status: "PENDING", runId: r.id, errors: Prisma.DbNull },
    });
    if (moved.count === 0) throw BadRequest(rowIds?.length ? "None of the selected rows are failed rows." : "There are no failed rows to retry.");
    await tx.assignmentImportRun.update({ where: { id: r.id }, data: { rowCount: moved.count } });
    await refreshCounters(tx, importId, r.id);
    await audit(tx, { actorId: actor.id, action: "import.retry", entityType: "AssignmentImport", entityId: importId, after: { runId: r.id, rows: moved.count }, ipAddress: meta.ip });
    return r;
  });
  await enqueueOrFail(importId, run.id);
  return getImport(actor, importId);
}

/** Recovers an import whose worker died or whose queue lost the job: pending rows move to a new run. */
export async function resumeImport(actor: Actor, importId: string, meta: RequestMeta = {}) {
  assertImporter(actor);
  const detail = await getImport(actor, importId);
  if (!detail.canResume) throw BadRequest("This import is progressing normally and does not need to be resumed.");
  const run = await prisma.$transaction(async (tx) => {
    const prev = await tx.assignmentImportRun.findFirst({ where: { importId }, orderBy: { queuedAt: "desc" } });
    if (prev && prev.status !== "COMPLETED") await tx.assignmentImportRun.update({ where: { id: prev.id }, data: { status: "FAILED", finishedAt: new Date(), error: prev.error ?? "Superseded by a resume" } });
    const r = await tx.assignmentImportRun.create({ data: { importId, kind: "RESUME", triggeredById: actor.id } });
    const moved = await tx.assignmentImportRow.updateMany({ where: { importId, status: "PENDING" }, data: { runId: r.id } });
    await tx.assignmentImportRun.update({ where: { id: r.id }, data: { rowCount: moved.count } });
    await tx.assignmentImport.update({ where: { id: importId }, data: { status: "PROCESSING", lastError: null } });
    await audit(tx, { actorId: actor.id, action: "import.resumed", entityType: "AssignmentImport", entityId: importId, after: { runId: r.id, rows: moved.count }, ipAddress: meta.ip });
    return r;
  });
  await enqueueOrFail(importId, run.id);
  return getImport(actor, importId);
}

async function enqueueOrFail(importId: string, runId: string) {
  try {
    await enqueueRun(runId);
  } catch (e) {
    const msg = `Could not queue the import for processing: ${(e as Error).message}`;
    await prisma.assignmentImportRun.update({ where: { id: runId }, data: { status: "FAILED", error: msg, finishedAt: new Date() } });
    await prisma.assignmentImport.update({ where: { id: importId }, data: { lastError: msg } });
    throw new Error(msg);
  }
}

// ─────────────── Files ───────────────

export async function importTemplate(format: "csv" | "xlsx") {
  const [languages, workTypes, platforms] = await Promise.all([
    prisma.language.findMany({ orderBy: { name: "asc" } }),
    prisma.workType.findMany({ orderBy: { name: "asc" } }),
    prisma.platform.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  return templateFile(format, {
    languages: languages.map((l) => `${l.name} (${l.code})`),
    workTypes: workTypes.map((w) => w.name),
    platforms: platforms.map((p) => p.name),
  });
}

/** Error report / failed-records download: original columns + current (possibly edited) values + status + errors. */
export async function importReport(actor: Actor, importId: string, opts: { status?: string; format?: string }) {
  const imp = await loadImport(actor, importId);
  const status = opts.status === "ALL" ? undefined : ((opts.status as ImportRowStatus) ?? "FAILED");
  const rows = await prisma.assignmentImportRow.findMany({
    where: { importId, ...(status ? { status } : {}) },
    include: { assignment: { select: { code: true } } },
    orderBy: { rowNumber: "asc" },
  });
  const header = ["Row", ...IMPORT_FIELDS.map((f) => f.label), "Result", "Assignment ID", "Errors"];
  const body = rows.map((r) => {
    const d = r.data as Record<string, string>;
    return [
      r.rowNumber,
      ...IMPORT_FIELDS.map((f) => d[f.field] ?? ""),
      r.status,
      r.assignment?.code ?? "",
      ((r.errors ?? []) as unknown as RowError[]).map((e) => e.message).join(" | "),
    ];
  });
  const format = opts.format === "xlsx" ? "xlsx" : "csv";
  const buffer = format === "csv" ? toCsv([header, ...body]) : toXlsx([{ name: "Rows", rows: [header, ...body] }]);
  const suffix = status ? status.toLowerCase() : "all";
  return { buffer, fileName: `${imp.code}-${suffix}.${format}`, contentType: format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
}
