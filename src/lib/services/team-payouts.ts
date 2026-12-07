/**
 * Vendor team payouts.
 *
 * TSB pays a vendor for the work its candidates do (vendor rate × approved work, through
 * Finance). What the vendor pays each of its candidates is the vendor's business alone:
 *
 *   • the vendor sets a team rate per assignment (money per approved hour / unit),
 *   • the engine caches teamRate × eligible quantity on every work record (`teamPayout`),
 *   • the vendor records the payments it makes (TeamPayment).
 *
 * Only the vendor and the candidate concerned can see these figures. TSB roles, the Super
 * Admin included, have no read or write access here.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { recalcWorkFinance } from "../finance/engine";
import { notifyUsers } from "../notify";
import type { Actor } from "../rbac";
import { parse } from "../validation/parse";
import { assertCanWrite, type RequestMeta } from "./context";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const s = (d: Prisma.Decimal | null | undefined) => (d ?? D(0)).toFixed(2);

function vendorOf(actor: Actor): string {
  if (actor.role !== "VENDOR" || !actor.vendorId) throw Forbidden("Only a vendor partner can manage team payouts.");
  return actor.vendorId;
}

/** The vendor that pays this candidate, or null when TSB pays them directly. */
export async function teamVendorOf(candidateId: string | null): Promise<string | null> {
  if (!candidateId) return null;
  return (await prisma.candidate.findUnique({ where: { id: candidateId }, select: { vendorId: true } }))?.vendorId ?? null;
}

async function ledger(vendorId: string, candidateId?: string) {
  const team = candidateId ? { vendorId, candidateId } : { vendorId };
  const [earned, paid] = await Promise.all([
    prisma.workRecord.groupBy({ by: ["candidateId"], where: team, _sum: { teamPayout: true, eligibleQty: true } }),
    prisma.teamPayment.groupBy({ by: ["candidateId"], where: { ...team, voidedAt: null }, _sum: { amount: true } }),
  ]);
  const by = new Map<string, { earned: Prisma.Decimal; paid: Prisma.Decimal; approvedQty: Prisma.Decimal }>();
  const row = (id: string) => by.get(id) ?? by.set(id, { earned: D(0), paid: D(0), approvedQty: D(0) }).get(id)!;
  for (const e of earned) Object.assign(row(e.candidateId), { earned: e._sum.teamPayout ?? D(0), approvedQty: e._sum.eligibleQty ?? D(0) });
  for (const p of paid) row(p.candidateId).paid = p._sum.amount ?? D(0);
  return by;
}

const assignmentSelect = {
  id: true, code: true, status: true, teamRate: true, teamRateUpdatedAt: true,
  project: { select: { id: true, code: true, name: true, currency: true } },
  candidate: { select: { id: true, code: true, fullName: true } },
  language: { select: { name: true } },
  workType: { select: { name: true } },
} satisfies Prisma.CandidateAssignmentSelect;
type AssignmentRow = Prisma.CandidateAssignmentGetPayload<{ select: typeof assignmentSelect }>;
const assignmentDTO = (a: AssignmentRow) => ({ ...a, teamRate: a.teamRate?.toFixed(2) ?? null });

const paymentSelect = {
  id: true, amount: true, currency: true, paidOn: true, method: true, reference: true, note: true, createdAt: true, voidedAt: true, voidReason: true,
  candidate: { select: { id: true, code: true, fullName: true } },
} satisfies Prisma.TeamPaymentSelect;
type PaymentRow = Prisma.TeamPaymentGetPayload<{ select: typeof paymentSelect }>;
const paymentDTO = (p: PaymentRow) => ({ ...p, amount: p.amount.toFixed(2) });

/** Everything the vendor's Team Payouts screen needs. */
export async function vendorTeamPayouts(actor: Actor) {
  const vendorId = vendorOf(actor);
  const [members, assignments, payments, totals] = await Promise.all([
    prisma.candidate.findMany({ where: { vendorId, deletedAt: null }, select: { id: true, code: true, fullName: true, status: true, upiId: true, bankAccountNumber: true }, orderBy: { fullName: "asc" } }),
    prisma.candidateAssignment.findMany({
      where: { vendorId, candidate: { vendorId }, status: { not: "REMOVED" } },
      select: assignmentSelect,
      orderBy: [{ candidate: { fullName: "asc" } }, { createdAt: "desc" }],
    }),
    prisma.teamPayment.findMany({ where: { vendorId }, select: paymentSelect, orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }], take: 100 }),
    ledger(vendorId),
  ]);
  const team = members.map((m) => {
    const t = totals.get(m.id);
    const earned = t?.earned ?? D(0), paid = t?.paid ?? D(0);
    return {
      id: m.id, code: m.code, fullName: m.fullName, status: m.status, paymentOnFile: !!(m.upiId || m.bankAccountNumber),
      approvedQty: s(t?.approvedQty), earned: s(earned), paid: s(paid), pending: s(earned.sub(paid)),
      ratesMissing: assignments.some((a) => a.candidate.id === m.id && a.teamRate === null),
    };
  });
  const sum = (k: "earned" | "paid" | "pending") => team.reduce((a, r) => a.add(r[k]), D(0)).toFixed(2);
  return { team, assignments: assignments.map(assignmentDTO), payments: payments.map(paymentDTO), totals: { earned: sum("earned"), paid: sum("paid"), pending: sum("pending") } };
}

/** A vendor candidate's view of what their vendor owes and has paid them. */
export async function myTeamEarnings(actor: Actor) {
  if (actor.role !== "CANDIDATE" || !actor.candidateId) throw Forbidden();
  const candidateId = actor.candidateId;
  const c = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { vendorId: true, vendor: { select: { name: true, code: true, mobile: true, email: true } } } });
  if (!c?.vendorId || !c.vendor) return { vendor: null };
  const vendorId = c.vendorId;
  const [assignments, payments, totals] = await Promise.all([
    prisma.candidateAssignment.findMany({ where: { candidateId, vendorId, status: { not: "REMOVED" }, project: { status: { not: "DRAFT" } } }, select: assignmentSelect, orderBy: { createdAt: "desc" } }),
    prisma.teamPayment.findMany({ where: { candidateId, vendorId, voidedAt: null }, select: paymentSelect, orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }], take: 100 }),
    ledger(vendorId, candidateId),
  ]);
  const t = totals.get(candidateId);
  const earned = t?.earned ?? D(0), paid = t?.paid ?? D(0);
  return {
    vendor: c.vendor,
    assignments: assignments.map(assignmentDTO),
    payments: payments.map(paymentDTO),
    totals: { approvedQty: s(t?.approvedQty), earned: s(earned), paid: s(paid), pending: s(earned.sub(paid)) },
  };
}

const money = z.coerce.number({ message: "Enter an amount" }).finite().min(0, "Cannot be negative").max(10_000_000, "Too large");

const rateSchema = z.object({ teamRate: z.union([z.literal("").transform(() => null), z.null(), money]) });

/** Sets (or clears) what the vendor pays its candidate on one assignment, and recalculates that work. */
export async function setTeamRate(actor: Actor, assignmentId: string, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const vendorId = vendorOf(actor);
  const { teamRate } = parse(rateSchema, raw);
  const a = await prisma.candidateAssignment.findFirst({ where: { id: assignmentId, vendorId, candidate: { vendorId } }, select: { id: true, code: true, teamRate: true } });
  if (!a) throw NotFound("Assignment");
  const next = teamRate === null ? null : D(teamRate).toDecimalPlaces(2);
  if ((a.teamRate === null && next === null) || (a.teamRate && next && a.teamRate.equals(next))) return { ok: true, recalculated: 0 };
  const work = await prisma.workRecord.findMany({ where: { assignmentId }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    await tx.candidateAssignment.update({ where: { id: assignmentId }, data: { teamRate: next, teamRateUpdatedAt: new Date() } });
    for (const w of work) await recalcWorkFinance(tx, w.id, { actorId: actor.id, reason: `Team rate changed on ${a.code}` });
    await audit(tx, { actorId: actor.id, action: "team.rate_set", entityType: "CandidateAssignment", entityId: assignmentId, before: { teamRate: a.teamRate?.toFixed(2) ?? null }, after: { teamRate: next?.toFixed(2) ?? null }, ipAddress: meta.ip });
  });
  return { ok: true, recalculated: work.length };
}

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
  .transform((v) => new Date(`${v}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() + 86_400_000, "Date cannot be in the future");
const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);

const paymentSchema = z.object({
  candidateId: z.string().min(1, "Choose a team member"),
  amount: money.refine((n) => n > 0, "Enter an amount above zero"),
  paidOn: day,
  method: opt(40),
  reference: opt(80),
  note: opt(300),
});

/** Records a payment the vendor made to one of its candidates. */
export async function recordTeamPayment(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const vendorId = vendorOf(actor);
  const input = parse(paymentSchema, raw);
  const member = await prisma.candidate.findFirst({ where: { id: input.candidateId, vendorId, deletedAt: null }, select: { id: true, fullName: true, userId: true } });
  if (!member) throw BadRequest("Choose a member of your team.", { candidateId: ["Not in your team"] });
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true } });
  const amount = D(input.amount).toDecimalPlaces(2);
  return prisma.$transaction(async (tx) => {
    const p = await tx.teamPayment.create({
      data: { vendorId, candidateId: member.id, amount, paidOn: input.paidOn, method: input.method, reference: input.reference, note: input.note, createdById: actor.id },
      select: paymentSelect,
    });
    await audit(tx, { actorId: actor.id, action: "team.payment_recorded", entityType: "TeamPayment", entityId: p.id, after: { candidateId: member.id, amount: amount.toFixed(2), paidOn: input.paidOn }, ipAddress: meta.ip });
    await notifyUsers(tx, [member.userId], { type: "payment.completed", title: `${vendor.name} recorded a payment of ₹${amount.toFixed(2)}`, body: input.reference ? `Reference: ${input.reference}` : undefined, link: "/earnings" });
    return paymentDTO(p);
  });
}

const voidSchema = z.object({ reason: z.string().trim().min(3, "Say why this entry is wrong").max(200) });

/** Voids a mistaken payment entry (kept for history). */
export async function voidTeamPayment(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertCanWrite(actor);
  const vendorId = vendorOf(actor);
  const { reason } = parse(voidSchema, raw);
  const p = await prisma.teamPayment.findFirst({ where: { id, vendorId } });
  if (!p) throw NotFound("Payment");
  if (p.voidedAt) throw BadRequest("This payment entry is already voided.");
  await prisma.$transaction(async (tx) => {
    await tx.teamPayment.update({ where: { id }, data: { voidedAt: new Date(), voidReason: reason } });
    await audit(tx, { actorId: actor.id, action: "team.payment_voided", entityType: "TeamPayment", entityId: id, before: { amount: p.amount.toFixed(2) }, after: { voidReason: reason }, ipAddress: meta.ip });
  });
  return { ok: true };
}
