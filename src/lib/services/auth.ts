import type { User } from "@prisma/client";
import { prisma, type Db } from "../db";
import { audit } from "../audit";
import { dummyHash, hashPassword, hashToken, newToken, unusablePasswordHash, verifyPassword } from "../auth/crypto";
import { BadRequest, Conflict, Forbidden, Unauthorized } from "../errors";
import { nextCode } from "../ids";
import { appUrl, sendMail, type MailResult } from "../mailer";
import { notifyRoles } from "../notify";
import { rateLimit, resetRateLimit } from "../rate-limit";
import type { Actor } from "../rbac";
import { parse } from "../validation/parse";
import { changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema } from "../validation/user";
import { candidateRegisterSchema } from "../validation/candidate";
import { vendorRegisterSchema } from "../validation/vendor";
import type { RequestMeta } from "./context";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour
const SETUP_TTL_MS = 72 * 60 * 60 * 1000; // 3 days for new-account setup links

// ─────────────── Sessions ───────────────

export async function createSession(userId: string, meta: RequestMeta = {}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      ipAddress: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  return { token, expiresAt };
}

/** Resolves a session token to an Actor, or null if missing/expired/revoked/inactive. */
export async function getActorByToken(token: string | undefined | null): Promise<Actor | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: { include: { candidate: { select: { id: true } }, vendor: { select: { id: true } } } },
    },
  });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now || session.user.status === "INACTIVE") {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  // Sliding expiry: refresh at most once a day.
  if (now - session.lastSeenAt.getTime() > SESSION_REFRESH_MS) {
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(now + SESSION_TTL_MS) },
    });
  }
  const u = session.user;
  return {
    id: u.id,
    role: u.role,
    status: u.status,
    name: u.name,
    email: u.email,
    candidateId: u.candidate?.id ?? null,
    vendorId: u.vendor?.id ?? null,
  };
}

export async function destroySession(token: string | undefined | null) {
  if (!token) return;
  const s = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!s) return;
  await prisma.session.delete({ where: { id: s.id } });
  await audit(prisma, { actorId: s.userId, action: "auth.logout", entityType: "User", entityId: s.userId });
}

export async function revokeAllSessions(db: Db, userId: string, exceptTokenHash?: string) {
  await db.session.deleteMany({
    where: { userId, ...(exceptTokenHash ? { tokenHash: { not: exceptTokenHash } } : {}) },
  });
}

// ─────────────── Login ───────────────

export async function login(raw: unknown, meta: RequestMeta = {}) {
  const { email, password } = parse(loginSchema, raw);
  const limitKey = `login:${meta.ip ?? "?"}:${email}`;
  await rateLimit(limitKey, 10, 15 * 60 * 1000);
  // Per account across all addresses (a botnet must not get 10 guesses per IP), and per address
  // across all accounts (password spraying). Both are wider than the per-pair limit above.
  await rateLimit(`login-account:${email}`, 30, 15 * 60 * 1000);
  await rateLimit(`login-ip:${meta.ip ?? "?"}`, 50, 15 * 60 * 1000);

  const user = await prisma.user.findUnique({ where: { email } });
  // Always run bcrypt to avoid user-enumeration timing differences.
  const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash());
  if (!user || !ok) {
    await audit(prisma, { actorId: user?.id, action: "auth.login_failed", entityType: "User", entityId: user?.id, after: { email }, ipAddress: meta.ip });
    throw Unauthorized("Invalid email or password.");
  }
  if (user.status === "INACTIVE") throw Forbidden("Your account has been deactivated. Please contact TSB support.");

  await resetRateLimit(limitKey);
  await resetRateLimit(`login-account:${email}`); // not the per-IP key: one's own account must not clear it
  const session = await createSession(user.id, meta);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(prisma, { actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id, ipAddress: meta.ip });
  return { ...session, user: { id: user.id, role: user.role, status: user.status, name: user.name } };
}

// ─────────────── Password reset & account setup ───────────────

async function issueResetToken(db: Db, user: Pick<User, "id" | "email" | "name">, kind: "reset" | "setup"): Promise<MailResult> {
  const token = newToken();
  await db.passwordResetToken.create({
    data: {
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + (kind === "setup" ? SETUP_TTL_MS : RESET_TTL_MS)),
    },
  });
  const link = `${appUrl()}/reset-password?token=${token}${kind === "setup" ? "&setup=1" : ""}`;
  const subject = kind === "setup" ? "Set up your TSB Portal account" : "Reset your TSB Portal password";
  const text =
    kind === "setup"
      ? `Hello ${user.name},\n\nAn account has been created for you on the TSB Technologies portal.\nSet your password here (valid for 72 hours):\n${link}\n`
      : `Hello ${user.name},\n\nWe received a request to reset your password.\nReset it here (valid for 1 hour):\n${link}\n\nIf you did not request this, you can ignore this email.`;
  return sendMail(user.email, subject, text, link);
}

/** Sends an account-setup link for a newly created account. Call after the creating transaction commits. */
export async function sendSetupLink(userId: string): Promise<MailResult> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return issueResetToken(prisma, user, "setup");
}

/** Always resolves the same way whether or not the email exists (no account enumeration). */
export async function requestPasswordReset(raw: unknown, meta: RequestMeta = {}) {
  const { email } = parse(forgotPasswordSchema, raw);
  await rateLimit(`reset:${meta.ip ?? "?"}`, 5, 15 * 60 * 1000);
  // No mailbox gets flooded with reset emails, whichever addresses the requests come from.
  await rateLimit(`reset-account:${email}`, 3, 60 * 60 * 1000);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status === "INACTIVE") return { emailConfigured: !!process.env.SMTP_HOST };
  await issueResetToken(prisma, user, "reset");
  await audit(prisma, { actorId: user.id, action: "auth.password_reset_requested", entityType: "User", entityId: user.id, ipAddress: meta.ip });
  return { emailConfigured: !!process.env.SMTP_HOST };
}

export async function resetPassword(raw: unknown, meta: RequestMeta = {}) {
  const { token, password } = parse(resetPasswordSchema, raw);
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw BadRequest("This reset link is invalid or has expired. Please request a new one.");
  }
  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    // Mark used atomically so a token can only be consumed once.
    const used = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw BadRequest("This reset link has already been used.");
    await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
    await tx.passwordResetToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } });
    await revokeAllSessions(tx, record.userId);
    await audit(tx, { actorId: record.userId, action: "auth.password_reset", entityType: "User", entityId: record.userId, ipAddress: meta.ip });
  });
}

export async function changePassword(actor: Actor, raw: unknown, currentToken: string | undefined) {
  const { currentPassword, password } = parse(changePasswordSchema, raw);
  // A stolen session must not become an unlimited oracle for the current password.
  await rateLimit(`change-password:${actor.id}`, 10, 15 * 60 * 1000);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw BadRequest("Current password is incorrect.", { currentPassword: ["Current password is incorrect."] });
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { passwordHash: await hashPassword(password) } });
    // Sign out every other device.
    await revokeAllSessions(tx, actor.id, currentToken ? hashToken(currentToken) : undefined);
    await audit(tx, { actorId: actor.id, action: "auth.password_changed", entityType: "User", entityId: actor.id });
  });
}

// ─────────────── Self-registration ───────────────

async function ensureEmailFree(db: Db, email: string) {
  const u = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (u) throw Conflict("An account with this email already exists.", { email: ["This email is already registered."] });
}

async function validLanguageIds(db: Db, ids: string[]) {
  const found = await db.language.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw BadRequest("One or more languages are invalid.", { languageIds: ["Invalid language"] });
}

export async function registerCandidate(raw: unknown, meta: RequestMeta = {}) {
  await rateLimit(`register:${meta.ip ?? "?"}`, 10, 60 * 60 * 1000);
  const input = parse(candidateRegisterSchema, raw);
  const passwordHash = await hashPassword(input.password);

  const result = await prisma.$transaction(async (tx) => {
    await ensureEmailFree(tx, input.email);
    await validLanguageIds(tx, input.languageIds);
    if (input.vendorId) {
      const v = await tx.vendor.findFirst({ where: { id: input.vendorId, status: "ACTIVE", deletedAt: null } });
      if (!v) throw BadRequest("Selected vendor partner is not available.", { vendorId: ["Invalid vendor"] });
    }
    const user = await tx.user.create({
      data: { email: input.email, name: input.fullName, passwordHash, role: "CANDIDATE", status: "PENDING" },
    });
    const code = await nextCode(tx, "candidate");
    const { password: _pw, languageIds, ...profile } = input;
    void _pw;
    const candidate = await tx.candidate.create({
      data: {
        ...profile,
        code,
        userId: user.id,
        status: "PENDING_APPROVAL",
        languages: { create: languageIds.map((languageId) => ({ languageId })) },
      },
    });
    await audit(tx, { actorId: user.id, action: "candidate.registered", entityType: "Candidate", entityId: candidate.id, after: candidate, ipAddress: meta.ip });
    await notifyRoles(tx, ["SUPER_ADMIN", "ADMIN"], {
      type: "candidate.pending",
      title: `New candidate registration: ${candidate.fullName} (${code})`,
      body: "Awaiting approval.",
      link: `/candidates/${candidate.id}`,
    });
    return { user, candidate };
  });
  const session = await createSession(result.user.id, meta);
  return { ...session, code: result.candidate.code };
}

export async function registerVendor(raw: unknown, meta: RequestMeta = {}) {
  await rateLimit(`register:${meta.ip ?? "?"}`, 10, 60 * 60 * 1000);
  const input = parse(vendorRegisterSchema, raw);
  const passwordHash = await hashPassword(input.password);

  const result = await prisma.$transaction(async (tx) => {
    await ensureEmailFree(tx, input.email);
    const user = await tx.user.create({
      data: { email: input.email, name: input.contactPerson, passwordHash, role: "VENDOR", status: "PENDING" },
    });
    const code = await nextCode(tx, "vendor");
    const { password: _pw, ...profile } = input;
    void _pw;
    const vendor = await tx.vendor.create({ data: { ...profile, code, userId: user.id, status: "PENDING_APPROVAL" } });
    await audit(tx, { actorId: user.id, action: "vendor.registered", entityType: "Vendor", entityId: vendor.id, after: vendor, ipAddress: meta.ip });
    await notifyRoles(tx, ["SUPER_ADMIN", "ADMIN"], {
      type: "vendor.pending",
      title: `New vendor registration: ${vendor.name} (${code})`,
      body: "Awaiting approval.",
      link: `/vendors/${vendor.id}`,
    });
    return { user, vendor };
  });
  const session = await createSession(result.user.id, meta);
  return { ...session, code: result.vendor.code };
}

export { unusablePasswordHash, ensureEmailFree, validLanguageIds };
