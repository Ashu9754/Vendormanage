/**
 * Shared assignment engine used by BOTH the single-assignment form and the
 * bulk import worker, so every path applies identical rules.
 *
 *  1. buildContext()  — batch-loads projects / candidates / vendors / lookups
 *  2. validateRow()   — pure, in-memory validation of one row → resolved IDs or field errors
 *  3. writeAssignment() — state-dependent checks + create/update inside the caller's
 *                         transaction (duplicate / conflict / external-ID mapping)
 *
 * Idempotency key: (project, candidate, language, work type) is unique, and an
 * external ID maps to exactly one assignment within a project (DB constraints).
 * A row matching an existing assignment on all of project, candidate, language,
 * work type and external ID is a DUPLICATE and changes nothing.
 */
import { Prisma, type AssignmentStatus } from "@prisma/client";
import type { Db, Tx } from "../db";
import { nextCode } from "../ids";
import { syncAssignmentRates } from "../finance/rates";
import { can, type Actor } from "../rbac";

// ─────────────── Row shape ───────────────

/** One assignment request expressed with human-facing identifiers (codes / names), as found in a spreadsheet. */
export interface AssignmentRowInput {
  projectCode?: string;
  candidateCode?: string;
  vendorCode?: string;
  platform?: string;
  externalCandidateId?: string;
  language?: string;
  workType?: string;
  assignmentDate?: string;
  status?: string;
  candidateRate?: string;
  vendorRate?: string;
  clientBillingRate?: string;
}

export const ROW_FIELDS = [
  "projectCode",
  "candidateCode",
  "vendorCode",
  "platform",
  "externalCandidateId",
  "language",
  "workType",
  "assignmentDate",
  "status",
  "candidateRate",
  "vendorRate",
  "clientBillingRate",
] as const satisfies readonly (keyof AssignmentRowInput)[];
export type RowField = (typeof ROW_FIELDS)[number];

export interface RowError {
  field: RowField | "row";
  message: string;
}

export interface ResolvedAssignment {
  projectId: string;
  projectCode: string;
  projectName: string;
  projectStatus: string;
  candidateId: string;
  candidateCode: string;
  candidateUserId: string | null;
  vendorId: string | null;
  languageId: string;
  languageName: string;
  workTypeId: string;
  workTypeName: string;
  platformId: string | null;
  externalCandidateId: string | null;
  assignmentDate: Date | null;
  status: AssignmentStatus;
  candidateRate: number | null;
  vendorRate: number | null;
  clientBillingRate: number | null;
  startDate?: Date | null;
  endDate?: Date | null;
}

// ─────────────── Context ───────────────

interface ProjectCtx {
  id: string;
  code: string;
  name: string;
  status: string;
  platformId: string | null;
  languageIds: Set<string>;
  workTypeIds: Set<string>;
  managerIds: Set<string>;
  activeVendorIds: Set<string>;
}
interface CandidateCtx {
  id: string;
  code: string;
  fullName: string;
  status: string;
  vendorId: string | null;
  userId: string | null;
}
interface Named {
  id: string;
  name: string;
}

export interface AssignmentContext {
  projects: Map<string, ProjectCtx>; // by code (upper) and by id
  candidates: Map<string, CandidateCtx>; // by code (upper) and by id
  vendors: Map<string, { id: string; code: string; status: string }>; // by code (upper) and id
  languages: Map<string, Named>; // by id, lower name, lower code
  workTypes: Map<string, Named>; // by id, lower name
  platforms: Map<string, Named & { isActive: boolean }>; // by id, lower name
  vendorCodeById: Map<string, string>;
}

const up = (s: string) => s.trim().toUpperCase();
const low = (s: string) => s.trim().toLowerCase();

/** Batch-load everything needed to validate a set of rows (a few queries regardless of row count). */
export async function buildContext(
  db: Db,
  rows: AssignmentRowInput[],
  extra: { projectIds?: string[]; candidateIds?: string[] } = {},
): Promise<AssignmentContext> {
  const projectCodes = [...new Set(rows.map((r) => r.projectCode).filter((x): x is string => !!x?.trim()).map(up))];
  const candidateCodes = [...new Set(rows.map((r) => r.candidateCode).filter((x): x is string => !!x?.trim()).map(up))];
  const vendorCodes = [...new Set(rows.map((r) => r.vendorCode).filter((x): x is string => !!x?.trim()).map(up))];

  const [projects, candidates, languages, workTypes, platforms] = await Promise.all([
    db.project.findMany({
      where: { OR: [{ code: { in: projectCodes } }, { id: { in: extra.projectIds ?? [] } }] },
      select: {
        id: true, code: true, name: true, status: true, platformId: true,
        languages: { select: { languageId: true } },
        workTypes: { select: { workTypeId: true } },
        managers: { select: { userId: true } },
        vendorAssignments: { where: { status: { not: "REMOVED" } }, select: { vendorId: true } },
      },
    }),
    db.candidate.findMany({
      where: { deletedAt: null, OR: [{ code: { in: candidateCodes } }, { id: { in: extra.candidateIds ?? [] } }] },
      select: { id: true, code: true, fullName: true, status: true, vendorId: true, userId: true },
    }),
    db.language.findMany(),
    db.workType.findMany(),
    db.platform.findMany(),
  ]);
  const vendorIds = [...new Set(candidates.map((c) => c.vendorId).filter((x): x is string => !!x))];
  const vendors = await db.vendor.findMany({
    where: { deletedAt: null, OR: [{ code: { in: vendorCodes } }, { id: { in: vendorIds } }] },
    select: { id: true, code: true, status: true },
  });

  const ctx: AssignmentContext = {
    projects: new Map(), candidates: new Map(), vendors: new Map(), languages: new Map(),
    workTypes: new Map(), platforms: new Map(), vendorCodeById: new Map(),
  };
  for (const p of projects) {
    const pc: ProjectCtx = {
      id: p.id, code: p.code, name: p.name, status: p.status, platformId: p.platformId,
      languageIds: new Set(p.languages.map((l) => l.languageId)),
      workTypeIds: new Set(p.workTypes.map((w) => w.workTypeId)),
      managerIds: new Set(p.managers.map((m) => m.userId)),
      activeVendorIds: new Set(p.vendorAssignments.map((v) => v.vendorId)),
    };
    ctx.projects.set(up(p.code), pc);
    ctx.projects.set(p.id, pc);
  }
  for (const c of candidates) {
    ctx.candidates.set(up(c.code), c);
    ctx.candidates.set(c.id, c);
  }
  for (const v of vendors) {
    ctx.vendors.set(up(v.code), v);
    ctx.vendors.set(v.id, v);
    ctx.vendorCodeById.set(v.id, v.code);
  }
  for (const l of languages) {
    ctx.languages.set(l.id, l);
    ctx.languages.set(low(l.name), l);
    ctx.languages.set(low(l.code), l);
  }
  for (const w of workTypes) {
    ctx.workTypes.set(w.id, w);
    ctx.workTypes.set(low(w.name), w);
  }
  for (const p of platforms) {
    ctx.platforms.set(p.id, p);
    ctx.platforms.set(low(p.name), p);
  }
  return ctx;
}

// ─────────────── Value parsing ───────────────

/** Any printable ID the admin gives (no control characters), up to 64 characters. */
export const EXTERNAL_ID_RE = /^[^\s\u0000-\u001f\u007f][^\u0000-\u001f\u007f]{0,63}$/;
const ASSIGNABLE_PROJECT = ["DRAFT", "ACTIVE", "ON_HOLD"];

/** Accepts YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY and Excel serial numbers. Returns UTC midnight. */
export function parseDate(v: string): Date | null | "invalid" {
  const s = v.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let mt: RegExpMatchArray | null;
  if ((mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [+mt[1], +mt[2], +mt[3]];
  else if ((mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [d, m, y] = [+mt[1], +mt[2], +mt[3]];
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return dt;
  } else return "invalid";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "invalid";
  return dt;
}

function parseRate(v: string | undefined): number | null | "invalid" {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v.replace(/[,₹$€£\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 9_999_999_999) return "invalid";
  return Math.round(n * 100) / 100;
}

const STATUS_ALIASES: Record<string, AssignmentStatus> = {
  assigned: "ASSIGNED", active: "ACTIVE", completed: "COMPLETED", complete: "COMPLETED", removed: "REMOVED",
};

// ─────────────── Validation ───────────────

export function canManageProject(actor: Actor, p: { managerIds: Set<string> }) {
  if (actor.status !== "ACTIVE") return false;
  if (can(actor.role, "assignment:manage_all")) return true;
  return actor.role === "PROJECT_MANAGER" && p.managerIds.has(actor.id);
}

/**
 * Validates one row in memory. Never touches the database. Returns every
 * problem found (not just the first) so users can fix a row in one pass.
 */
export function validateRow(
  ctx: AssignmentContext,
  actor: Actor,
  row: AssignmentRowInput,
  opts: { defaultProjectCode?: string | null; allowRemovedStatus?: boolean } = {},
): { ok: true; value: ResolvedAssignment } | { ok: false; errors: RowError[] } {
  const errors: RowError[] = [];
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

  const projectCode = str(row.projectCode) || str(opts.defaultProjectCode);
  const candidateCode = str(row.candidateCode);
  const externalId = str(row.externalCandidateId);
  const languageIn = str(row.language);
  const workTypeIn = str(row.workType);

  if (!projectCode) errors.push({ field: "projectCode", message: "Project ID is required" });
  if (!candidateCode) errors.push({ field: "candidateCode", message: "Candidate ID is required" });
  // External ID is optional; when given it is stored exactly as entered.
  if (externalId && !EXTERNAL_ID_RE.test(externalId))
    errors.push({ field: "externalCandidateId", message: `External ID "${externalId.slice(0, 70)}" is invalid (at most 64 characters, no line breaks)` });
  if (!languageIn) errors.push({ field: "language", message: "Language is required" });
  if (!workTypeIn) errors.push({ field: "workType", message: "Work type is required" });

  const project = projectCode ? ctx.projects.get(up(projectCode)) ?? ctx.projects.get(projectCode) : undefined;
  if (projectCode && !project) errors.push({ field: "projectCode", message: `Project "${projectCode}" does not exist` });
  else if (project) {
    if (!canManageProject(actor, project))
      errors.push({ field: "projectCode", message: `You are not authorised to assign candidates on ${project.code}` });
    else if (!ASSIGNABLE_PROJECT.includes(project.status))
      errors.push({ field: "projectCode", message: `Project ${project.code} is ${project.status.toLowerCase()}; assignments cannot be changed` });
  }

  const cand = candidateCode ? ctx.candidates.get(up(candidateCode)) ?? ctx.candidates.get(candidateCode) : undefined;
  if (candidateCode && !cand) errors.push({ field: "candidateCode", message: `Candidate "${candidateCode}" does not exist` });
  else if (cand && cand.status !== "ACTIVE")
    errors.push({ field: "candidateCode", message: `Candidate ${cand.code} is ${cand.status.toLowerCase().replace("_", " ")}; only active candidates can be assigned` });

  const language = languageIn ? ctx.languages.get(low(languageIn)) ?? ctx.languages.get(languageIn) : undefined;
  if (languageIn && !language) errors.push({ field: "language", message: `Language "${languageIn}" is not recognised` });
  else if (language && project && !project.languageIds.has(language.id))
    errors.push({ field: "language", message: `${language.name} is not a language of project ${project.code}` });

  const workType = workTypeIn ? ctx.workTypes.get(low(workTypeIn)) ?? ctx.workTypes.get(workTypeIn) : undefined;
  if (workTypeIn && !workType) errors.push({ field: "workType", message: `Work type "${workTypeIn}" is not recognised` });
  else if (workType && project && !project.workTypeIds.has(workType.id))
    errors.push({ field: "workType", message: `${workType.name} is not a work type of project ${project.code}` });

  // External platform: explicit value, else the project's default.
  const platformIn = str(row.platform);
  let platformId: string | null = null;
  if (platformIn) {
    const pl = ctx.platforms.get(low(platformIn)) ?? ctx.platforms.get(platformIn);
    if (!pl) errors.push({ field: "platform", message: `External platform "${platformIn}" is not recognised` });
    else if (!pl.isActive) errors.push({ field: "platform", message: `External platform ${pl.name} is inactive` });
    else platformId = pl.id;
  } else if (project) {
    platformId = project.platformId;
    if (!platformId) errors.push({ field: "platform", message: `External platform is required (project ${project.code} has no default platform)` });
  }

  // Vendor mapping: a vendor candidate needs their vendor on the project; an explicit vendor must match.
  const vendorIn = str(row.vendorCode);
  if (vendorIn) {
    const v = ctx.vendors.get(up(vendorIn)) ?? ctx.vendors.get(vendorIn);
    if (!v) errors.push({ field: "vendorCode", message: `Vendor "${vendorIn}" does not exist` });
    else if (cand && cand.vendorId !== v.id)
      errors.push({
        field: "vendorCode",
        message: cand.vendorId
          ? `Candidate ${cand.code} belongs to vendor ${ctx.vendorCodeById.get(cand.vendorId) ?? "another vendor"}, not ${v.code}`
          : `Candidate ${cand.code} is a direct candidate, not on vendor ${v.code}'s team`,
      });
  }
  if (cand?.vendorId && project && !project.activeVendorIds.has(cand.vendorId))
    errors.push({
      field: "vendorCode",
      message: `Candidate's vendor ${ctx.vendorCodeById.get(cand.vendorId) ?? ""} is not assigned to project ${project.code}`.replace("  ", " "),
    });

  const dateIn = str(row.assignmentDate);
  const assignmentDate = parseDate(dateIn);
  if (assignmentDate === "invalid") errors.push({ field: "assignmentDate", message: `Assignment date "${dateIn}" is invalid (use YYYY-MM-DD)` });

  const statusIn = low(str(row.status));
  let status: AssignmentStatus = "ASSIGNED";
  if (statusIn) {
    const s = STATUS_ALIASES[statusIn];
    if (!s || (s === "REMOVED" && !opts.allowRemovedStatus))
      errors.push({ field: "status", message: `Status "${str(row.status)}" is invalid (Assigned, Active or Completed)` });
    else status = s;
  }

  const rates = {} as Record<"candidateRate" | "vendorRate" | "clientBillingRate", number | null>;
  for (const f of ["candidateRate", "vendorRate", "clientBillingRate"] as const) {
    const r = parseRate(str(row[f]));
    if (r === "invalid") errors.push({ field: f, message: `${f.replace(/([A-Z])/g, " $1").toLowerCase()} "${str(row[f])}" must be a non-negative number` });
    rates[f] = r === "invalid" ? null : r;
  }
  if (rates.clientBillingRate !== null && !can(actor.role, "billing:view")) {
    errors.push({ field: "clientBillingRate", message: "Only the Super Admin can set a client billing rate. Leave this column empty." });
    rates.clientBillingRate = null;
  }

  if (errors.length || !project || !cand || !language || !workType) return { ok: false, errors };
  return {
    ok: true,
    value: {
      projectId: project.id, projectCode: project.code, projectName: project.name, projectStatus: project.status,
      candidateId: cand.id, candidateCode: cand.code, candidateUserId: cand.userId, vendorId: cand.vendorId,
      languageId: language.id, languageName: language.name, workTypeId: workType.id, workTypeName: workType.name,
      platformId, externalCandidateId: externalId || null,
      assignmentDate: assignmentDate === "invalid" ? null : assignmentDate,
      status, ...rates,
    },
  };
}

// ─────────────── Write (inside caller's transaction) ───────────────

export type WriteOutcome = "CREATED" | "UPDATED" | "DUPLICATE";

export class RowConflict extends Error {
  constructor(public errors: RowError[]) {
    super(errors.map((e) => e.message).join("; "));
  }
}

const dec = (n: number | null) => (n === null ? null : new Prisma.Decimal(n));
const sameDec = (a: Prisma.Decimal | null, b: number | null) => (a === null ? b === null : b !== null && a.equals(b));
const sameDate = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * Applies one resolved assignment. Must be called inside a transaction.
 * mode CREATE: new assignment, or DUPLICATE if identical, or conflict error.
 * mode UPSERT: as CREATE, but an existing assignment for the same
 *              project/candidate/language/work type is explicitly updated.
 */
export interface MappingSource {
  source: "assignment" | "bulk_import" | "unmapped_resolution";
  sourceRef?: string | null;
}

/** Appends one row to the external-ID mapping history (inside the caller's transaction). */
export async function recordMapping(
  tx: Tx,
  a: { id: string; projectId: string; candidateId: string; languageId: string; platformId: string | null; externalCandidateId: string | null },
  action: "CREATED" | "CHANGED" | "DEACTIVATED" | "REACTIVATED",
  actorId: string | null,
  src: { source: string; sourceRef?: string | null },
  previousExternalId?: string | null,
) {
  if (!a.externalCandidateId) return; // no external ID yet: nothing to map
  await tx.externalIdMappingHistory.create({
    data: {
      assignmentId: a.id, projectId: a.projectId, candidateId: a.candidateId, languageId: a.languageId, platformId: a.platformId,
      action, externalCandidateId: a.externalCandidateId, previousExternalId: previousExternalId ?? null,
      source: src.source, sourceRef: src.sourceRef ?? null, actorId,
    },
  });
}

export async function writeAssignment(
  tx: Tx,
  actorId: string,
  r: ResolvedAssignment,
  mode: "CREATE" | "UPSERT",
  importId?: string | null,
  src: MappingSource = { source: importId ? "bulk_import" : "assignment" },
): Promise<{ outcome: WriteOutcome; assignment: { id: string; code: string } }> {
  const [scopeHit, extHolder, platformHolder] = await Promise.all([
    tx.candidateAssignment.findUnique({
      where: { projectId_candidateId_languageId_workTypeId: { projectId: r.projectId, candidateId: r.candidateId, languageId: r.languageId, workTypeId: r.workTypeId } },
    }),
    r.externalCandidateId
      ? tx.candidateAssignment.findUnique({
          where: { projectId_externalCandidateId: { projectId: r.projectId, externalCandidateId: r.externalCandidateId } },
          include: { candidate: { select: { code: true } }, language: { select: { name: true } }, workType: { select: { name: true } } },
        })
      : null,
    r.platformId && r.externalCandidateId
      ? tx.candidateAssignment.findFirst({
          where: { platformId: r.platformId, externalCandidateId: r.externalCandidateId, candidateId: { not: r.candidateId } },
          include: { candidate: { select: { code: true } }, project: { select: { code: true } } },
        })
      : null,
  ]);

  // Under READ COMMITTED the lookups above can straddle another transaction's commit:
  // if the external-ID holder IS this exact scope, treat it as the existing assignment.
  const existing =
    scopeHit ??
    (extHolder && extHolder.candidateId === r.candidateId && extHolder.languageId === r.languageId && extHolder.workTypeId === r.workTypeId ? extHolder : null);

  // External ID already mapped to a different assignment in this project.
  if (extHolder && extHolder.id !== existing?.id)
    throw new RowConflict([{
      field: "externalCandidateId",
      message: `External ID ${r.externalCandidateId} is already mapped to ${extHolder.code} (${extHolder.candidate.code} · ${extHolder.language.name} · ${extHolder.workType.name})`,
    }]);
  // On the same external platform, an external ID identifies exactly one candidate.
  if (platformHolder)
    throw new RowConflict([{
      field: "externalCandidateId",
      message: `External ID ${r.externalCandidateId} on this platform already belongs to candidate ${platformHolder.candidate.code} (${platformHolder.code}, ${platformHolder.project.code})`,
    }]);

  const fields = {
    vendorId: r.vendorId,
    platformId: r.platformId,
    // Optional: a blank external ID never clears one that is already set.
    ...(r.externalCandidateId ? { externalCandidateId: r.externalCandidateId } : {}),
    status: r.status,
    candidateRate: dec(r.candidateRate),
    vendorRate: dec(r.vendorRate),
    clientBillingRate: dec(r.clientBillingRate),
    ...(r.assignmentDate ? { assignmentDate: r.assignmentDate } : {}),
    ...(r.startDate !== undefined ? { startDate: r.startDate } : {}),
    ...(r.endDate !== undefined ? { endDate: r.endDate } : {}),
  };

  if (existing) {
    const sameKey = (!r.externalCandidateId || existing.externalCandidateId === r.externalCandidateId) && existing.platformId === r.platformId;
    if (existing.status === "REMOVED") {
      // Re-adding a removed assignment reactivates it and keeps its permanent ASN ID.
      const a = await tx.candidateAssignment.update({
        where: { id: existing.id },
        data: { ...fields, status: r.status === "REMOVED" ? "ASSIGNED" : r.status, assignedById: actorId, importId: importId ?? existing.importId },
      });
      await recordMapping(tx, a, "REACTIVATED", actorId, src, existing.externalCandidateId !== a.externalCandidateId ? existing.externalCandidateId : null);
      await syncAssignmentRates(tx, a, actorId);
      return { outcome: "UPDATED", assignment: a };
    }
    if (sameKey) {
      const changed =
        existing.status !== r.status ||
        !sameDec(existing.candidateRate, r.candidateRate) ||
        !sameDec(existing.vendorRate, r.vendorRate) ||
        !sameDec(existing.clientBillingRate, r.clientBillingRate) ||
        (!!r.assignmentDate && !sameDate(existing.assignmentDate, r.assignmentDate));
      if (mode === "UPSERT" && changed) {
        const a = await tx.candidateAssignment.update({ where: { id: existing.id }, data: { ...fields, importId: importId ?? existing.importId } });
        await syncAssignmentRates(tx, a, actorId);
        return { outcome: "UPDATED", assignment: a }; // external ID unchanged → no mapping event
      }
      return { outcome: "DUPLICATE", assignment: existing };
    }
    if (mode === "CREATE")
      throw new RowConflict([{
        field: "externalCandidateId",
        message: `${r.candidateCode} is already assigned for ${r.languageName} / ${r.workTypeName} on ${r.projectCode} as ${existing.code}${existing.externalCandidateId ? ` with external ID ${existing.externalCandidateId}` : ""}. Use "Update existing" mode to change it.`,
      }]);
    const a = await tx.candidateAssignment.update({ where: { id: existing.id }, data: { ...fields, importId: importId ?? existing.importId } });
    await recordMapping(tx, a, "CHANGED", actorId, src, existing.externalCandidateId);
    await syncAssignmentRates(tx, a, actorId);
    return { outcome: "UPDATED", assignment: a };
  }

  const a = await tx.candidateAssignment.create({
    data: {
      code: await nextCode(tx, "assignment"),
      projectId: r.projectId,
      candidateId: r.candidateId,
      languageId: r.languageId,
      workTypeId: r.workTypeId,
      assignedById: actorId,
      importId: importId ?? null,
      ...fields,
    },
  });
  await recordMapping(tx, a, "CREATED", actorId, src);
  if (a.candidateRate !== null || a.vendorRate !== null || a.clientBillingRate !== null) await syncAssignmentRates(tx, a, actorId);
  return { outcome: "CREATED", assignment: a };
}

export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
