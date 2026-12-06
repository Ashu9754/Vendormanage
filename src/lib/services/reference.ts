import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, NotFound } from "../errors";
import type { Actor } from "../rbac";
import { parse } from "../validation/parse";
import { referenceSchema } from "../validation/user";
import { assertCan, assertCanWrite, isInternal, type RequestMeta } from "./context";

export async function referenceData() {
  const [clients, platforms, languages, workTypes] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: "asc" } }),
    prisma.platform.findMany({ orderBy: { name: "asc" } }),
    prisma.language.findMany({ orderBy: { name: "asc" } }),
    prisma.workType.findMany({ orderBy: { name: "asc" } }),
  ]);
  return { clients, platforms, languages, workTypes };
}

/**
 * Reference data over the API. Staff see everything; vendors and candidates only the public lists
 * (languages, work types): TSB's client list and client contacts are not theirs to see.
 */
export async function referenceDataFor(actor: Actor) {
  if (isInternal(actor)) return referenceData();
  const [languages, workTypes] = await Promise.all([
    prisma.language.findMany({ orderBy: { name: "asc" } }),
    prisma.workType.findMany({ orderBy: { name: "asc" } }),
  ]);
  return { languages, workTypes };
}

export async function createReference(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCan(actor, "reference:manage");
  assertCanWrite(actor);
  const d = parse(referenceSchema, raw);
  let row: { id: string };
  switch (d.kind) {
    case "client":
      row = await prisma.client.create({ data: { name: d.name, contactName: d.contactName || null, contactEmail: d.contactEmail || null } });
      break;
    case "platform":
      row = await prisma.platform.create({ data: { name: d.name, website: d.website || null } });
      break;
    case "language": {
      const code = (d.code || d.name.slice(0, 3)).toLowerCase();
      row = await prisma.language.create({ data: { name: d.name, code } });
      break;
    }
    case "workType":
      row = await prisma.workType.create({ data: { name: d.name } });
      break;
  }
  await audit(prisma, { actorId: actor.id, action: `${d.kind}.created`, entityType: d.kind, entityId: row.id, after: d, ipAddress: meta.ip });
  return row;
}

export async function toggleReference(actor: Actor, kind: string, id: string, isActive: boolean, meta: RequestMeta = {}) {
  assertCan(actor, "reference:manage");
  assertCanWrite(actor);
  if (kind !== "client" && kind !== "platform") throw BadRequest("Only clients and platforms can be activated/deactivated.");
  const exists =
    kind === "client" ? await prisma.client.findUnique({ where: { id } }) : await prisma.platform.findUnique({ where: { id } });
  if (!exists) throw NotFound(kind);
  if (kind === "client") await prisma.client.update({ where: { id }, data: { isActive } });
  else await prisma.platform.update({ where: { id }, data: { isActive } });
  await audit(prisma, { actorId: actor.id, action: `${kind}.${isActive ? "activated" : "deactivated"}`, entityType: kind, entityId: id, ipAddress: meta.ip });
}
