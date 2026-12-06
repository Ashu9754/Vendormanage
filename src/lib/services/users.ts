import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { assignableRoles, type Actor } from "../rbac";
import { parse } from "../validation/parse";
import { userCreateSchema, userListSchema, userUpdateSchema } from "../validation/user";
import { ensureEmailFree, revokeAllSessions, sendSetupLink, unusablePasswordHash } from "./auth";
import { assertCan, assertCanWrite, paged, paginate, type RequestMeta } from "./context";
import { plural } from "../format";

const select = {
  id: true, email: true, name: true, role: true, status: true, lastLoginAt: true, createdAt: true,
  candidate: { select: { id: true, code: true } },
  vendor: { select: { id: true, code: true } },
} satisfies Prisma.UserSelect;

export async function listUsers(actor: Actor, rawQuery: unknown) {
  assertCan(actor, "user:manage");
  const q = parse(userListSchema, rawQuery);
  const and: Prisma.UserWhereInput[] = [];
  if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: "insensitive" } }, { email: { contains: q.q, mode: "insensitive" } }] });
  if (q.role) and.push({ role: q.role });
  const where = { AND: and };
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({ where, select, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.user.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

/** Users eligible to be project managers (for project forms). */
export async function managerOptions() {
  return prisma.user.findMany({
    where: { status: "ACTIVE", role: { in: ["PROJECT_MANAGER", "ADMIN", "SUPER_ADMIN"] } },
    select: { id: true, name: true, role: true },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
}

export async function createUser(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "user:manage");
  assertCanWrite(actor);
  const input = parse(userCreateSchema, raw);
  if (!assignableRoles(actor.role).includes(input.role)) throw Forbidden(`You cannot create ${input.role.replace("_", " ").toLowerCase()} users.`);
  const passwordHash = await unusablePasswordHash(); // hash outside the transaction
  const user = await prisma.$transaction(async (tx) => {
    await ensureEmailFree(tx, input.email);
    const u = await tx.user.create({
      data: { ...input, passwordHash, status: "ACTIVE" },
      select,
    });
    await audit(tx, { actorId: actor.id, action: "user.created", entityType: "User", entityId: u.id, after: u, ipAddress: meta.ip });
    return u;
  });
  const mail = await sendSetupLink(user.id);
  return { user, mail };
}

export async function updateUser(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "user:manage");
  assertCanWrite(actor);
  const input = parse(userUpdateSchema, raw);
  const target = await prisma.user.findUnique({ where: { id }, select });
  if (!target) throw NotFound("User");
  if (target.id === actor.id && (input.role || input.status)) throw BadRequest("You cannot change your own role or status.");
  const manageable = assignableRoles(actor.role);
  if (!manageable.includes(target.role)) throw Forbidden("You cannot modify this user. Candidate and vendor accounts are managed from their profiles.");
  if (input.role && !manageable.includes(input.role)) throw Forbidden("You cannot assign that role.");
  if (target.role === "SUPER_ADMIN" && (input.role && input.role !== "SUPER_ADMIN" || input.status && input.status !== "ACTIVE")) {
    const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: id } } });
    if (!others) throw BadRequest("At least one active Super Admin must remain.");
  }
  if (input.role && input.role !== "PROJECT_MANAGER" && target.role === "PROJECT_MANAGER" && !["ADMIN", "SUPER_ADMIN"].includes(input.role)) {
    const managed = await prisma.projectManager.count({ where: { userId: id, project: { status: { notIn: ["ARCHIVED", "CANCELLED", "COMPLETED"] } } } });
    if (managed) throw BadRequest(`This user manages ${plural(managed, "open project")}. Reassign them first.`);
  }
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({ where: { id }, data: input, select });
    if (input.status === "INACTIVE" || input.role) await revokeAllSessions(tx, id);
    await audit(tx, { actorId: actor.id, action: "user.updated", entityType: "User", entityId: id, before: target, after: u, ipAddress: meta.ip });
    return u;
  });
  return updated;
}

export async function resendSetupLink(actor: Actor, id: string) {
  assertCan(actor, "user:manage");
  assertCanWrite(actor);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw NotFound("User");
  if (target.status === "INACTIVE") throw BadRequest("Activate the account before sending a setup link.");
  if (!["SUPER_ADMIN", "ADMIN"].includes(actor.role)) throw Forbidden();
  // Same rule as editing: an Admin may not send set-password links for Admin or Super Admin accounts.
  const staffRoles = ["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"];
  if (staffRoles.includes(target.role) && !assignableRoles(actor.role).includes(target.role)) throw Forbidden("You cannot send a setup link to this user.");
  const mail = await sendSetupLink(id);
  await audit(prisma, { actorId: actor.id, action: "user.setup_link_sent", entityType: "User", entityId: id });
  return mail;
}
