import type { Prisma, UserStatus, VendorStatus } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import { notifyUsers } from "../notify";
import { can, type Actor } from "../rbac";
import { parse } from "../validation/parse";
import {
  vendorCreateSchema,
  vendorListSchema,
  vendorSelfUpdateSchema,
  vendorStatusSchema,
  vendorTeamSchema,
  vendorUpdateSchema,
} from "../validation/vendor";
import { ensureEmailFree, revokeAllSessions, sendSetupLink, unusablePasswordHash } from "./auth";
import { assertCan, assertCanWrite, paged, paginate, type RequestMeta } from "./context";
import { plural } from "../format";

const include = {
  user: { select: { id: true, status: true, lastLoginAt: true } },
  approvedBy: { select: { name: true } },
  _count: {
    select: {
      candidates: { where: { deletedAt: null } },
      assignments: { where: { status: { in: ["ASSIGNED", "ACTIVE"] } } },
    },
  },
} satisfies Prisma.VendorInclude;

type VendorRow = Prisma.VendorGetPayload<{ include: typeof include }>;

export function vendorScope(actor: Actor): Prisma.VendorWhereInput {
  const base: Prisma.VendorWhereInput = { deletedAt: null };
  if (can(actor.role, "vendor:read_all")) return base;
  if (actor.role === "VENDOR" && actor.vendorId) return { ...base, id: actor.vendorId };
  return { id: "__none__" };
}

export function toVendorDTO(v: VendorRow, actor: Actor) {
  const seesBank = can(actor.role, "vendor:read_bank") || actor.vendorId === v.id;
  return {
    id: v.id,
    code: v.code,
    name: v.name,
    contactPerson: v.contactPerson,
    email: v.email,
    mobile: v.mobile,
    address: v.address,
    gstin: v.gstin,
    status: v.status,
    teamSize: v._count.candidates,
    activeProjects: v._count.assignments,
    hasAccount: !!v.user,
    lastLoginAt: v.user?.lastLoginAt ?? null,
    approvedBy: v.approvedBy?.name ?? null,
    approvedAt: v.approvedAt,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    bank: seesBank
      ? {
          bankAccountName: v.bankAccountName,
          bankAccountNumber: v.bankAccountNumber,
          bankIfsc: v.bankIfsc,
          bankName: v.bankName,
        }
      : null,
  };
}
export type VendorDTO = ReturnType<typeof toVendorDTO>;

export async function listVendors(actor: Actor, rawQuery: unknown) {
  const q = parse(vendorListSchema, rawQuery);
  const and: Prisma.VendorWhereInput[] = [vendorScope(actor)];
  if (q.q)
    and.push({
      OR: [
        { name: { contains: q.q, mode: "insensitive" } },
        { code: { contains: q.q, mode: "insensitive" } },
        { email: { contains: q.q, mode: "insensitive" } },
        { contactPerson: { contains: q.q, mode: "insensitive" } },
        { gstin: { contains: q.q, mode: "insensitive" } },
      ],
    });
  if (q.status) and.push({ status: q.status });
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.vendor.findMany({ where, include, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.vendor.count({ where }),
  ]);
  return paged(rows.map((r) => toVendorDTO(r, actor)), total, q.page, q.pageSize);
}

/** Minimal list used by dropdowns (registration and forms). Public-safe fields only. */
export async function vendorOptions(opts: { includePending?: boolean } = {}) {
  return prisma.vendor.findMany({
    where: { deletedAt: null, status: { in: opts.includePending ? ["ACTIVE", "PENDING_APPROVAL"] : ["ACTIVE"] } },
    select: { id: true, code: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function getVendor(actor: Actor, id: string) {
  const v = await prisma.vendor.findFirst({ where: { AND: [vendorScope(actor), { id }] }, include });
  if (!v) throw NotFound("Vendor");
  return toVendorDTO(v, actor);
}

export async function createVendor(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "vendor:create");
  assertCanWrite(actor);
  const input = parse(vendorCreateSchema, raw);
  const passwordHash = await unusablePasswordHash(); // hash outside the transaction
  const vendor = await prisma.$transaction(async (tx) => {
    await ensureEmailFree(tx, input.email);
    const user = await tx.user.create({
      data: { email: input.email, name: input.contactPerson, passwordHash, role: "VENDOR", status: "ACTIVE" },
    });
    const code = await nextCode(tx, "vendor");
    const v = await tx.vendor.create({
      data: { ...input, code, userId: user.id, status: "ACTIVE", approvedById: actor.id, approvedAt: new Date() },
      include,
    });
    await audit(tx, { actorId: actor.id, action: "vendor.created", entityType: "Vendor", entityId: v.id, after: v, ipAddress: meta.ip });
    return v;
  });
  const mail = await sendSetupLink(vendor.userId!);
  return { vendor: toVendorDTO(vendor, actor), mail };
}

export async function updateVendor(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const existing = await prisma.vendor.findFirst({ where: { AND: [vendorScope(actor), { id }] }, include });
  if (!existing) throw NotFound("Vendor");
  let data: Prisma.VendorUncheckedUpdateInput;
  if (can(actor.role, "vendor:update")) data = parse(vendorUpdateSchema, raw);
  else if (actor.vendorId === id) data = parse(vendorSelfUpdateSchema, raw);
  else throw Forbidden();

  const updated = await prisma.$transaction(async (tx) => {
    if (typeof data.email === "string" && data.email !== existing.email) {
      await ensureEmailFree(tx, data.email);
      if (existing.userId) await tx.user.update({ where: { id: existing.userId }, data: { email: data.email } });
    }
    if (typeof data.contactPerson === "string" && existing.userId)
      await tx.user.update({ where: { id: existing.userId }, data: { name: data.contactPerson } });
    const v = await tx.vendor.update({ where: { id }, data, include });
    await audit(tx, { actorId: actor.id, action: "vendor.updated", entityType: "Vendor", entityId: id, before: existing, after: v, ipAddress: meta.ip });
    return v;
  });
  return toVendorDTO(updated, actor);
}

const STATUS_ACTIONS: Record<string, { from: VendorStatus[]; to: VendorStatus; user: UserStatus }> = {
  approve: { from: ["PENDING_APPROVAL", "REJECTED"], to: "ACTIVE", user: "ACTIVE" },
  reject: { from: ["PENDING_APPROVAL"], to: "REJECTED", user: "INACTIVE" },
  activate: { from: ["INACTIVE", "SUSPENDED"], to: "ACTIVE", user: "ACTIVE" },
  deactivate: { from: ["ACTIVE", "SUSPENDED", "PENDING_APPROVAL"], to: "INACTIVE", user: "INACTIVE" },
  suspend: { from: ["ACTIVE"], to: "SUSPENDED", user: "RESTRICTED" },
};

export async function changeVendorStatus(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "vendor:approve");
  assertCanWrite(actor);
  const { action } = parse(vendorStatusSchema, raw);
  const rule = STATUS_ACTIONS[action];
  const existing = await prisma.vendor.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw NotFound("Vendor");
  if (!rule.from.includes(existing.status))
    throw BadRequest(`Cannot ${action} a vendor whose status is ${existing.status.replace("_", " ").toLowerCase()}.`);
  const updated = await prisma.$transaction(async (tx) => {
    const v = await tx.vendor.update({
      where: { id },
      data: { status: rule.to, ...(action === "approve" ? { approvedById: actor.id, approvedAt: new Date() } : {}) },
      include,
    });
    if (existing.userId) {
      await tx.user.update({ where: { id: existing.userId }, data: { status: rule.user } });
      if (rule.user === "INACTIVE") await revokeAllSessions(tx, existing.userId);
      await notifyUsers(tx, [existing.userId], {
        type: `vendor.${action}`,
        title: action === "approve" ? `Your vendor account ${existing.code} has been approved` : `Your vendor account is now ${rule.to.toLowerCase().replace("_", " ")}`,
        link: "/dashboard",
      });
    }
    await audit(tx, { actorId: actor.id, action: `vendor.${action}`, entityType: "Vendor", entityId: id, before: { status: existing.status }, after: { status: rule.to }, ipAddress: meta.ip });
    return v;
  });
  return toVendorDTO(updated, actor);
}

export async function deleteVendor(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertCan(actor, "vendor:delete");
  assertCanWrite(actor);
  const existing = await prisma.vendor.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw NotFound("Vendor");
  const open = await prisma.vendorAssignment.count({ where: { vendorId: id, status: { in: ["ASSIGNED", "ACTIVE"] } } });
  if (open) throw BadRequest(`Vendor is assigned to ${plural(open, "open project")}. Remove those assignments first.`);
  await prisma.$transaction(async (tx) => {
    await tx.vendor.update({ where: { id }, data: { deletedAt: new Date(), status: "INACTIVE" } });
    await tx.candidate.updateMany({ where: { vendorId: id }, data: { vendorId: null } });
    if (existing.userId) {
      await tx.user.update({ where: { id: existing.userId }, data: { status: "INACTIVE" } });
      await revokeAllSessions(tx, existing.userId);
    }
    await audit(tx, { actorId: actor.id, action: "vendor.deleted", entityType: "Vendor", entityId: id, before: existing, ipAddress: meta.ip });
  });
}

/** Team management: link or unlink an existing candidate to a vendor. Admin only. */
export async function manageVendorTeam(actor: Actor, vendorId: string, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "vendor:update");
  assertCanWrite(actor);
  const { candidateId, action } = parse(vendorTeamSchema, raw);
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, deletedAt: null } });
  if (!vendor) throw NotFound("Vendor");
  const cand = await prisma.candidate.findFirst({ where: { id: candidateId, deletedAt: null } });
  if (!cand) throw NotFound("Candidate");
  if (action === "add" && cand.vendorId && cand.vendorId !== vendorId)
    throw BadRequest("This candidate already belongs to another vendor. Remove them from that vendor first.");
  if (action === "remove" && cand.vendorId !== vendorId) throw BadRequest("This candidate is not on this vendor's team.");
  await prisma.$transaction(async (tx) => {
    await tx.candidate.update({ where: { id: candidateId }, data: { vendorId: action === "add" ? vendorId : null } });
    await audit(tx, { actorId: actor.id, action: `vendor.team_${action}`, entityType: "Vendor", entityId: vendorId, after: { candidateId, candidateCode: cand.code }, ipAddress: meta.ip });
  });
}
