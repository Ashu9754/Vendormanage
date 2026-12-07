import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import { notifyUsers } from "../notify";
import { can, type Actor } from "../rbac";
import { parse } from "../validation/parse";
import {
  assignmentStatusSchema,
  candidateAssignSchema,
  PROJECT_TRANSITIONS,
  projectCreateSchema,
  projectListSchema,
  projectStatusSchema,
  projectUpdateSchema,
  vendorAssignSchema,
} from "../validation/project";
import { assertCan, assertCanWrite, isAdmin, paged, paginate, type RequestMeta } from "./context";
import { teamVendorOf } from "./team-payouts";
import { recalculateProjectPayouts } from "./work";
import { syncProjectDefaultRates } from "../finance/rates";
import { buildContext, isUniqueViolation, recordMapping, RowConflict, validateRow, writeAssignment, type RowError } from "./assignment-core";
import { plural } from "../format";

const listInclude = {
  client: { select: { id: true, name: true } },
  platform: { select: { id: true, name: true } },
  managers: { include: { user: { select: { id: true, name: true } } }, orderBy: { isPrimary: "desc" } },
  languages: { include: { language: true } },
  workTypes: { include: { workType: true } },
  _count: { select: { candidateAssignments: { where: { status: { in: ["ASSIGNED", "ACTIVE"] } } } } },
} satisfies Prisma.ProjectInclude;

const detailInclude = {
  ...listInclude,
  createdBy: { select: { id: true, name: true } },
  vendorAssignments: { include: { vendor: { select: { id: true, code: true, name: true, status: true } } }, orderBy: { assignedAt: "asc" } },
  candidateAssignments: {
    include: {
      candidate: { select: { id: true, code: true, fullName: true, email: true, status: true, userId: true } },
      vendor: { select: { id: true, code: true, name: true } },
      assignedBy: { select: { name: true } },
      language: { select: { id: true, name: true } },
      workType: { select: { id: true, name: true } },
      platform: { select: { id: true, name: true } },
      import: { select: { id: true, code: true } },
    },
    orderBy: { createdAt: "desc" },
  },
} satisfies Prisma.ProjectInclude;

export const ASSIGNMENT_PAGE_SIZE = 50;

/** Assignments are paginated (projects can hold thousands after bulk imports). */
function detailIncludeFor(where: Prisma.CandidateAssignmentWhereInput, page: number) {
  return {
    ...detailInclude,
    candidateAssignments: { ...detailInclude.candidateAssignments, where, take: ASSIGNMENT_PAGE_SIZE, skip: (page - 1) * ASSIGNMENT_PAGE_SIZE },
  };
}

/** Which of a project's assignments the actor may see. */
function assignmentScope(actor: Actor): Prisma.CandidateAssignmentWhereInput {
  if (!["VENDOR", "CANDIDATE"].includes(actor.role)) return {};
  return actor.role === "VENDOR" ? { vendorId: actor.vendorId ?? "__none__" } : { candidateId: actor.candidateId ?? "__none__" };
}

/** Lightweight include for authorisation/edit checks (no assignment rows). */
const editInclude = {
  managers: { include: { user: { select: { id: true, name: true } } } },
  vendorAssignments: { include: { vendor: { select: { id: true, code: true, name: true, status: true } } } },
} satisfies Prisma.ProjectInclude;

type ListRow = Prisma.ProjectGetPayload<{ include: typeof listInclude }>;
type DetailRow = Prisma.ProjectGetPayload<{ include: typeof detailInclude }>;

/** Row-level scope for projects. */
export function projectScope(actor: Actor): Prisma.ProjectWhereInput {
  if (can(actor.role, "project:read_all")) return {};
  switch (actor.role) {
    case "PROJECT_MANAGER":
      return { managers: { some: { userId: actor.id } } };
    case "VENDOR":
      return actor.vendorId
        ? { status: { not: "DRAFT" }, vendorAssignments: { some: { vendorId: actor.vendorId, status: { not: "REMOVED" } } } }
        : { id: "__none__" };
    case "CANDIDATE":
      return actor.candidateId
        ? { status: { not: "DRAFT" }, candidateAssignments: { some: { candidateId: actor.candidateId, status: { not: "REMOVED" } } } }
        : { id: "__none__" };
    default:
      return { id: "__none__" };
  }
}

/**
 * Field-level rate visibility per role. TSB's candidate rate applies only to candidates TSB pays
 * directly: vendors and vendor candidates (`viaVendor`) never see it, because the vendor sets
 * its own team rate.
 */
export function visibleRates(actor: Actor, viaVendor = false) {
  if (actor.role === "CANDIDATE") return { candidateRate: !viaVendor, vendorRate: false, clientBillingRate: false };
  if (actor.role === "VENDOR") return { candidateRate: false, vendorRate: true, clientBillingRate: false };
  return { candidateRate: true, vendorRate: true, clientBillingRate: can(actor.role, "billing:view") };
}

function baseDTO(p: ListRow, actor: Actor, viaVendor = false) {
  const r = visibleRates(actor, viaVendor);
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    client: p.client,
    platform: p.platform,
    category: p.category,
    status: p.status,
    startDate: p.startDate,
    endDate: p.endDate,
    currency: p.currency,
    candidateRate: r.candidateRate ? p.candidateRate.toString() : null,
    vendorRate: r.vendorRate ? p.vendorRate.toString() : null,
    clientBillingRate: r.clientBillingRate ? p.clientBillingRate.toString() : null,
    managers: p.managers.map((m) => ({ id: m.user.id, name: m.user.name, isPrimary: m.isPrimary })),
    languages: p.languages.map((l) => ({ id: l.language.id, name: l.language.name })),
    workTypes: p.workTypes.map((w) => ({ id: w.workType.id, name: w.workType.name })),
    activeAssignments: p._count.candidateAssignments,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function detailDTO(p: DetailRow, actor: Actor, page = { total: p.candidateAssignments.length, page: 1, q: "" }, viaVendor = false) {
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const candidateAssignments = p.candidateAssignments; // already scoped by role in the query
  return {
    assignmentTotal: page.total,
    assignmentPage: page.page,
    assignmentPageCount: Math.max(1, Math.ceil(page.total / ASSIGNMENT_PAGE_SIZE)),
    assignmentQuery: page.q,
    ...baseDTO(p, actor, viaVendor),
    description: p.description,
    instructions: p.instructions,
    createdBy: internal ? p.createdBy?.name ?? null : null,
    vendorAssignments: internal
      ? p.vendorAssignments.map((v) => ({ id: v.id, status: v.status, assignedAt: v.assignedAt, vendor: v.vendor }))
      : [],
    candidateAssignments: candidateAssignments.map((a) => {
      const r = visibleRates(actor);
      const eff = (o: Prisma.Decimal | null, base: Prisma.Decimal) => (o ?? base).toString();
      // A vendor's candidate is paid by the vendor at the vendor's own team rate: TSB sees neither.
      const team = !!a.vendor;
      const candidateRate = team ? (internal ? null : a.teamRate?.toString() ?? null) : r.candidateRate ? eff(a.candidateRate, p.candidateRate) : null;
      return {
        id: a.id,
        code: a.code,
        status: a.status,
        assignmentDate: a.assignmentDate,
        startDate: a.startDate,
        endDate: a.endDate,
        language: a.language,
        workType: a.workType,
        platform: a.platform,
        externalCandidateId: a.externalCandidateId,
        candidate: { id: a.candidate.id, code: a.candidate.code, fullName: a.candidate.fullName, status: a.candidate.status },
        vendor: a.vendor,
        // Effective rates (assignment override, else project rate), masked by role.
        candidateRate,
        rateSetByVendor: team,
        vendorRate: r.vendorRate ? eff(a.vendorRate, p.vendorRate) : null,
        clientBillingRate: r.clientBillingRate ? eff(a.clientBillingRate, p.clientBillingRate) : null,
        hasRateOverride: internal && ((!team && a.candidateRate !== null) || a.vendorRate !== null || a.clientBillingRate !== null),
        importCode: internal ? a.import?.code ?? null : null,
        assignedBy: internal ? a.assignedBy?.name ?? null : null,
        createdAt: a.createdAt,
      };
    }),
    canEdit: canEditProject(actor, p),
    canManageAssignments: canEditProject(actor, p) && !["ARCHIVED", "CANCELLED", "COMPLETED"].includes(p.status),
  };
}
export type ProjectDTO = ReturnType<typeof baseDTO>;
export type ProjectDetailDTO = ReturnType<typeof detailDTO>;

function canEditProject(actor: Actor, p: { managers: { userId?: string; user?: { id: string } }[] }) {
  if (actor.status !== "ACTIVE") return false;
  if (can(actor.role, "project:update_all")) return true;
  if (actor.role === "PROJECT_MANAGER") return p.managers.some((m) => (m.userId ?? m.user?.id) === actor.id);
  return false;
}

export async function listProjects(actor: Actor, rawQuery: unknown) {
  const q = parse(projectListSchema, rawQuery);
  const and: Prisma.ProjectWhereInput[] = [projectScope(actor)];
  if (q.q)
    and.push({
      OR: [
        { name: { contains: q.q, mode: "insensitive" } },
        { code: { contains: q.q, mode: "insensitive" } },
        { category: { contains: q.q, mode: "insensitive" } },
        { client: { name: { contains: q.q, mode: "insensitive" } } },
      ],
    });
  if (q.status) and.push({ status: q.status });
  if (q.clientId) and.push({ clientId: q.clientId });
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.project.findMany({ where, include: listInclude, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.project.count({ where }),
  ]);
  const viaVendor = actor.role === "CANDIDATE" && !!(await teamVendorOf(actor.candidateId));
  return paged(rows.map((r) => baseDTO(r, actor, viaVendor)), total, q.page, q.pageSize);
}

export async function getProject(actor: Actor, id: string, opts: { assignmentPage?: number; assignmentQ?: string } = {}) {
  const q = (opts.assignmentQ ?? "").trim().slice(0, 100);
  const where: Prisma.CandidateAssignmentWhereInput = {
    projectId: id,
    ...assignmentScope(actor),
    ...(q
      ? {
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { externalCandidateId: { contains: q, mode: "insensitive" } },
            { candidate: { code: { contains: q, mode: "insensitive" } } },
            { candidate: { fullName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const page = Math.max(1, Math.floor(opts.assignmentPage ?? 1) || 1);
  const p = await prisma.project.findFirst({ where: { AND: [projectScope(actor), { id }] }, include: detailIncludeFor(where, page) });
  if (!p) throw NotFound("Project");
  const total = await prisma.candidateAssignment.count({ where });
  const viaVendor = actor.role === "CANDIDATE" && !!(await teamVendorOf(actor.candidateId));
  return detailDTO(p, actor, { total, page, q }, viaVendor);
}

async function validateRefs(
  db: Db,
  d: { clientId?: string; platformId?: string | null; languageIds?: string[]; workTypeIds?: string[]; managerIds?: string[] },
) {
  if (d.clientId && !(await db.client.findFirst({ where: { id: d.clientId, isActive: true } })))
    throw BadRequest("Selected client is invalid.", { clientId: ["Invalid client"] });
  if (d.platformId && !(await db.platform.findFirst({ where: { id: d.platformId, isActive: true } })))
    throw BadRequest("Selected platform is invalid.", { platformId: ["Invalid platform"] });
  if (d.languageIds && (await db.language.count({ where: { id: { in: d.languageIds } } })) !== d.languageIds.length)
    throw BadRequest("One or more languages are invalid.", { languageIds: ["Invalid language"] });
  if (d.workTypeIds && (await db.workType.count({ where: { id: { in: d.workTypeIds } } })) !== d.workTypeIds.length)
    throw BadRequest("One or more work types are invalid.", { workTypeIds: ["Invalid work type"] });
  if (d.managerIds) {
    const n = await db.user.count({
      where: { id: { in: d.managerIds }, status: "ACTIVE", role: { in: ["PROJECT_MANAGER", "ADMIN", "SUPER_ADMIN"] } },
    });
    if (n !== d.managerIds.length)
      throw BadRequest("Project managers must be active Project Manager or Admin users.", { managerIds: ["Invalid project manager"] });
  }
}

export async function createProject(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "project:create");
  assertCanWrite(actor);
  // A PM always manages the projects they create.
  if (actor.role === "PROJECT_MANAGER" && raw && typeof raw === "object") {
    const ids = Array.isArray((raw as { managerIds?: unknown }).managerIds) ? (raw as { managerIds: string[] }).managerIds : [];
    raw = { ...raw, managerIds: ids.includes(actor.id) ? ids : [actor.id, ...ids] };
  }
  // Only the Super Admin sees or sets the client billing rate; anyone else's new project starts at 0 until they do.
  if (!can(actor.role, "billing:view") && raw && typeof raw === "object") raw = { ...raw, clientBillingRate: "0" };
  const input = parse(projectCreateSchema, raw);
  await validateRefs(prisma, input);
  const { languageIds, workTypeIds, managerIds, ...data } = input;

  const project = await prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "project");
    const p = await tx.project.create({
      data: {
        ...data,
        code,
        createdById: actor.id,
        languages: { create: languageIds.map((languageId) => ({ languageId })) },
        workTypes: { create: workTypeIds.map((workTypeId) => ({ workTypeId })) },
        managers: { create: managerIds.map((userId, i) => ({ userId, isPrimary: i === 0 })) },
      },
      include: detailIncludeFor({}, 1),
    });
    await syncProjectDefaultRates(tx, p, actor.id, "create");
    await audit(tx, { actorId: actor.id, action: "project.created", entityType: "Project", entityId: p.id, after: p, ipAddress: meta.ip });
    await notifyUsers(tx, managerIds.filter((m) => m !== actor.id), {
      type: "project.manager_assigned",
      title: `You are a project manager on ${p.name} (${code})`,
      link: `/projects/${p.id}`,
    });
    return p;
  });
  return detailDTO(project, actor);
}

async function loadEditable(actor: Actor, id: string) {
  assertCanWrite(actor);
  const p = await prisma.project.findUnique({ where: { id }, include: editInclude });
  if (!p) throw NotFound("Project");
  if (!canEditProject(actor, p)) {
    // Do not reveal existence to roles that cannot even see it.
    const visible = await prisma.project.count({ where: { AND: [projectScope(actor), { id }] } });
    if (!visible) throw NotFound("Project");
    throw Forbidden();
  }
  return p;
}

export async function updateProject(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  const existing = await loadEditable(actor, id);
  if (existing.status === "ARCHIVED") throw BadRequest("Archived projects cannot be edited.");
  if (!can(actor.role, "billing:view") && raw && typeof raw === "object") {
    const { clientBillingRate: _ignored, ...rest } = raw as Record<string, unknown>; // only the Super Admin changes it
    void _ignored;
    raw = rest;
  }
  const input = parse(projectUpdateSchema, raw);
  const start = input.startDate !== undefined ? input.startDate : existing.startDate;
  const end = input.endDate !== undefined ? input.endDate : existing.endDate;
  if (start && end && end < start) throw BadRequest("End date must be on or after start date", { endDate: ["End date must be on or after start date"] });
  await validateRefs(prisma, input);
  const { languageIds, workTypeIds, managerIds, ...data } = input;

  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.project.update({
      where: { id },
      data: {
        ...data,
        ...(languageIds ? { languages: { deleteMany: {}, create: languageIds.map((languageId) => ({ languageId })) } } : {}),
        ...(workTypeIds ? { workTypes: { deleteMany: {}, create: workTypeIds.map((workTypeId) => ({ workTypeId })) } } : {}),
        ...(managerIds ? { managers: { deleteMany: {}, create: managerIds.map((userId, i) => ({ userId, isPrimary: i === 0 })) } } : {}),
      },
      include: detailIncludeFor({}, 1),
    });
    await syncProjectDefaultRates(tx, p, actor.id, "update");
    await audit(tx, { actorId: actor.id, action: "project.updated", entityType: "Project", entityId: id, before: existing, after: p, ipAddress: meta.ip });
    return p;
  });
  // Rates changed → eligible payouts on existing work records must follow.
  if (input.candidateRate !== undefined || input.vendorRate !== undefined || input.clientBillingRate !== undefined) await recalculateProjectPayouts(id, actor.id, "Project rates changed");
  return detailDTO(updated, actor);
}

export async function changeProjectStatus(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  const existing = await loadEditable(actor, id);
  const { status } = parse(projectStatusSchema, raw);
  if (!PROJECT_TRANSITIONS[existing.status].includes(status))
    throw BadRequest(`A project cannot move from ${existing.status} to ${status}.`);
  if (status === "ARCHIVED" && !isAdmin(actor)) throw Forbidden("Only admins can archive projects.");
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.project.update({ where: { id }, data: { status }, include: detailIncludeFor({}, 1) });
    await audit(tx, { actorId: actor.id, action: "project.status_changed", entityType: "Project", entityId: id, before: { status: existing.status }, after: { status }, ipAddress: meta.ip });
    return p;
  });
  return detailDTO(updated, actor);
}

/** Only never-used drafts can be hard-deleted; anything else must be cancelled/archived. The ID is never reissued. */
export async function deleteProject(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertCan(actor, "project:delete");
  assertCanWrite(actor);
  const p = await prisma.project.findUnique({
    where: { id },
    include: { _count: { select: { candidateAssignments: true, vendorAssignments: true } } },
  });
  if (!p) throw NotFound("Project");
  if (p.status !== "DRAFT" || p._count.candidateAssignments || p._count.vendorAssignments)
    throw BadRequest("Only draft projects with no assignments can be deleted. Cancel or archive this project instead.");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('tsb.allow_rate_delete', 'on', true)`;
    await tx.rateCard.deleteMany({ where: { projectId: id } }); // the draft's default rates (never used)
    await tx.project.delete({ where: { id } });
    await audit(tx, { actorId: actor.id, action: "project.deleted", entityType: "Project", entityId: id, before: p, ipAddress: meta.ip });
  });
}

// ─────────────── Assignments ───────────────

function assertAssignable(p: { status: string }) {
  if (["ARCHIVED", "CANCELLED", "COMPLETED"].includes(p.status))
    throw BadRequest(`Assignments cannot be changed on a ${p.status.toLowerCase()} project.`);
}

export async function assignVendor(actor: Actor, projectId: string, raw: unknown, meta: RequestMeta = {}) {
  const p = await loadEditable(actor, projectId);
  assertAssignable(p);
  const { vendorId } = parse(vendorAssignSchema, raw);
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, status: "ACTIVE", deletedAt: null } });
  if (!vendor) throw BadRequest("Only active vendors can be assigned.", { vendorId: ["Vendor is not active"] });
  const va = await prisma.$transaction(async (tx) => {
    const row = await tx.vendorAssignment.upsert({
      where: { projectId_vendorId: { projectId, vendorId } },
      create: { projectId, vendorId },
      update: { status: "ASSIGNED" },
    });
    await audit(tx, { actorId: actor.id, action: "project.vendor_assigned", entityType: "Project", entityId: projectId, after: { vendorId, vendorCode: vendor.code }, ipAddress: meta.ip });
    if (p.status !== "DRAFT")
      await notifyUsers(tx, [vendor.userId], { type: "project.vendor_assigned", title: `Your team has been assigned to ${p.name} (${p.code})`, link: `/projects/${projectId}` });
    return row;
  });
  return va;
}

export async function setVendorAssignmentStatus(actor: Actor, projectId: string, assignmentId: string, raw: unknown, meta: RequestMeta = {}) {
  const p = await loadEditable(actor, projectId);
  assertAssignable(p);
  const { status } = parse(assignmentStatusSchema, raw);
  const va = p.vendorAssignments.find((v) => v.id === assignmentId);
  if (!va) throw NotFound("Vendor assignment");
  if (status === "REMOVED") {
    const open = await prisma.candidateAssignment.count({ where: { projectId, vendorId: va.vendor.id, status: { in: ["ASSIGNED", "ACTIVE"] } } });
    if (open) throw BadRequest(`Remove this vendor's ${plural(open, "open candidate assignment")} first.`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.vendorAssignment.update({ where: { id: assignmentId }, data: { status } });
    await audit(tx, { actorId: actor.id, action: "project.vendor_assignment_status", entityType: "Project", entityId: projectId, before: { status: va.status }, after: { vendorId: va.vendor.id, status }, ipAddress: meta.ip });
  });
}

const CORE_TO_FORM_FIELD: Record<string, string> = {
  projectCode: "projectId", candidateCode: "candidateId", language: "languageId", workType: "workTypeId",
  platform: "platformId", vendorCode: "candidateId", externalCandidateId: "externalCandidateId", assignmentDate: "assignmentDate",
  status: "status", candidateRate: "candidateRate", vendorRate: "vendorRate", clientBillingRate: "clientBillingRate", row: "candidateId",
};

function toFieldErrors(errors: RowError[]) {
  const fe: Record<string, string[]> = {};
  for (const e of errors) (fe[CORE_TO_FORM_FIELD[e.field] ?? e.field] ??= []).push(e.message);
  return fe;
}

/**
 * Individual assignment. Uses the same validation and write engine as bulk
 * import, so a candidate can hold several assignments on one project — one per
 * language × work type — each with its own external ID and rates.
 */
export async function assignCandidate(actor: Actor, projectId: string, raw: unknown, meta: RequestMeta = {}) {
  const p = await loadEditable(actor, projectId);
  assertAssignable(p);
  const input = parse(candidateAssignSchema, raw);
  const ctx = await buildContext(prisma, [], { projectIds: [projectId], candidateIds: [input.candidateId] });
  const res = validateRow(ctx, actor, {
    projectCode: projectId,
    candidateCode: input.candidateId,
    language: input.languageId,
    workType: input.workTypeId,
    platform: input.platformId,
    externalCandidateId: input.externalCandidateId,
    assignmentDate: input.assignmentDate,
    candidateRate: input.candidateRate,
    vendorRate: input.vendorRate,
    clientBillingRate: input.clientBillingRate,
  });
  if (!res.ok) throw BadRequest(res.errors[0].message, toFieldErrors(res.errors));
  if (input.startDate && input.endDate && input.endDate < input.startDate)
    throw BadRequest("End date must be on or after start date", { endDate: ["End date must be on or after start date"] });
  const resolved = { ...res.value, startDate: input.startDate, endDate: input.endDate };

  const run = () =>
    prisma.$transaction(async (tx) => {
      const { outcome, assignment } = await writeAssignment(tx, actor.id, resolved, "CREATE");
      if (outcome === "DUPLICATE")
        throw BadRequest(`${resolved.candidateCode} is already assigned for ${resolved.languageName} / ${resolved.workTypeName} as ${assignment.code}.`, {
          candidateId: ["Already assigned for this language and work type"],
        });
      const a = await tx.candidateAssignment.findUniqueOrThrow({ where: { id: assignment.id } });
      await audit(tx, { actorId: actor.id, action: outcome === "CREATED" ? "project.candidate_assigned" : "project.candidate_reassigned", entityType: "CandidateAssignment", entityId: a.id, after: a, ipAddress: meta.ip });
      if (p.status !== "DRAFT")
        await notifyUsers(tx, [resolved.candidateUserId], {
          type: "assignment.created",
          title: `You have been assigned to ${p.name} — ${resolved.languageName} (${a.code})`,
          link: `/projects/${projectId}`,
        });
      return a;
    });
  try {
    try {
      return await run();
    } catch (e) {
      // A concurrent request created the same assignment between our checks and insert: re-evaluate once.
      if (isUniqueViolation(e)) return await run();
      throw e;
    }
  } catch (e) {
    if (e instanceof RowConflict) throw BadRequest(e.errors[0].message, toFieldErrors(e.errors));
    throw e;
  }
}

export async function setCandidateAssignmentStatus(actor: Actor, projectId: string, assignmentId: string, raw: unknown, meta: RequestMeta = {}) {
  const p = await loadEditable(actor, projectId);
  assertAssignable(p);
  const { status } = parse(assignmentStatusSchema, raw);
  const a = await prisma.candidateAssignment.findFirst({ where: { id: assignmentId, projectId }, include: { candidate: { select: { userId: true } } } });
  if (!a) throw NotFound("Assignment");
  await prisma.$transaction(async (tx) => {
    const updated = await tx.candidateAssignment.update({ where: { id: assignmentId }, data: { status } });
    if ((status === "REMOVED") !== (a.status === "REMOVED"))
      await recordMapping(tx, updated, status === "REMOVED" ? "DEACTIVATED" : "REACTIVATED", actor.id, { source: "assignment" });
    await audit(tx, { actorId: actor.id, action: "assignment.status_changed", entityType: "CandidateAssignment", entityId: assignmentId, before: { status: a.status }, after: { status }, ipAddress: meta.ip });
    await notifyUsers(tx, [a.candidate.userId], { type: "assignment.status", title: `Assignment ${a.code} on ${p.name} is now ${status.toLowerCase()}`, link: `/projects/${projectId}` });
  });
}
