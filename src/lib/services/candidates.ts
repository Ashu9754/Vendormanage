import type { CandidateStatus, Prisma, UserStatus } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import type { MailResult } from "../mailer";
import { notifyRoles, notifyUsers } from "../notify";
import { can, type Actor } from "../rbac";
import { parse } from "../validation/parse";
import {
  candidateCreateSchema,
  candidateListSchema,
  candidateSelfUpdateSchema,
  candidateStatusSchema,
  candidateUpdateSchema,
} from "../validation/candidate";
import { ensureEmailFree, revokeAllSessions, sendSetupLink, unusablePasswordHash, validLanguageIds } from "./auth";
import { assertCan, assertCanWrite, isAdmin, paged, paginate, type RequestMeta } from "./context";
import { plural } from "../format";

const include = {
  vendor: { select: { id: true, code: true, name: true } },
  languages: { include: { language: true } },
  user: { select: { id: true, status: true, lastLoginAt: true } },
  approvedBy: { select: { id: true, name: true } },
} satisfies Prisma.CandidateInclude;

type CandidateRow = Prisma.CandidateGetPayload<{ include: typeof include }>;

/** Row-level scope: which candidates the actor may see at all. */
export function candidateScope(actor: Actor): Prisma.CandidateWhereInput {
  const base: Prisma.CandidateWhereInput = { deletedAt: null };
  if (can(actor.role, "candidate:read_all")) return base;
  if (actor.role === "VENDOR") return actor.vendorId ? { ...base, vendorId: actor.vendorId } : { id: "__none__" };
  if (actor.role === "CANDIDATE") return actor.candidateId ? { ...base, id: actor.candidateId } : { id: "__none__" };
  return { id: "__none__" };
}

function maskAccount(n: string | null) {
  return n ? `••••${n.slice(-4)}` : null;
}

/** The candidate is in the acting vendor's team. */
const ownTeam = (actor: Actor, c: { vendorId: string | null }) => actor.role === "VENDOR" && !!actor.vendorId && c.vendorId === actor.vendorId;

/** Field-level visibility: bank details only for Admin/Finance and the candidate themself. */
export function toCandidateDTO(c: CandidateRow, actor: Actor) {
  // A vendor pays its own team, so it sees its own team members' bank details.
  const seesBank = can(actor.role, "candidate:read_bank") || actor.candidateId === c.id || ownTeam(actor, c);
  return {
    id: c.id,
    code: c.code,
    fullName: c.fullName,
    email: c.email,
    mobile: c.mobile,
    state: c.state,
    city: c.city,
    skills: c.skills,
    experienceYears: Number(c.experienceYears),
    status: c.status,
    vendor: c.vendor,
    languages: c.languages.map((l) => ({ id: l.language.id, name: l.language.name })),
    hasAccount: !!c.user,
    lastLoginAt: c.user?.lastLoginAt ?? null,
    approvedBy: c.approvedBy?.name ?? null,
    approvedAt: c.approvedAt,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    bank: seesBank
      ? {
          bankAccountName: c.bankAccountName,
          bankAccountNumber: c.bankAccountNumber,
          bankAccountNumberMasked: maskAccount(c.bankAccountNumber),
          bankIfsc: c.bankIfsc,
          bankName: c.bankName,
          upiId: c.upiId,
        }
      : null,
  };
}
export type CandidateDTO = ReturnType<typeof toCandidateDTO>;

export async function listCandidates(actor: Actor, rawQuery: unknown) {
  const q = parse(candidateListSchema, rawQuery);
  const where: Prisma.CandidateWhereInput = { AND: [candidateScope(actor)] };
  const and = where.AND as Prisma.CandidateWhereInput[];
  if (q.q)
    and.push({
      OR: [
        { fullName: { contains: q.q, mode: "insensitive" } },
        { email: { contains: q.q, mode: "insensitive" } },
        { code: { contains: q.q, mode: "insensitive" } },
        { mobile: { contains: q.q } },
        { city: { contains: q.q, mode: "insensitive" } },
        { skills: { has: q.q } },
      ],
    });
  if (q.status) and.push({ status: q.status });
  if (q.vendorId) and.push({ vendorId: q.vendorId });
  if (q.languageId) and.push({ languages: { some: { languageId: q.languageId } } });
  if (q.state) and.push({ state: { equals: q.state, mode: "insensitive" } });

  const [rows, total] = await prisma.$transaction([
    prisma.candidate.findMany({ where, include, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.candidate.count({ where }),
  ]);
  return paged(rows.map((r) => toCandidateDTO(r, actor)), total, q.page, q.pageSize);
}

export async function getCandidate(actor: Actor, id: string) {
  const c = await prisma.candidate.findFirst({ where: { AND: [candidateScope(actor), { id }] }, include });
  if (!c) throw NotFound("Candidate");
  return toCandidateDTO(c, actor);
}

async function checkVendor(vendorId: string | null | undefined) {
  if (!vendorId) return;
  const v = await prisma.vendor.findFirst({ where: { id: vendorId, deletedAt: null, status: { in: ["ACTIVE", "PENDING_APPROVAL"] } } });
  if (!v) throw BadRequest("Selected vendor partner is not available.", { vendorId: ["Invalid vendor"] });
}

/**
 * Admins and Vendor Partners both create active candidates: a vendor's own team
 * members need no TSB approval (admins are told they were added). A login
 * account is created and a set-password link is emailed.
 */
export async function createCandidate(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "candidate:create");
  assertCanWrite(actor);
  const input = parse(candidateCreateSchema, raw);
  if (actor.role === "VENDOR") input.vendorId = actor.vendorId; // vendors can only add to their own team
  await checkVendor(input.vendorId);
  await validLanguageIds(prisma, input.languageIds);
  const approved = isAdmin(actor) || actor.role === "VENDOR";

  const passwordHash = await unusablePasswordHash(); // hash outside the transaction
  const candidate = await prisma.$transaction(async (tx) => {
    await ensureEmailFree(tx, input.email);
    const user = await tx.user.create({
      data: {
        email: input.email,
        name: input.fullName,
        passwordHash,
        role: "CANDIDATE",
        status: approved ? "ACTIVE" : "PENDING",
      },
    });
    const code = await nextCode(tx, "candidate");
    const { languageIds, ...profile } = input;
    const c = await tx.candidate.create({
      data: {
        ...profile,
        code,
        userId: user.id,
        status: approved ? "ACTIVE" : "PENDING_APPROVAL",
        approvedById: approved ? actor.id : null,
        approvedAt: approved ? new Date() : null,
        languages: { create: languageIds.map((languageId) => ({ languageId })) },
      },
      include,
    });
    await audit(tx, { actorId: actor.id, action: "candidate.created", entityType: "Candidate", entityId: c.id, after: c, ipAddress: meta.ip });
    if (actor.role === "VENDOR")
      await notifyRoles(tx, ["SUPER_ADMIN", "ADMIN"], {
        type: "candidate.added_by_vendor",
        title: `${c.vendor?.name ?? "A vendor"} added ${c.fullName} (${code})`,
        body: "Active straight away: vendors' own team members need no approval.",
        link: `/candidates/${c.id}`,
      });
    return c;
  });
  const mail: MailResult = await sendSetupLink(candidate.userId!);
  return { candidate: toCandidateDTO(candidate, actor), mail };
}

export async function updateCandidate(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const existing = await prisma.candidate.findFirst({ where: { AND: [candidateScope(actor), { id }] }, include });
  if (!existing) throw NotFound("Candidate");

  const self = actor.candidateId === id;
  let input: Record<string, unknown>;
  if (can(actor.role, "candidate:update")) input = parse(candidateUpdateSchema, raw);
  else if (self) input = parse(candidateSelfUpdateSchema, raw);
  // A vendor manages its own team's profiles; it cannot move a member to another vendor.
  else if (ownTeam(actor, existing)) input = parse(candidateUpdateSchema.omit({ vendorId: true }), raw);
  else throw Forbidden();

  const { languageIds, ...data } = input as { languageIds?: string[] } & Prisma.CandidateUncheckedUpdateInput;
  if (languageIds) await validLanguageIds(prisma, languageIds);
  if ("vendorId" in data) await checkVendor(data.vendorId as string | null);
  // `code` is never accepted by any schema; the DB trigger also rejects changes.

  const updated = await prisma.$transaction(async (tx) => {
    if (typeof data.email === "string" && data.email !== existing.email) {
      await ensureEmailFree(tx, data.email);
      if (existing.userId) await tx.user.update({ where: { id: existing.userId }, data: { email: data.email } });
    }
    if (typeof data.fullName === "string" && existing.userId)
      await tx.user.update({ where: { id: existing.userId }, data: { name: data.fullName } });
    const c = await tx.candidate.update({
      where: { id },
      data: {
        ...data,
        ...(languageIds ? { languages: { deleteMany: {}, create: languageIds.map((languageId) => ({ languageId })) } } : {}),
      },
      include,
    });
    await audit(tx, { actorId: actor.id, action: "candidate.updated", entityType: "Candidate", entityId: id, before: existing, after: c, ipAddress: meta.ip });
    return c;
  });
  return toCandidateDTO(updated, actor);
}

const STATUS_ACTIONS: Record<string, { from: CandidateStatus[]; to: CandidateStatus; user: UserStatus }> = {
  approve: { from: ["PENDING_APPROVAL", "REJECTED"], to: "ACTIVE", user: "ACTIVE" },
  reject: { from: ["PENDING_APPROVAL"], to: "REJECTED", user: "INACTIVE" },
  activate: { from: ["INACTIVE", "RESTRICTED"], to: "ACTIVE", user: "ACTIVE" },
  deactivate: { from: ["ACTIVE", "RESTRICTED", "PENDING_APPROVAL"], to: "INACTIVE", user: "INACTIVE" },
  restrict: { from: ["ACTIVE"], to: "RESTRICTED", user: "RESTRICTED" },
};

/** What a vendor may do to its own team members (an admin's restriction is not the vendor's to lift). */
const VENDOR_STATUS_ACTIONS: Record<string, CandidateStatus[]> = { deactivate: ["ACTIVE", "PENDING_APPROVAL"], activate: ["INACTIVE"] };

export async function changeCandidateStatus(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const { action, reason } = parse(candidateStatusSchema, raw);
  const rule = STATUS_ACTIONS[action];
  const existing = await prisma.candidate.findFirst({ where: { id, deletedAt: null } });
  if (!can(actor.role, "candidate:approve")) {
    if (!existing || !ownTeam(actor, existing)) throw Forbidden();
    if (!VENDOR_STATUS_ACTIONS[action]?.includes(existing.status)) throw BadRequest(`You can deactivate an active team member or reactivate one you deactivated.`);
  }
  if (!existing) throw NotFound("Candidate");
  if (!rule.from.includes(existing.status))
    throw BadRequest(`Cannot ${action} a candidate whose status is ${existing.status.replace("_", " ").toLowerCase()}.`);

  const updated = await prisma.$transaction(async (tx) => {
    const c = await tx.candidate.update({
      where: { id },
      data: {
        status: rule.to,
        ...(action === "approve" ? { approvedById: actor.id, approvedAt: new Date() } : {}),
      },
      include,
    });
    if (existing.userId) {
      await tx.user.update({ where: { id: existing.userId }, data: { status: rule.user } });
      if (rule.user === "INACTIVE") await revokeAllSessions(tx, existing.userId);
      await notifyUsers(tx, [existing.userId], {
        type: `candidate.${action}`,
        title:
          action === "approve"
            ? `Your candidate profile ${existing.code} has been approved`
            : `Your account status changed to ${rule.to.toLowerCase().replace("_", " ")}`,
        body: reason ?? undefined,
        link: "/dashboard",
      });
    }
    await audit(tx, { actorId: actor.id, action: `candidate.${action}`, entityType: "Candidate", entityId: id, before: { status: existing.status }, after: { status: rule.to, reason }, ipAddress: meta.ip });
    return c;
  });
  return toCandidateDTO(updated, actor);
}

/** Soft delete: the record and its permanent ID are retained for history; the ID is never reissued. */
export async function deleteCandidate(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertCan(actor, "candidate:delete");
  assertCanWrite(actor);
  const existing = await prisma.candidate.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw NotFound("Candidate");
  const active = await prisma.candidateAssignment.count({ where: { candidateId: id, status: { in: ["ASSIGNED", "ACTIVE"] } } });
  if (active) throw BadRequest(`Candidate has ${plural(active, "open project assignment")}. Remove or complete them first.`);
  await prisma.$transaction(async (tx) => {
    await tx.candidate.update({ where: { id }, data: { deletedAt: new Date(), status: "INACTIVE" } });
    if (existing.userId) {
      await tx.user.update({ where: { id: existing.userId }, data: { status: "INACTIVE" } });
      await revokeAllSessions(tx, existing.userId);
    }
    await audit(tx, { actorId: actor.id, action: "candidate.deleted", entityType: "Candidate", entityId: id, before: existing, ipAddress: meta.ip });
  });
}
