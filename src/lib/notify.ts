/**
 * Notifications: in-app + configurable email.
 *
 * Callers pass the exact recipients (owners of the record, project managers of
 * the project, admins…), so users only hear about records they are authorised
 * to see. Each user's preference per event decides in-app visibility and email.
 * Emails use an outbox: the notification row is written inside the business
 * transaction with emailStatus=PENDING, and the dispatcher sends it after
 * commit (BullMQ repeatable job / embedded worker), so a rolled-back change
 * never emails anyone and a mail outage never blocks business writes.
 */
import type { Role } from "@prisma/client";
import { prisma, type Db } from "./db";
import { logger } from "./logger";
import { appUrl, emailConfigured, sendMail } from "./mailer";

export interface EventDef {
  label: string;
  description: string;
  emailDefault: boolean;
}

/** Canonical event keys (Notification.type). Legacy keys are mapped below. */
export const NOTIFICATION_EVENTS = {
  "candidate.registered": { label: "Candidate registration", description: "A candidate or vendor registered and awaits approval", emailDefault: true },
  "account.status": { label: "Account status changes", description: "Your account was approved, restricted or deactivated", emailDefault: true },
  "assignment.created": { label: "Project assignment", description: "You (or your team) were assigned to a project", emailDefault: true },
  "assignment.updated": { label: "Assignment update", description: "An assignment's status changed", emailDefault: false },
  "work.approved": { label: "Work approved", description: "Work was approved or partially approved in QC", emailDefault: false },
  "work.rework_required": { label: "Rework required", description: "QC sent work back for rework", emailDefault: true },
  "work.rejected": { label: "Work rejected", description: "QC rejected work", emailDefault: true },
  "work.final_approved": { label: "Final approval", description: "Work was final approved and is eligible for payout", emailDefault: false },
  "payment.processing": { label: "Payment processing", description: "A payment to you was approved for payout", emailDefault: true },
  "payment.completed": { label: "Payment completed", description: "A payment was recorded", emailDefault: true },
  "import.completed": { label: "Bulk import completed", description: "A bulk assignment import or client report finished", emailDefault: false },
  "import.partial_failure": { label: "Partial import failure", description: "An import finished with failed rows", emailDefault: true },
  "mapping.required": { label: "Manual mapping required", description: "A client report contains external IDs that need mapping", emailDefault: true },
  "project.manager_assigned": { label: "Project manager assignment", description: "You were made a manager of a project", emailDefault: true },
} as const satisfies Record<string, EventDef>;
export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;

const LEGACY: Record<string, NotificationEvent> = {
  "candidate.pending": "candidate.registered",
  "candidate.added_by_vendor": "candidate.registered",
  "vendor.pending": "candidate.registered",
  "assignment.status": "assignment.updated",
  "project.vendor_assigned": "assignment.created",
  "import.finished": "import.completed",
  "report.finished": "import.completed",
  "work.approve": "work.approved",
  "work.partial_approve": "work.approved",
  "work.require_rework": "work.rework_required",
  "work.reject": "work.rejected",
  "work.final_approve": "work.final_approved",
  "work.paid": "payment.completed",
};

export function canonicalEvent(type: string): string {
  if (type in NOTIFICATION_EVENTS) return type;
  if (LEGACY[type]) return LEGACY[type];
  if (/^(candidate|vendor)\.(approve|reject|activate|deactivate|restrict|suspend)$/.test(type)) return "account.status";
  return type;
}

export async function notifyUsers(db: Db, userIds: (string | null | undefined)[], n: { type: string; title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  const event = canonicalEvent(n.type);
  const def = (NOTIFICATION_EVENTS as Record<string, EventDef>)[event];
  const [prefs, users] = await Promise.all([
    db.notificationPreference.findMany({ where: { userId: { in: ids }, event } }),
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } }),
  ]);
  const rows = ids.flatMap((userId) => {
    const p = prefs.find((x) => x.userId === userId);
    const inApp = p ? p.inApp : true;
    const email = (p ? p.email : def?.emailDefault ?? false) && users.find((u) => u.id === userId)?.status !== "INACTIVE";
    if (!inApp && !email) return [];
    return [{ userId, type: event, title: n.title.slice(0, 300), body: n.body?.slice(0, 2000), link: n.link, showInApp: inApp, emailStatus: email ? ("PENDING" as const) : ("SKIPPED" as const) }];
  });
  if (rows.length) await db.notification.createMany({ data: rows });
}

export async function notifyRoles(db: Db, roles: Role[], n: { type: string; title: string; body?: string; link?: string }) {
  const users = await db.user.findMany({ where: { role: { in: roles }, status: "ACTIVE" }, select: { id: true } });
  await notifyUsers(db, users.map((u) => u.id), n);
}

/** Admins plus the managers of one project. */
export async function notifyProjectStaff(db: Db, projectId: string, n: { type: string; title: string; body?: string; link?: string }) {
  const [admins, pms] = await Promise.all([
    db.user.findMany({ where: { role: { in: ["SUPER_ADMIN", "ADMIN"] }, status: "ACTIVE" }, select: { id: true } }),
    db.projectManager.findMany({ where: { projectId, user: { status: "ACTIVE" } }, select: { userId: true } }),
  ]);
  await notifyUsers(db, [...admins.map((a) => a.id), ...pms.map((p) => p.userId)], n);
}

const MAX_ATTEMPTS = 3;

/**
 * Sends queued notification emails. Safe to run concurrently (rows are claimed
 * with SKIP LOCKED) and repeatedly. Returns counts.
 */
export async function dispatchPendingEmails(limit = 100) {
  const claimed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Notification" WHERE "emailStatus" = 'PENDING' ORDER BY "createdAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
    if (!rows.length) return [];
    await tx.notification.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { emailStatus: "SENDING", emailClaimedAt: new Date(), emailAttempts: { increment: 1 } } });
    return tx.notification.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: { user: { select: { email: true, name: true } } } });
  });
  let sent = 0, failed = 0, skipped = 0;
  for (const n of claimed) {
    if (!emailConfigured()) {
      await prisma.notification.update({ where: { id: n.id }, data: { emailStatus: "SKIPPED", emailError: "SMTP not configured" } });
      skipped++;
      continue;
    }
    try {
      const link = n.link ? `${appUrl()}${n.link}` : appUrl();
      const r = await sendMail(n.user.email, `[TSB Portal] ${n.title}`, `Hello ${n.user.name},\n\n${n.title}\n${n.body ? `\n${n.body}\n` : ""}\nOpen: ${link}\n\nYou can change which emails you receive under My Profile → Notifications.`);
      if (!r.delivered) throw new Error("Mail transport did not accept the message");
      await prisma.notification.update({ where: { id: n.id }, data: { emailStatus: "SENT", emailedAt: new Date(), emailError: null } });
      sent++;
    } catch (e) {
      const retry = n.emailAttempts < MAX_ATTEMPTS;
      await prisma.notification.update({ where: { id: n.id }, data: { emailStatus: retry ? "PENDING" : "FAILED", emailError: (e as Error).message.slice(0, 300) } });
      failed++;
      logger.warn("notification email failed", { notificationId: n.id, attempt: n.emailAttempts, willRetry: retry, error: (e as Error).message });
    }
  }
  // Recover rows whose claim is older than 10 minutes (the dispatcher crashed mid-send).
  // Measured from the claim, not from creation, so a send in progress elsewhere is never reset.
  await prisma.notification.updateMany({ where: { emailStatus: "SENDING", OR: [{ emailClaimedAt: null }, { emailClaimedAt: { lt: new Date(Date.now() - 10 * 60_000) } }] }, data: { emailStatus: "PENDING" } });
  return { claimed: claimed.length, sent, failed, skipped };
}
