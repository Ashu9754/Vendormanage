/**
 * Client Report Import Center.
 *
 * Upload → detect format → extract → detect/map columns → validate IDs →
 * check duplicates → validate values → preview → admin confirmation →
 * import valid rows (worker, one transaction per row) → update work records →
 * recalculate eligible payouts.
 *
 * History is never overwritten: the original file is stored byte-for-byte
 * (immutable at DB level), every report has a permanent RPT ID and version,
 * a correction is uploaded as a NEW version that supersedes (not replaces) the
 * old one, and every work-record change keeps previous and current values.
 */
import { createHash } from "node:crypto";
import { Prisma, type ReportRowStatus, type ReportStatus, type ReportType, type WorkUnit } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import { toCsv, toXlsx } from "../imports/files";
import { enqueueRun } from "../imports/queue";
import { can, type Actor } from "../rbac";
import { extractReport, fetchGoogleSheet, MIME, type ExtractedTable, type SourceFormat } from "../reports/extract";
import { detectReportMapping, parseReportRow, REPORT_FIELD_KEYS, REPORT_FIELDS, reportMappingProblems, type FieldError, type ReportMapping } from "../reports/fields";
import { refreshReportCounters } from "../reports/processor";
import { buildReportRowContext, resolveReportRow } from "../reports/row-context";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { assertCan, assertCanWrite, paged, paginate, type RequestMeta } from "./context";

export const REPORT_TYPES: ReportType[] = ["INITIAL_WORK", "QC", "REWORK", "FINAL_APPROVAL", "PAYMENT", "FINAL_SETTLEMENT"];
const BUSY: ReportStatus[] = ["VALIDATING", "PROCESSING"];
const STALE_MS = 5 * 60 * 1000;

function assertImporter(actor: Actor) {
  assertCan(actor, "reports:import");
  assertCanWrite(actor);
}

/** Admins and Finance see every report; Project Managers see reports for projects they manage or that they uploaded. */
function reportScope(actor: Actor): Prisma.ClientReportWhereInput {
  if (can(actor.role, "assignment:manage_all") || actor.role === "FINANCE") return {};
  if (actor.role === "PROJECT_MANAGER") return { OR: [{ uploadedById: actor.id }, { project: { managers: { some: { userId: actor.id } } } }] };
  return { id: "__none__" };
}

async function loadReport(actor: Actor, id: string) {
  if (!can(actor.role, "reports:import") && actor.role !== "FINANCE") throw Forbidden();
  const r = await prisma.clientReport.findFirst({ where: { AND: [reportScope(actor), { id }] }, include: { project: { select: { id: true, code: true, name: true } } } });
  if (!r) throw NotFound("Report");
  return r;
}

async function checkProject(actor: Actor, projectId: string | null | undefined) {
  if (!projectId) return null;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, managers: { select: { userId: true } } } });
  if (!p) throw BadRequest("Project not found.", { projectId: ["Project not found"] });
  if (!can(actor.role, "assignment:manage_all") && !p.managers.some((m) => m.userId === actor.id)) throw Forbidden(`You do not manage ${p.code}.`);
  return p;
}

const dateOpt = z.string().trim().nullish().transform((v) => (v ? v : null)).refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD")
  .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null));

const uploadSchema = z.object({
  reportType: z.enum(REPORT_TYPES as [ReportType, ...ReportType[]]),
  projectId: z.string().nullish(),
  periodStart: dateOpt,
  periodEnd: dateOpt,
  title: z.string().trim().max(200).nullish(),
  supersedesId: z.string().nullish(),
  templateId: z.string().nullish(),
  defaultUnit: z.enum(["HOURS", "UNITS"]).default("HOURS"),
  googleSheetUrl: z.string().trim().max(500).nullish(),
});

// ─────────────── Upload ───────────────

export async function createReport(actor: Actor, file: { name: string; buffer: Buffer } | null, rawOpts: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  const opts = parse(uploadSchema, rawOpts);
  if (opts.periodStart && opts.periodEnd && opts.periodEnd < opts.periodStart) throw BadRequest("Period end must be on or after period start.", { periodEnd: ["Invalid period"] });

  let source: { name: string; buffer: Buffer; forced?: SourceFormat; url?: string };
  if (opts.googleSheetUrl) {
    const g = await fetchGoogleSheet(opts.googleSheetUrl);
    source = { name: g.fileName, buffer: g.buffer, forced: "gsheet", url: g.exportUrl };
  } else if (file) source = file;
  else throw BadRequest("Upload a file or paste a Google Sheets link.");

  const sha256 = createHash("sha256").update(source.buffer).digest("hex");
  const same = await prisma.clientReport.findFirst({ where: { file: { sha256 } }, select: { code: true } });
  if (same) throw Conflict(`This exact file was already uploaded as ${same.code}. Open that report instead of importing it twice.`);

  let prev: { id: string; code: string; version: number; reportType: ReportType; projectId: string | null; supersededBy: { id: string } | null } | null = null;
  if (opts.supersedesId) {
    prev = await prisma.clientReport.findFirst({ where: { AND: [reportScope(actor), { id: opts.supersedesId }] }, select: { id: true, code: true, version: true, reportType: true, projectId: true, supersededBy: { select: { id: true } } } });
    if (!prev) throw BadRequest("The report to supersede was not found.", { supersedesId: ["Not found"] });
    if (prev.reportType !== opts.reportType) throw BadRequest(`A new version must have the same report type as ${prev.code} (${prev.reportType}).`);
    if (prev.supersededBy) throw BadRequest(`${prev.code} already has a newer version. Supersede the latest version instead.`);
  }
  const project = await checkProject(actor, opts.projectId ?? prev?.projectId);

  const table: ExtractedTable = await extractReport(source.name, source.buffer, source.forced);
  const template = opts.templateId ? await prisma.reportMappingTemplate.findUnique({ where: { id: opts.templateId } }) : null;
  if (opts.templateId && !template) throw BadRequest("Mapping template not found.", { templateId: ["Not found"] });
  const mapping = detectReportMapping(table.headers, (template?.mapping ?? undefined) as ReportMapping | undefined);
  const mapRow = (raw: Record<string, string>) => Object.fromEntries(REPORT_FIELD_KEYS.map((f) => [f, mapping[f] ? (raw[mapping[f]!] ?? "").trim() : ""]));

  const report = await prisma.$transaction(
    async (tx) => {
      const stored = await tx.reportFile.create({ data: { fileName: source.name.slice(0, 255), mimeType: MIME[table.format], size: source.buffer.length, sha256, content: new Uint8Array(source.buffer) } });
      const code = await nextCode(tx, "report");
      const r = await tx.clientReport.create({
        data: {
          code, reportType: opts.reportType, version: prev ? prev.version + 1 : 1, supersedesId: prev?.id ?? null,
          projectId: project?.id ?? null, periodStart: opts.periodStart, periodEnd: opts.periodEnd, title: opts.title ?? null,
          sourceFormat: table.format, sourceUrl: source.url ?? null, extractionMethod: table.method, extractionWarnings: table.warnings,
          fileId: stored.id, headers: table.headers, columnMapping: mapping as Prisma.InputJsonValue, templateId: template?.id ?? null,
          defaultUnit: opts.defaultUnit as WorkUnit, totalRows: table.rows.length, pendingCount: table.rows.length, uploadedById: actor.id,
        },
      });
      for (let i = 0; i < table.rows.length; i += 1000)
        await tx.clientReportRow.createMany({ data: table.rows.slice(i, i + 1000).map((row) => ({ reportId: r.id, rowNumber: row.rowNumber, raw: row.raw, data: mapRow(row.raw) })) });
      await audit(tx, { actorId: actor.id, action: "report.uploaded", entityType: "ClientReport", entityId: r.id, after: { code, type: opts.reportType, version: r.version, supersedes: prev?.code ?? null, file: source.name, format: table.format, rows: table.rows.length, sha256 }, ipAddress: meta.ip });
      return r;
    },
    { timeout: 60_000 },
  );
  return { report: await getReport(actor, report.id), templateSuggestions: await suggestTemplates(table.headers) };
}

async function suggestTemplates(headers: string[]) {
  const all = await prisma.reportMappingTemplate.findMany({ select: { id: true, name: true, mapping: true, reportType: true } });
  return all
    .map((t) => {
      const cols = Object.values((t.mapping ?? {}) as Record<string, string | null>).filter((x): x is string => !!x);
      const hit = cols.filter((c) => headers.includes(c)).length;
      return { id: t.id, name: t.name, reportType: t.reportType, matched: hit, of: cols.length };
    })
    .filter((t) => t.matched > 0)
    .sort((a, b) => b.matched / b.of - a.matched / a.of)
    .slice(0, 5);
}

// ─────────────── Read ───────────────

export async function getReport(actor: Actor, id: string) {
  const r = await loadReport(actor, id);
  const [runs, uploadedBy, file, template, versions, activity] = await Promise.all([
    prisma.clientReportRun.findMany({ where: { reportId: id }, include: { triggeredBy: { select: { name: true } } }, orderBy: { queuedAt: "asc" } }),
    prisma.user.findUnique({ where: { id: r.uploadedById }, select: { name: true } }),
    prisma.reportFile.findUnique({ where: { id: r.fileId }, select: { fileName: true, size: true, sha256: true, mimeType: true } }),
    r.templateId ? prisma.reportMappingTemplate.findUnique({ where: { id: r.templateId }, select: { id: true, name: true } }) : null,
    versionChain(r.id),
    prisma.clientReportRow.aggregate({ where: { reportId: id }, _max: { processedAt: true } }),
  ]);
  const latest = runs[runs.length - 1];
  const activityAt = activity._max.processedAt ?? latest?.startedAt ?? latest?.queuedAt ?? null;
  return {
    id: r.id, code: r.code, reportType: r.reportType, version: r.version, title: r.title, status: r.status,
    project: r.project, periodStart: r.periodStart, periodEnd: r.periodEnd, defaultUnit: r.defaultUnit,
    sourceFormat: r.sourceFormat, sourceUrl: r.sourceUrl, extractionMethod: r.extractionMethod, extractionWarnings: r.extractionWarnings,
    file, template, headers: r.headers, columnMapping: (r.columnMapping ?? {}) as ReportMapping,
    totals: { total: r.totalRows, success: r.successCount, updated: r.updatedCount, duplicate: r.duplicateCount, unmapped: r.unmappedCount, failed: r.failedCount, pending: r.pendingCount, processed: r.totalRows - r.pendingCount },
    validationSummary: r.validationSummary as ReportValidationSummary | null, validatedAt: r.validatedAt,
    payoutSummary: r.payoutSummary as Record<string, string> | null, lastError: r.lastError,
    uploadedBy: uploadedBy?.name ?? null, createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt,
    versions, isLatestVersion: versions[versions.length - 1]?.id === r.id,
    canResume: r.status === "PROCESSING" && !!latest && (latest.status === "FAILED" || (!!activityAt && Date.now() - activityAt.getTime() > STALE_MS)),
    runs: runs.map((x) => ({ id: x.id, kind: x.kind, status: x.status, rowCount: x.rowCount, successCount: x.successCount, updatedCount: x.updatedCount, duplicateCount: x.duplicateCount, unmappedCount: x.unmappedCount, failedCount: x.failedCount, attempts: x.attempts, error: x.error, triggeredBy: x.triggeredBy.name, queuedAt: x.queuedAt, finishedAt: x.finishedAt })),
  };
}
export type ReportDetail = Awaited<ReturnType<typeof getReport>>;

/** All versions of a report, oldest first. */
async function versionChain(id: string) {
  let first = await prisma.clientReport.findUnique({ where: { id }, select: { id: true, supersedesId: true } });
  const seen = new Set<string>();
  while (first?.supersedesId && !seen.has(first.supersedesId)) {
    seen.add(first.supersedesId);
    first = await prisma.clientReport.findUnique({ where: { id: first.supersedesId }, select: { id: true, supersedesId: true } });
  }
  const chain: { id: string; code: string; version: number; status: ReportStatus; createdAt: Date }[] = [];
  let cur = first ? await prisma.clientReport.findUnique({ where: { id: first.id }, select: { id: true, code: true, version: true, status: true, createdAt: true, supersededBy: { select: { id: true } } } }) : null;
  while (cur && chain.length < 100) {
    chain.push({ id: cur.id, code: cur.code, version: cur.version, status: cur.status, createdAt: cur.createdAt });
    cur = cur.supersededBy ? await prisma.clientReport.findUnique({ where: { id: cur.supersededBy.id }, select: { id: true, code: true, version: true, status: true, createdAt: true, supersededBy: { select: { id: true } } } }) : null;
  }
  return chain;
}

const listSchema = listQuery.extend({
  status: z.enum(["UPLOADED", "VALIDATING", "PROCESSING", "PARTIALLY_SUCCESSFUL", "COMPLETED", "FAILED"]).optional().catch(undefined),
  reportType: z.enum(REPORT_TYPES as [ReportType, ...ReportType[]]).optional().catch(undefined),
  projectId: z.string().optional().transform((v) => v || undefined),
});

export async function listReports(actor: Actor, raw: unknown) {
  if (!can(actor.role, "reports:import") && actor.role !== "FINANCE") throw Forbidden();
  const q = parse(listSchema, raw);
  const and: Prisma.ClientReportWhereInput[] = [reportScope(actor)];
  if (q.status) and.push({ status: q.status });
  if (q.reportType) and.push({ reportType: q.reportType });
  if (q.projectId) and.push({ projectId: q.projectId });
  if (q.q) and.push({ OR: [{ code: { contains: q.q, mode: "insensitive" } }, { title: { contains: q.q, mode: "insensitive" } }, { file: { fileName: { contains: q.q, mode: "insensitive" } } }] });
  const where = { AND: and };
  const [items, total] = await prisma.$transaction([
    prisma.clientReport.findMany({
      where,
      include: { project: { select: { id: true, code: true } }, uploadedBy: { select: { name: true } }, file: { select: { fileName: true } }, supersededBy: { select: { code: true } } },
      orderBy: { createdAt: "desc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.clientReport.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

const rowListSchema = listQuery.extend({ status: z.enum(["PENDING", "SUCCESS", "UPDATED", "DUPLICATE", "UNMAPPED", "FAILED"]).optional().catch(undefined) });

export async function listReportRows(actor: Actor, reportId: string, raw: unknown) {
  await loadReport(actor, reportId);
  const q = parse(rowListSchema, { pageSize: 50, ...(raw as object) });
  const where: Prisma.ClientReportRowWhereInput = { reportId, ...(q.status ? { status: q.status } : {}) };
  if (q.q) where.OR = REPORT_FIELD_KEYS.map((f) => ({ data: { path: [f], string_contains: q.q } }));
  const [rows, total] = await prisma.$transaction([
    prisma.clientReportRow.findMany({ where, include: { workRecord: { select: { id: true, code: true } } }, orderBy: { rowNumber: "asc" }, ...paginate(q.page, q.pageSize) }),
    prisma.clientReportRow.count({ where }),
  ]);
  return paged(
    rows.map((r) => ({ id: r.id, rowNumber: r.rowNumber, status: r.status, data: r.data as Record<string, string>, raw: r.raw as Record<string, string>, errors: (r.errors ?? []) as unknown as FieldError[], workRecord: r.workRecord, attempts: r.attempts, editedAt: r.editedAt })),
    total, q.page, q.pageSize,
  );
}

// ─────────────── Mapping & dry-run validation ───────────────

export interface ReportValidationSummary {
  total: number;
  willCreate: number;
  willUpdate: number;
  duplicates: number;
  unmapped: number;
  invalid: number;
  errorsByField: Record<string, number>;
  unmappedIds: { externalId: string; projectCode: string; rows: number }[];
  issues: { rowNumber: number; errors: FieldError[] }[];
  preview: { rowNumber: number; data: Record<string, string>; outcome: "create" | "update" | "duplicate" | "unmapped" | "invalid"; candidate?: string; assignment?: string; errors: FieldError[] }[];
}

const mappingSchema = z.object({
  mapping: z.record(z.string(), z.string().nullable()),
  projectId: z.string().nullish(),
  periodEnd: dateOpt.optional(),
  saveTemplate: z.object({ name: z.string().trim().min(2).max(120), overwriteId: z.string().nullish() }).nullish(),
});

export async function validateReport(actor: Actor, reportId: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  const r = await loadReport(actor, reportId);
  const input = parse(mappingSchema, raw);
  const project = input.projectId !== undefined ? await checkProject(actor, input.projectId) : r.project;
  const periodEnd = input.periodEnd !== undefined ? input.periodEnd : r.periodEnd;
  const mapping: ReportMapping = {};
  for (const d of REPORT_FIELDS) mapping[d.field] = input.mapping[d.field] || null;
  const problems = reportMappingProblems(mapping, r.headers, { project: !!project, periodEnd: !!periodEnd });
  if (problems.length) throw BadRequest(problems[0], { mapping: problems });

  const lock = await prisma.clientReport.updateMany({ where: { id: reportId, status: "UPLOADED", startedAt: null }, data: { status: "VALIDATING" } });
  if (lock.count !== 1) throw Conflict("This report has already been confirmed or is being validated.");
  try {
    const pairs = REPORT_FIELD_KEYS.map((f) => (mapping[f] ? Prisma.sql`${f}::text, coalesce(btrim(raw ->> ${mapping[f]}), '')` : Prisma.sql`${f}::text, ''`));
    await prisma.$executeRaw`UPDATE "ClientReportRow" SET data = jsonb_build_object(${Prisma.join(pairs)}), "updatedAt" = now() WHERE "reportId" = ${reportId}`;
    const rows = await prisma.clientReportRow.findMany({ where: { reportId }, select: { rowNumber: true, data: true }, orderBy: { rowNumber: "asc" } });
    const summary = await dryRun(actor, { ...r, periodEnd, projectCode: project?.code ?? null }, rows.map((x) => ({ rowNumber: x.rowNumber, data: x.data as Record<string, string> })));
    let templateId = r.templateId;
    if (input.saveTemplate) templateId = (await saveTemplate(actor, { name: input.saveTemplate.name, id: input.saveTemplate.overwriteId ?? undefined, mapping, reportType: r.reportType, projectId: project?.id ?? null })).id;
    await prisma.clientReport.update({
      where: { id: reportId },
      data: { status: "UPLOADED", projectId: project?.id ?? null, periodEnd, columnMapping: mapping as Prisma.InputJsonValue, templateId, validationSummary: summary as unknown as Prisma.InputJsonValue, validatedAt: new Date() },
    });
    await audit(prisma, { actorId: actor.id, action: "report.validated", entityType: "ClientReport", entityId: reportId, after: { willCreate: summary.willCreate, willUpdate: summary.willUpdate, duplicates: summary.duplicates, unmapped: summary.unmapped, invalid: summary.invalid }, ipAddress: meta.ip });
    return summary;
  } catch (e) {
    await prisma.clientReport.updateMany({ where: { id: reportId, status: "VALIDATING" }, data: { status: "UPLOADED" } });
    throw e;
  }
}

async function dryRun(actor: Actor, r: { id: string; reportType: ReportType; periodEnd: Date | null; projectCode: string | null; supersedesId: string | null }, rows: { rowNumber: number; data: Record<string, string> }[]): Promise<ReportValidationSummary> {
  const parsed = rows.map((x) => ({ ...x, p: parseReportRow(x.data, { reportType: r.reportType, defaultProjectCode: r.projectCode, periodEnd: r.periodEnd }) }));
  const ctx = await buildReportRowContext(prisma, parsed.flatMap((x) => (x.p.ok ? [x.p.value] : [])));
  const resolved = parsed.map((x) => ({ ...x, res: x.p.ok ? resolveReportRow(ctx, actor, x.p.value) : null }));
  const assignmentIds = [...new Set(resolved.flatMap((x) => (x.res?.kind === "OK" ? [x.res.assignment.id] : [])))];
  const existing = await prisma.workRecord.findMany({ where: { assignmentId: { in: assignmentIds } }, select: { code: true, assignmentId: true, workDate: true, taskRef: true, reportRefs: true, status: true } });
  const ancestors = new Set<string>();
  for (let cur = r.supersedesId; cur && !ancestors.has(cur); cur = (await prisma.clientReport.findUnique({ where: { id: cur }, select: { supersedesId: true } }))?.supersedesId ?? null) ancestors.add(cur);
  const byKey = new Map(existing.map((w) => [`${w.assignmentId}|${w.workDate.toISOString().slice(0, 10)}|${w.taskRef}`, w]));
  const seen = new Map<string, number>();
  const unmapped = new Map<string, { externalId: string; projectCode: string; rows: number }>();
  const s: ReportValidationSummary = { total: rows.length, willCreate: 0, willUpdate: 0, duplicates: 0, unmapped: 0, invalid: 0, errorsByField: {}, unmappedIds: [], issues: [], preview: [] };

  for (const x of resolved) {
    let outcome: ReportValidationSummary["preview"][number]["outcome"];
    let errors: FieldError[] = [];
    let candidate: string | undefined, assignment: string | undefined;
    if (!x.p.ok) {
      outcome = "invalid";
      errors = x.p.errors;
    } else if (x.res!.kind === "ERROR") {
      outcome = "invalid";
      errors = x.res!.errors;
    } else if (x.res!.kind === "UNMAPPED") {
      outcome = "unmapped";
      errors = [{ field: "externalCandidateId", message: x.res!.message }];
      const k = `${x.p.value.projectCode}|${x.p.value.externalId}`;
      const u = unmapped.get(k) ?? { externalId: x.p.value.externalId, projectCode: x.p.value.projectCode, rows: 0 };
      u.rows++;
      unmapped.set(k, u);
    } else {
      const res = x.res as Extract<typeof x.res, { kind: "OK" }>;
      candidate = res.assignment.candidateCode;
      assignment = res.assignment.code;
      const key = `${res.assignment.id}|${x.p.value.workDate!.toISOString().slice(0, 10)}|${x.p.value.taskRef}`;
      const w = byKey.get(key);
      const refs = (w?.reportRefs ?? {}) as Record<string, string>;
      const prior = refs[r.reportType];
      if (seen.has(key)) {
        outcome = "invalid";
        errors = [{ field: "row", message: `Row ${seen.get(key)} of this report covers the same worker, date and task` }];
      } else if (w && ["PAYMENT_PROCESSING", "PAID"].includes(w.status)) {
        outcome = "invalid";
        errors = [{ field: "status", message: `${w.code} is already ${w.status.toLowerCase().replace("_", " ")}; reports cannot change settled work` }];
      } else if (w && prior && prior !== r.id && !ancestors.has(prior)) {
        outcome = "invalid";
        errors = [{ field: "row", message: `${w.code} was already reported in another ${r.reportType.replace("_", " ").toLowerCase()} report; upload this as a new version of that report` }];
      } else outcome = w ? "update" : "create";
      seen.set(key, x.rowNumber);
    }
    if (outcome === "create") s.willCreate++;
    else if (outcome === "update") s.willUpdate++; // identical values are reported as "unchanged" by the worker
    else if (outcome === "unmapped") s.unmapped++;
    else {
      s.invalid++;
      for (const e of errors) s.errorsByField[e.field] = (s.errorsByField[e.field] ?? 0) + 1;
      if (s.issues.length < 200) s.issues.push({ rowNumber: x.rowNumber, errors });
    }
    if (s.preview.length < 25) s.preview.push({ rowNumber: x.rowNumber, data: x.data, outcome, candidate, assignment, errors });
  }
  s.unmappedIds = [...unmapped.values()].sort((a, b) => b.rows - a.rows).slice(0, 100);
  return s;
}

// ─────────────── Confirm / edit / retry / resume ───────────────

export async function confirmReport(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertImporter(actor);
  const r = await loadReport(actor, id);
  if (!r.validatedAt) throw BadRequest("Map the columns and review the validation preview before confirming.");
  const run = await prisma.$transaction(async (tx) => {
    const ok = await tx.clientReport.updateMany({ where: { id, status: "UPLOADED", startedAt: null }, data: { status: "PROCESSING", startedAt: new Date(), lastError: null } });
    if (ok.count !== 1) throw Conflict("This report has already been started.");
    const run = await tx.clientReportRun.create({ data: { reportId: id, kind: "INITIAL", rowCount: r.totalRows, triggeredById: actor.id } });
    await tx.clientReportRow.updateMany({ where: { reportId: id, status: "PENDING" }, data: { runId: run.id } });
    await audit(tx, { actorId: actor.id, action: "report.confirmed", entityType: "ClientReport", entityId: id, after: { runId: run.id }, ipAddress: meta.ip });
    return run;
  });
  await enqueue(id, run.id);
  return getReport(actor, id);
}

const editSchema = z.object({ data: z.record(z.string(), z.string().max(500)) });

export async function editReportRow(actor: Actor, reportId: string, rowId: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  const r = await loadReport(actor, reportId);
  if (BUSY.includes(r.status)) throw Conflict("Rows cannot be edited while the report is being processed.");
  const row = await prisma.clientReportRow.findFirst({ where: { id: rowId, reportId } });
  if (!row) throw NotFound("Row");
  if (row.status !== "FAILED" && row.status !== "UNMAPPED") throw BadRequest("Only failed or unmapped rows can be edited. Imported rows are never re-processed.");
  const { data } = parse(editSchema, raw);
  const next = { ...(row.data as Record<string, string>) };
  for (const [k, v] of Object.entries(data)) if ((REPORT_FIELD_KEYS as readonly string[]).includes(k)) next[k] = v.trim();
  const p = parseReportRow(next, { reportType: r.reportType, defaultProjectCode: r.project?.code, periodEnd: r.periodEnd });
  let errors: FieldError[] = p.ok ? [] : p.errors;
  let unmapped = false;
  if (p.ok) {
    const ctx = await buildReportRowContext(prisma, [p.value]);
    const res = resolveReportRow(ctx, actor, p.value);
    if (res.kind === "ERROR") errors = res.errors;
    if (res.kind === "UNMAPPED") {
      unmapped = true;
      errors = [{ field: "externalCandidateId", message: res.message }];
    }
  }
  await prisma.clientReportRow.update({ where: { id: rowId }, data: { data: next, errors: errors as unknown as Prisma.InputJsonValue, editedAt: new Date(), editedById: actor.id } });
  await audit(prisma, { actorId: actor.id, action: "report.row_edited", entityType: "ClientReport", entityId: reportId, before: { rowNumber: row.rowNumber, data: row.data }, after: { data: next } , ipAddress: meta.ip });
  return { id: rowId, data: next, errors, readyToRetry: errors.length === 0, stillUnmapped: unmapped };
}

const retrySchema = z.object({ rowIds: z.array(z.string()).max(10_000).optional(), includeUnmapped: z.boolean().default(false) });

/** Re-queues failed (and optionally unmapped) rows only. Imported rows are never touched. */
export async function retryReport(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertImporter(actor);
  await loadReport(actor, id);
  const { rowIds, includeUnmapped } = parse(retrySchema, raw ?? {});
  const statuses: ReportRowStatus[] = includeUnmapped || rowIds?.length ? ["FAILED", "UNMAPPED"] : ["FAILED"];
  const runId = await requeueRows(id, actor.id, { rowIds, statuses, kind: "RETRY" });
  await audit(prisma, { actorId: actor.id, action: "report.retry", entityType: "ClientReport", entityId: id, after: { runId }, ipAddress: meta.ip });
  return getReport(actor, id);
}

/** Shared by retry and by unmapped-ID resolution. Returns the new run id. */
export async function requeueRows(reportId: string, actorId: string, opts: { rowIds?: string[]; statuses: ReportRowStatus[]; kind: "RETRY" | "RESUME" }) {
  const run = await prisma.$transaction(async (tx) => {
    const ok = await tx.clientReport.updateMany({ where: { id: reportId, status: { in: ["PARTIALLY_SUCCESSFUL", "FAILED", "COMPLETED"] } }, data: { status: "PROCESSING", lastError: null, finishedAt: null } });
    if (ok.count !== 1) throw Conflict("This report is not in a state that can be retried (it may already be processing).");
    const run = await tx.clientReportRun.create({ data: { reportId, kind: opts.kind, triggeredById: actorId } });
    const moved = await tx.clientReportRow.updateMany({
      where: { reportId, status: { in: opts.statuses }, ...(opts.rowIds?.length ? { id: { in: opts.rowIds } } : {}) },
      data: { status: "PENDING", runId: run.id, errors: Prisma.DbNull },
    });
    if (!moved.count) throw BadRequest(opts.rowIds?.length ? "None of the selected rows can be retried." : "There are no failed rows to retry.");
    await tx.clientReportRun.update({ where: { id: run.id }, data: { rowCount: moved.count } });
    return run;
  });
  await refreshReportCounters(reportId, run.id);
  await enqueue(reportId, run.id);
  return run.id;
}

export async function resumeReport(actor: Actor, id: string) {
  assertImporter(actor);
  const d = await getReport(actor, id);
  if (!d.canResume) throw BadRequest("This report is progressing normally and does not need to be resumed.");
  const run = await prisma.$transaction(async (tx) => {
    const prev = await tx.clientReportRun.findFirst({ where: { reportId: id }, orderBy: { queuedAt: "desc" } });
    if (prev && prev.status !== "COMPLETED") await tx.clientReportRun.update({ where: { id: prev.id }, data: { status: "FAILED", finishedAt: new Date(), error: prev.error ?? "Superseded by a resume" } });
    const run = await tx.clientReportRun.create({ data: { reportId: id, kind: "RESUME", triggeredById: actor.id } });
    const moved = await tx.clientReportRow.updateMany({ where: { reportId: id, status: "PENDING" }, data: { runId: run.id } });
    await tx.clientReportRun.update({ where: { id: run.id }, data: { rowCount: moved.count } });
    return run;
  });
  await enqueue(id, run.id);
  return getReport(actor, id);
}

async function enqueue(reportId: string, runId: string) {
  try {
    await enqueueRun(runId, { kind: "client-report" });
  } catch (e) {
    const msg = `Could not queue the report for processing: ${(e as Error).message}`;
    await prisma.clientReportRun.update({ where: { id: runId }, data: { status: "FAILED", error: msg, finishedAt: new Date() } });
    await prisma.clientReport.update({ where: { id: reportId }, data: { lastError: msg } });
    throw new Error(msg);
  }
}

// ─────────────── Files ───────────────

export async function originalFile(actor: Actor, id: string) {
  const r = await loadReport(actor, id);
  const f = await prisma.reportFile.findUniqueOrThrow({ where: { id: r.fileId } });
  return { buffer: Buffer.from(f.content), fileName: f.fileName, mimeType: f.mimeType };
}

export async function reportResults(actor: Actor, id: string, opts: { status?: string; format?: string }) {
  const r = await loadReport(actor, id);
  const status = opts.status && opts.status !== "ALL" ? (opts.status as ReportRowStatus) : undefined;
  const rows = await prisma.clientReportRow.findMany({ where: { reportId: id, ...(status ? { status } : {}) }, include: { workRecord: { select: { code: true } } }, orderBy: { rowNumber: "asc" } });
  const header = ["Row", ...REPORT_FIELDS.map((f) => f.label), "Result", "Work Record", "Errors"];
  const body = rows.map((x) => {
    const d = x.data as Record<string, string>;
    return [x.rowNumber, ...REPORT_FIELDS.map((f) => d[f.field] ?? ""), x.status, x.workRecord?.code ?? "", ((x.errors ?? []) as unknown as FieldError[]).map((e) => e.message).join(" | ")];
  });
  const format = opts.format === "xlsx" ? "xlsx" : "csv";
  return { buffer: format === "csv" ? toCsv([header, ...body]) : toXlsx([{ name: "Rows", rows: [header, ...body] }]), fileName: `${r.code}-v${r.version}-${status?.toLowerCase() ?? "all"}.${format}`, contentType: format === "csv" ? "text/csv; charset=utf-8" : MIME.xlsx };
}

// ─────────────── Mapping templates ───────────────

const templateSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  clientId: z.string().nullish(),
  platformId: z.string().nullish(),
  reportType: z.enum(REPORT_TYPES as [ReportType, ...ReportType[]]).nullish(),
  mapping: z.record(z.string(), z.string().nullable()),
});

export async function listTemplates(actor: Actor) {
  if (!can(actor.role, "reports:import")) throw Forbidden();
  return prisma.reportMappingTemplate.findMany({ include: { client: { select: { name: true } }, platform: { select: { name: true } }, createdBy: { select: { name: true } }, _count: { select: { reports: true } } }, orderBy: { name: "asc" } });
}

export async function saveTemplate(actor: Actor, raw: Record<string, unknown> & { id?: string; projectId?: string | null }) {
  assertImporter(actor);
  const { id, projectId, ...rest } = raw as { id?: string; projectId?: string | null };
  const t = parse(templateSchema, rest);
  const mapping = Object.fromEntries(REPORT_FIELD_KEYS.map((f) => [f, t.mapping[f] || null]));
  if (!Object.values(mapping).some(Boolean)) throw BadRequest("A template needs at least one mapped column.");
  let clientId = t.clientId ?? null;
  let platformId = t.platformId ?? null;
  if (projectId && (!clientId || !platformId)) {
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { clientId: true, platformId: true } });
    clientId ??= p?.clientId ?? null;
    platformId ??= p?.platformId ?? null;
  }
  const data = { name: t.name, clientId, platformId, reportType: t.reportType ?? null, mapping };
  const saved = id
    ? await prisma.reportMappingTemplate.update({ where: { id }, data })
    : await prisma.reportMappingTemplate.create({ data: { ...data, createdById: actor.id } });
  await audit(prisma, { actorId: actor.id, action: id ? "report_template.updated" : "report_template.created", entityType: "ReportMappingTemplate", entityId: saved.id, after: data });
  return saved;
}

export async function deleteTemplate(actor: Actor, id: string) {
  assertImporter(actor);
  const t = await prisma.reportMappingTemplate.findUnique({ where: { id } });
  if (!t) throw NotFound("Template");
  await prisma.reportMappingTemplate.delete({ where: { id } }); // reports keep their mapping snapshot (columnMapping)
  await audit(prisma, { actorId: actor.id, action: "report_template.deleted", entityType: "ReportMappingTemplate", entityId: id, before: t });
}

/**
 * Re-runs extraction on the stored original file for a report that has not been
 * confirmed yet (nothing imported). The file itself is never modified.
 */
export async function reextractReport(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertImporter(actor);
  const r = await loadReport(actor, id);
  if (r.status !== "UPLOADED" || r.startedAt) throw Conflict("Only reports that have not been confirmed can be re-extracted.");
  const f = await prisma.reportFile.findUniqueOrThrow({ where: { id: r.fileId } });
  const table = await extractReport(f.fileName, Buffer.from(f.content), r.sourceFormat === "gsheet" ? "gsheet" : undefined);
  const template = r.templateId ? await prisma.reportMappingTemplate.findUnique({ where: { id: r.templateId } }) : null;
  const mapping = detectReportMapping(table.headers, (template?.mapping ?? undefined) as ReportMapping | undefined);
  const mapRow = (raw: Record<string, string>) => Object.fromEntries(REPORT_FIELD_KEYS.map((k) => [k, mapping[k] ? (raw[mapping[k]!] ?? "").trim() : ""]));
  await prisma.$transaction(
    async (tx) => {
      const locked = await tx.clientReport.updateMany({ where: { id, status: "UPLOADED", startedAt: null }, data: { status: "VALIDATING" } });
      if (locked.count !== 1) throw Conflict("This report is being validated or was just confirmed.");
      await tx.clientReportRow.deleteMany({ where: { reportId: id } });
      for (let i = 0; i < table.rows.length; i += 1000)
        await tx.clientReportRow.createMany({ data: table.rows.slice(i, i + 1000).map((row) => ({ reportId: id, rowNumber: row.rowNumber, raw: row.raw, data: mapRow(row.raw) })) });
      await tx.clientReport.update({
        where: { id },
        data: {
          status: "UPLOADED", headers: table.headers, columnMapping: mapping as Prisma.InputJsonValue, extractionMethod: table.method, extractionWarnings: table.warnings,
          totalRows: table.rows.length, pendingCount: table.rows.length, validatedAt: null, validationSummary: Prisma.DbNull,
        },
      });
      await audit(tx, { actorId: actor.id, action: "report.reextracted", entityType: "ClientReport", entityId: id, after: { rows: table.rows.length, headers: table.headers }, ipAddress: meta.ip });
    },
    { timeout: 60_000 },
  );
  return getReport(actor, id);
}
