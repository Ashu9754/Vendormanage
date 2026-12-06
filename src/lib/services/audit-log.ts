import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import type { Actor } from "../rbac";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { assertCan, paged, paginate } from "./context";

const auditQuery = listQuery.extend({
  entityType: z.string().optional().transform((v) => v || undefined),
  entityId: z.string().optional().transform((v) => v || undefined),
});

export async function listAuditLogs(actor: Actor, raw: unknown) {
  assertCan(actor, "audit:read");
  const q = parse(auditQuery, raw);
  const and: Prisma.AuditLogWhereInput[] = [];
  if (q.entityType) and.push({ entityType: q.entityType });
  if (q.entityId) and.push({ entityId: q.entityId });
  if (q.q) and.push({ OR: [{ action: { contains: q.q, mode: "insensitive" } }, { actor: { name: { contains: q.q, mode: "insensitive" } } }] });
  const where = { AND: and };
  const [items, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { name: true, role: true } } },
      orderBy: { createdAt: "desc" },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.auditLog.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}
