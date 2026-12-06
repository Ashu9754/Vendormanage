import { prisma } from "../db";
import type { Actor } from "../rbac";
import { z } from "zod";
import { NOTIFICATION_EVENTS, type EventDef } from "../notify";
import { parse } from "../validation/parse";

export async function listNotifications(actor: Actor, take = 20) {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: actor.id, showInApp: true }, orderBy: { createdAt: "desc" }, take }),
    prisma.notification.count({ where: { userId: actor.id, readAt: null, showInApp: true } }),
  ]);
  return { items, unread };
}

export async function markNotificationsRead(actor: Actor, ids?: string[]) {
  const r = await prisma.notification.updateMany({
    where: { userId: actor.id, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  return r.count;
}

export async function getPreferences(actor: Actor) {
  const prefs = await prisma.notificationPreference.findMany({ where: { userId: actor.id } });
  return Object.entries(NOTIFICATION_EVENTS as Record<string, EventDef>).map(([event, def]) => {
    const p = prefs.find((x) => x.event === event);
    return { event, label: def.label, description: def.description, inApp: p ? p.inApp : true, email: p ? p.email : def.emailDefault };
  });
}

const prefSchema = z.object({ preferences: z.array(z.object({ event: z.string(), inApp: z.boolean(), email: z.boolean() })).max(50) });

export async function setPreferences(actor: Actor, raw: unknown) {
  const { preferences } = parse(prefSchema, raw);
  const valid = preferences.filter((p) => p.event in NOTIFICATION_EVENTS);
  await prisma.$transaction(valid.map((p) => prisma.notificationPreference.upsert({ where: { userId_event: { userId: actor.id, event: p.event } }, create: { userId: actor.id, ...p }, update: { inApp: p.inApp, email: p.email } })));
  return getPreferences(actor);
}
