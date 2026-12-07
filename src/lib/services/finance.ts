/**
 * Finance: rates, payables (Payment Management), payment transactions,
 * adjustments and payment batches. Finance Team and Admins only.
 *
 * Money rules:
 *  - Prisma.Decimal everywhere; never JavaScript numbers for amounts.
 *  - Candidate and vendor money are separate payables, transactions and batches.
 *  - A payment can never exceed the payable's pending amount (service check under a row lock
 *    AND a database CHECK). Paying more requires an approved positive adjustment first.
 *  - Adjustments and batches need a second person to approve (maker-checker, DB-enforced).
 *  - Transactions are append-only; references are unique per method; idempotency keys make
 *    a double-submitted payment return the original instead of paying twice.
 */
import { Prisma, type AdjustmentType, type PayableStatus, type PaymentMethod, type RateUnit, type RecipientType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "../errors";
import { nextCode } from "../ids";
import { notifyUsers } from "../notify";
import { recalcWorkFinance, recomputePayable } from "../finance/engine";
import { createRateCard, RATE_UNITS, utcToday } from "../finance/rates";
import { can, type Actor, type Permission } from "../rbac";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { paged, paginate, type RequestMeta } from "./context";
import { plural } from "../format";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);
const money = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).replace(/[,\s₹]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) {
    ctx.addIssue({ code: "custom", message: "Enter an amount with up to 2 decimals" });
    return z.NEVER;
  }
  return D(s);
});
const rateAmount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = String(v).replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,4})?$/.test(s)) {
    ctx.addIssue({ code: "custom", message: "Enter a non-negative rate with up to 4 decimals" });
    return z.NEVER;
  }
  return D(s);
});
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").transform((v) => new Date(`${v}T00:00:00Z`));

export function assertFinance(actor: Actor, perm: Permission = "finance:view") {
  if (!can(actor.role, perm)) throw Forbidden("Only the Finance Team and Admins can access financial records.");
  if (perm !== "finance:view" && actor.status !== "ACTIVE") throw Forbidden("Your account is not active.");
}

// ═══════════════════════ Rates ═══════════════════════

const rateListSchema = listQuery.extend({
  projectId: z.string().optional().transform((v) => v || undefined),
  recipientType: z.enum(["CANDIDATE", "VENDOR", "CLIENT"]).optional().catch(undefined),
  status: z.enum(["ACTIVE", "RETIRED", "CURRENT"]).optional().catch(undefined),
});

export async function listRateCards(actor: Actor, raw: unknown) {
  assertFinance(actor);
  const q = parse(rateListSchema, { pageSize: 50, ...(raw as object) });
  const today = utcToday();
  const where: Prisma.RateCardWhereInput = {
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.recipientType ? { recipientType: q.recipientType } : {}),
    ...(q.status === "ACTIVE" || q.status === "RETIRED" ? { status: q.status } : {}),
    ...(q.status === "CURRENT" ? { status: "ACTIVE", effectiveFrom: { lte: today }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] } : {}),
    ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { notes: { contains: q.q, mode: "insensitive" } }, { assignment: { code: { contains: q.q, mode: "insensitive" } } }] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.rateCard.findMany({
      where,
      include: {
        project: { select: { id: true, code: true, name: true } }, language: { select: { name: true } }, workType: { select: { name: true } },
        assignment: { select: { code: true, candidate: { select: { code: true } } } }, createdBy: { select: { name: true } }, _count: { select: { lines: true } },
      },
      orderBy: [{ projectId: "asc" }, { recipientType: "asc" }, { effectiveFrom: "desc" }],
      ...paginate(q.page, q.pageSize),
    }),
    prisma.rateCard.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

const rateCreateSchema = z.object({
  recipientType: z.enum(["CANDIDATE", "VENDOR", "CLIENT"]),
  unit: z.enum(RATE_UNITS as [RateUnit, ...RateUnit[]]),
  unitLabel: z.string().trim().max(40).nullish(),
  amount: rateAmount,
  projectId: z.string().min(1, "Project is required"),
  languageId: z.string().nullish().transform((v) => v || null),
  workTypeId: z.string().nullish().transform((v) => v || null),
  assignmentId: z.string().nullish().transform((v) => v || null),
  effectiveFrom: dateStr,
  effectiveTo: dateStr.nullish(),
  notes: z.string().trim().max(500).nullish(),
});

/** Creates a rate card (closing the previous one for the same scope) and recalculates affected work. */
export async function createRate(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "rates:manage");
  const input = parse(rateCreateSchema, raw);
  const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { currency: true } });
  if (!project) throw BadRequest("Project not found.", { projectId: ["Not found"] });
  if (input.assignmentId) {
    const a = await prisma.candidateAssignment.findUnique({ where: { id: input.assignmentId } });
    if (!a || a.projectId !== input.projectId) throw BadRequest("The assignment must belong to the project.", { assignmentId: ["Invalid"] });
    input.languageId = a.languageId;
    input.workTypeId = a.workTypeId;
  }
  const card = await prisma.$transaction(async (tx) => {
    const c = await createRateCard(tx, { ...input, currency: project.currency, source: "manual" }, actor.id);
    await audit(tx, { actorId: actor.id, action: "rate.created", entityType: "RateCard", entityId: c.id, after: c, ipAddress: meta.ip });
    return c;
  });
  const recalculated = await recalcForRate(card, actor.id, `Rate ${card.code} created`);
  return { card, recalculated };
}

export async function retireRate(actor: Actor, id: string, meta: RequestMeta = {}) {
  assertFinance(actor, "rates:manage");
  const c = await prisma.rateCard.findUnique({ where: { id } });
  if (!c) throw NotFound("Rate card");
  if (c.status === "RETIRED") throw BadRequest("This rate card is already retired.");
  await prisma.$transaction(async (tx) => {
    await tx.rateCard.update({ where: { id }, data: { status: "RETIRED", retiredAt: new Date(), retiredById: actor.id } });
    await audit(tx, { actorId: actor.id, action: "rate.retired", entityType: "RateCard", entityId: id, before: c, ipAddress: meta.ip });
  });
  return { recalculated: await recalcForRate(c, actor.id, `Rate ${c.code} retired`) };
}

/** Recalculates work records the rate card can apply to (same project, matching scope, dated on/after it starts). */
async function recalcForRate(c: { projectId: string; languageId: string | null; workTypeId: string | null; assignmentId: string | null; effectiveFrom: Date }, actorId: string, reason: string) {
  const ids = await prisma.workRecord.findMany({
    where: {
      projectId: c.projectId, workDate: { gte: c.effectiveFrom },
      ...(c.languageId ? { languageId: c.languageId } : {}), ...(c.workTypeId ? { workTypeId: c.workTypeId } : {}), ...(c.assignmentId ? { assignmentId: c.assignmentId } : {}),
    },
    select: { id: true },
  });
  for (const w of ids) await prisma.$transaction((tx) => recalcWorkFinance(tx, w.id, { actorId, reason }));
  return ids.length;
}

// ═══════════════════════ Payables (Payment Management) ═══════════════════════

const generateSchema = z.object({
  projectId: z.string().min(1),
  recipientType: z.enum(["CANDIDATE", "VENDOR"]).optional(),
  periodEnd: dateStr.optional(),
});

/**
 * Collects eligible, rate-resolved payout lines (and approved unapplied adjustments)
 * into PENDING payables — one per recipient per project. Candidate and vendor
 * money always land in separate payables.
 */
export async function generatePayables(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "finance:manage");
  const input = parse(generateSchema, raw);
  const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true, code: true, currency: true } });
  if (!project) throw NotFound("Project");
  const recipients: RecipientType[] = input.recipientType ? [input.recipientType] : ["CANDIDATE", "VENDOR"];
  const touched = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"payables:" + project.id}))`;
      const lines = await tx.payoutLine.findMany({
        where: { projectId: project.id, recipientType: { in: recipients }, status: "CALCULATED", issue: null, amount: { gt: 0 }, ...(input.periodEnd ? { workDate: { lte: input.periodEnd } } : {}) },
        select: { id: true, recipientType: true, candidateId: true, vendorId: true, workDate: true },
      });
      const adjs = await tx.adjustment.findMany({ where: { projectId: project.id, recipientType: { in: recipients }, status: "APPROVED", payableId: null }, select: { id: true, recipientType: true, candidateId: true, vendorId: true } });
      const key = (r: RecipientType, c: string | null, v: string | null) => (r === "VENDOR" ? `V:${v}` : `C:${c}`);
      const groups = new Map<string, { recipientType: RecipientType; candidateId: string | null; vendorId: string | null; lineIds: string[]; adjIds: string[]; minDate?: Date; maxDate?: Date }>();
      for (const l of lines) {
        const k = key(l.recipientType, l.candidateId, l.vendorId);
        const g = groups.get(k) ?? { recipientType: l.recipientType, candidateId: l.recipientType === "VENDOR" ? null : l.candidateId, vendorId: l.recipientType === "VENDOR" ? l.vendorId : null, lineIds: [], adjIds: [] };
        g.lineIds.push(l.id);
        if (!g.minDate || l.workDate < g.minDate) g.minDate = l.workDate;
        if (!g.maxDate || l.workDate > g.maxDate) g.maxDate = l.workDate;
        groups.set(k, g);
      }
      for (const a of adjs) {
        const k = key(a.recipientType, a.candidateId, a.vendorId);
        const g = groups.get(k) ?? { recipientType: a.recipientType, candidateId: a.candidateId, vendorId: a.vendorId, lineIds: [], adjIds: [] };
        g.adjIds.push(a.id);
        groups.set(k, g);
      }
      const out: string[] = [];
      for (const g of groups.values()) {
        let payable = await tx.payable.findFirst({ where: { projectId: project.id, recipientType: g.recipientType, candidateId: g.candidateId, vendorId: g.vendorId, status: "PENDING" } });
        if (!payable)
          payable = await tx.payable.create({
            data: { code: await nextCode(tx, "payable"), recipientType: g.recipientType, candidateId: g.candidateId, vendorId: g.vendorId, projectId: project.id, currency: project.currency, periodStart: g.minDate ?? null, periodEnd: g.maxDate ?? null, createdById: actor.id },
          });
        else if (g.minDate || g.maxDate)
          await tx.payable.update({ where: { id: payable.id }, data: { periodStart: payable.periodStart && g.minDate && payable.periodStart < g.minDate ? payable.periodStart : g.minDate ?? payable.periodStart, periodEnd: payable.periodEnd && g.maxDate && payable.periodEnd > g.maxDate ? payable.periodEnd : g.maxDate ?? payable.periodEnd } });
        if (g.lineIds.length) await tx.payoutLine.updateMany({ where: { id: { in: g.lineIds }, status: "CALCULATED" }, data: { status: "INCLUDED", payableId: payable.id } });
        if (g.adjIds.length) await tx.adjustment.updateMany({ where: { id: { in: g.adjIds }, payableId: null }, data: { payableId: payable.id } });
        await recomputePayable(tx, payable.id, `Generated: ${plural(g.lineIds.length, "work line")}, ${plural(g.adjIds.length, "adjustment")}`, actor.id);
        out.push(payable.id);
      }
      await audit(tx, { actorId: actor.id, action: "finance.payables_generated", entityType: "Project", entityId: project.id, after: { payables: out.length, lines: lines.length, adjustments: adjs.length }, ipAddress: meta.ip });
      return out;
    },
    { timeout: 60_000 },
  );
  const issues = await prisma.payoutLine.count({ where: { projectId: project.id, status: "CALCULATED", issue: { not: null } } });
  return { payables: touched.length, linesMissingRates: issues };
}

const payableListSchema = listQuery.extend({
  status: z.enum(["PENDING", "APPROVED", "PROCESSING", "PARTIALLY_PAID", "PAID", "ON_HOLD", "ADJUSTED", "CANCELLED", "OPEN"]).optional().catch(undefined),
  recipientType: z.enum(["CANDIDATE", "VENDOR"]).optional().catch(undefined),
  projectId: z.string().optional().transform((v) => v || undefined),
  candidateId: z.string().optional().transform((v) => v || undefined),
  vendorId: z.string().optional().transform((v) => v || undefined),
});

const payableInclude = {
  candidate: { select: { id: true, code: true, fullName: true } },
  vendor: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, code: true, name: true } },
  approvedBy: { select: { name: true } },
  batchItems: { where: { status: "PLANNED" }, select: { batch: { select: { id: true, code: true, status: true } } } },
} satisfies Prisma.PayableInclude;

export function payableWhere(q: z.infer<typeof payableListSchema>): Prisma.PayableWhereInput {
  return {
    ...(q.status === "OPEN" ? { status: { in: ["APPROVED", "PROCESSING", "PARTIALLY_PAID", "ADJUSTED"] }, pendingAmount: { gt: 0 } } : q.status ? { status: q.status } : {}),
    ...(q.recipientType ? { recipientType: q.recipientType } : {}),
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.candidateId ? { candidateId: q.candidateId } : {}),
    ...(q.vendorId ? { vendorId: q.vendorId } : {}),
    ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { candidate: { code: { contains: q.q, mode: "insensitive" } } }, { candidate: { fullName: { contains: q.q, mode: "insensitive" } } }, { vendor: { name: { contains: q.q, mode: "insensitive" } } }, { vendor: { code: { contains: q.q, mode: "insensitive" } } }] } : {}),
  };
}

export async function listPayables(actor: Actor, raw: unknown) {
  assertFinance(actor);
  const q = parse(payableListSchema, raw);
  const where = payableWhere(q);
  const [items, total, sums] = await prisma.$transaction([
    prisma.payable.findMany({ where, include: payableInclude, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.payable.count({ where }),
    prisma.payable.aggregate({ where, _sum: { finalPayable: true, paidAmount: true, pendingAmount: true } }),
  ]);
  return { ...paged(items, total, q.page, q.pageSize), sums: { finalPayable: (sums._sum.finalPayable ?? ZERO).toString(), paid: (sums._sum.paidAmount ?? ZERO).toString(), pending: (sums._sum.pendingAmount ?? ZERO).toString() } };
}

export async function getPayable(actor: Actor, id: string) {
  assertFinance(actor);
  const p = await prisma.payable.findUnique({ where: { id }, include: { ...payableInclude, createdBy: { select: { name: true } } } });
  if (!p) throw NotFound("Payment");
  const [lines, transactions, adjustments, revisions, bank] = await Promise.all([
    prisma.payoutLine.findMany({
      where: { payableId: id, status: "INCLUDED" },
      include: { workRecord: { select: { id: true, code: true } }, rateCard: { select: { code: true, unit: true, unitLabel: true } } },
      orderBy: [{ workDate: "asc" }],
    }),
    prisma.paymentTransaction.findMany({ where: { payableId: id }, include: { createdBy: { select: { name: true } }, batch: { select: { id: true, code: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.adjustment.findMany({ where: { payableId: id }, include: { createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.payableRevision.findMany({ where: { payableId: id }, orderBy: { createdAt: "asc" } }),
    p.candidateId
      ? prisma.candidate.findUnique({ where: { id: p.candidateId }, select: { bankAccountNumber: true, bankIfsc: true, upiId: true, bankName: true } })
      : prisma.vendor.findUnique({ where: { id: p.vendorId! }, select: { bankAccountNumber: true, bankIfsc: true, bankName: true } }),
  ]);
  const langs = await prisma.language.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.languageId))] } } });
  const asg = await prisma.candidateAssignment.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.assignmentId))] } }, select: { id: true, code: true, candidate: { select: { code: true, fullName: true } } } });
  const mask = (s: string | null | undefined) => (s ? `••••${s.slice(-4)}` : null);
  return {
    ...p,
    payTo: { account: mask(bank?.bankAccountNumber), ifsc: bank?.bankIfsc ?? null, bankName: bank?.bankName ?? null, upi: bank && "upiId" in bank ? bank.upiId ?? null : null },
    lines: lines.map((l) => ({ ...l, language: langs.find((x) => x.id === l.languageId)?.name ?? "", assignment: asg.find((x) => x.id === l.assignmentId) ?? null })),
    transactions, adjustments, revisions,
  };
}
export type PayableDetail = Awaited<ReturnType<typeof getPayable>>;

/** The portal user of a payable's recipient (candidate or vendor), for notifications about their own money only. */
async function recipientUser(tx: Prisma.TransactionClient, p: { candidateId: string | null; vendorId: string | null }) {
  if (p.candidateId) return (await tx.candidate.findUnique({ where: { id: p.candidateId }, select: { userId: true } }))?.userId ?? null;
  if (p.vendorId) return (await tx.vendor.findUnique({ where: { id: p.vendorId }, select: { userId: true } }))?.userId ?? null;
  return null;
}

async function lockPayable(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Payable" WHERE id = ${id} FOR UPDATE`;
  const p = await tx.payable.findUnique({ where: { id } });
  if (!p) throw NotFound("Payment");
  return p;
}

const payableActionSchema = z.object({ action: z.enum(["approve", "hold", "release", "cancel"]), remarks: z.string().trim().max(1000).optional() });

export async function payableAction(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  const { action, remarks } = parse(payableActionSchema, raw);
  assertFinance(actor, action === "approve" ? "finance:approve" : "finance:manage");
  await prisma.$transaction(async (tx) => {
    const p = await lockPayable(tx, id);
    let data: Prisma.PayableUpdateInput;
    if (action === "approve") {
      if (!["PENDING", "ADJUSTED"].includes(p.status)) throw BadRequest(`A ${p.status.toLowerCase().replace("_", " ")} payment cannot be approved.`);
      if (p.finalPayable.lte(0)) throw BadRequest("Nothing is payable on this record (final payable is zero or negative).");
      data = { status: p.paidAmount.gt(0) ? "PARTIALLY_PAID" : "APPROVED", approvedBy: { connect: { id: actor.id } }, approvedAt: new Date() };
    } else if (action === "hold") {
      if (["PAID", "CANCELLED", "ON_HOLD"].includes(p.status)) throw BadRequest(`A ${p.status.toLowerCase()} payment cannot be put on hold.`);
      if (!remarks) throw BadRequest("Give a reason for the hold.", { remarks: ["Required"] });
      data = { status: "ON_HOLD", heldFromStatus: p.status };
    } else if (action === "release") {
      if (p.status !== "ON_HOLD") throw BadRequest("Only payments on hold can be released.");
      data = { status: p.heldFromStatus ?? "PENDING", heldFromStatus: null };
    } else {
      if (p.paidAmount.gt(0)) throw BadRequest("A payment with recorded transactions cannot be cancelled. Use an adjustment instead.");
      if (p.status === "CANCELLED") throw BadRequest("Already cancelled.");
      if (!remarks) throw BadRequest("Give a reason for cancelling.", { remarks: ["Required"] });
      const inBatch = await tx.paymentBatchItem.count({ where: { payableId: id, status: "PLANNED" } });
      if (inBatch) throw BadRequest("Remove this payment from its batch first.");
      // Lines and adjustments are released back so they can be regenerated onto a new payable.
      await tx.payoutLine.updateMany({ where: { payableId: id, status: "INCLUDED" }, data: { status: "CALCULATED", payableId: null } });
      await tx.adjustment.updateMany({ where: { payableId: id }, data: { payableId: null } });
      data = { status: "CANCELLED" };
    }
    if (remarks) data.remarks = remarks;
    const u = await tx.payable.update({ where: { id }, data });
    if (action === "cancel") await recomputePayable(tx, id, `Cancelled: ${remarks}`, actor.id);
    await tx.payableRevision.create({ data: { payableId: id, reason: `${action}${remarks ? `: ${remarks}` : ""}`, before: { status: p.status }, after: { status: u.status }, actorId: actor.id } });
    await audit(tx, { actorId: actor.id, action: `payable.${action}`, entityType: "Payable", entityId: id, before: { status: p.status }, after: { status: u.status, remarks }, ipAddress: meta.ip });
  });
  return getPayable(actor, id);
}

// ═══════════════════════ Payments (transactions) ═══════════════════════

const PAYABLE_PAYABLE: PayableStatus[] = ["APPROVED", "PROCESSING", "PARTIALLY_PAID", "ADJUSTED"];
const paymentSchema = z.object({
  amount: money,
  paymentDate: dateStr,
  method: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "OTHER"]),
  transactionReference: z.string().trim().max(120).nullish().transform((v) => v || null),
  idempotencyKey: z.string().trim().max(120).nullish().transform((v) => v || null),
  remarks: z.string().trim().max(1000).nullish(),
});

/** Records one (possibly partial) payment against an approved payable. */
export async function recordPayment(actor: Actor, payableId: string, raw: unknown, meta: RequestMeta = {}, ctx: { batchItemId?: string; batchId?: string } = {}) {
  assertFinance(actor, "finance:manage");
  const input = parse(paymentSchema, raw);
  if (input.amount.lte(0)) throw BadRequest("The amount must be greater than zero.", { amount: ["Must be positive"] });
  if (["BANK_TRANSFER", "UPI", "CHEQUE"].includes(input.method) && !input.transactionReference)
    throw BadRequest("A transaction reference is required for bank, UPI and cheque payments.", { transactionReference: ["Required"] });
  if (input.paymentDate > utcToday()) throw BadRequest("The payment date cannot be in the future.", { paymentDate: ["Future date"] });
  if (input.idempotencyKey) {
    const dup = await prisma.paymentTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (dup) {
      if (dup.payableId !== payableId || !dup.amount.equals(input.amount)) throw Conflict("This idempotency key was already used for a different payment.");
      return { transaction: dup, duplicate: true };
    }
  }
  try {
    const txn = await prisma.$transaction(async (tx) => {
      const p = await lockPayable(tx, payableId);
      if (!PAYABLE_PAYABLE.includes(p.status)) throw BadRequest(`Payments can only be recorded on approved payments (this one is ${p.status.toLowerCase().replace("_", " ")}).`);
      if (input.amount.gt(p.pendingAmount))
        throw BadRequest(`The amount ${input.amount.toFixed(2)} exceeds the pending amount ${p.pendingAmount.toFixed(2)}. Overpayment is not allowed; an approved positive adjustment is required first.`, { amount: ["Exceeds pending amount"] });
      const t = await tx.paymentTransaction.create({
        data: {
          code: await nextCode(tx, "txn"), payableId, recipientType: p.recipientType, candidateId: p.candidateId, vendorId: p.vendorId, projectId: p.projectId,
          amount: input.amount, paymentDate: input.paymentDate, method: input.method as PaymentMethod, transactionReference: input.transactionReference,
          idempotencyKey: input.idempotencyKey, batchId: ctx.batchId ?? null, remarks: input.remarks ?? null, createdById: actor.id,
        },
      });
      const after = await recomputePayable(tx, payableId, `Payment ${t.code} of ${t.amount.toFixed(2)}`, actor.id);
      await notifyUsers(tx, [await recipientUser(tx, p)], {
        type: "payment.completed",
        title: `Payment of ${p.currency} ${t.amount.toFixed(2)} recorded (${p.code})`,
        body: after.pendingAmount.gt(0) ? `Remaining: ${p.currency} ${after.pendingAmount.toFixed(2)}` : "Fully paid.",
        link: "/dashboard",
      });
      if (ctx.batchItemId) {
        await tx.paymentBatchItem.update({ where: { id: ctx.batchItemId }, data: { status: "PAID", transactionId: t.id } });
        await refreshBatch(tx, ctx.batchId!);
      }
      await audit(tx, { actorId: actor.id, action: "payment.recorded", entityType: "Payable", entityId: payableId, after: { txn: t.code, amount: t.amount.toString(), method: t.method, reference: t.transactionReference ? `••••${t.transactionReference.slice(-4)}` : null }, ipAddress: meta.ip });
      return t;
    });
    return { transaction: txn, duplicate: false };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String(e.meta?.target ?? "");
      if (target.includes("idempotencyKey")) {
        const dup = await prisma.paymentTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey! } });
        if (dup) return { transaction: dup, duplicate: true };
      }
      throw Conflict(`A ${input.method.replace("_", " ").toLowerCase()} payment with reference ${input.transactionReference} is already recorded. Duplicate transactions are not allowed.`, { transactionReference: ["Duplicate reference"] });
    }
    // Last line of defence: the DB CHECK rejects any payment that would overpay.
    if (/payable_no_overpayment/.test(String((e as Error)?.message))) throw BadRequest("This payment would exceed the pending amount.");
    throw e;
  }
}

const txnListSchema = listQuery.extend({
  recipientType: z.enum(["CANDIDATE", "VENDOR"]).optional().catch(undefined),
  projectId: z.string().optional().transform((v) => v || undefined),
  from: dateStr.optional().catch(undefined),
  to: dateStr.optional().catch(undefined),
});

export async function listTransactions(actor: Actor, raw: unknown) {
  assertFinance(actor);
  const q = parse(txnListSchema, raw);
  const where: Prisma.PaymentTransactionWhereInput = {
    ...(q.recipientType ? { recipientType: q.recipientType } : {}), ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.from || q.to ? { paymentDate: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { transactionReference: { contains: q.q, mode: "insensitive" } }, { payable: { code: { contains: q.q, mode: "insensitive" } } }] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.paymentTransaction.findMany({ where, include: { payable: { select: { id: true, code: true, candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true, name: true } }, project: { select: { code: true } } } }, createdBy: { select: { name: true } }, batch: { select: { code: true } } }, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.paymentTransaction.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

// ═══════════════════════ Adjustments ═══════════════════════

const ALWAYS_NEGATIVE: AdjustmentType[] = ["ADVANCE", "DEDUCTION", "REJECTED_WORK", "REFUND"];
const ALWAYS_POSITIVE: AdjustmentType[] = ["REWORK"];
const adjustmentSchema = z.object({
  type: z.enum(["REWORK", "REJECTED_WORK", "ADVANCE", "DEDUCTION", "CORRECTION", "REFUND", "OTHER"]),
  amount: money,
  direction: z.enum(["increase", "decrease"]).optional(),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(1000),
  adjustmentDate: dateStr,
  projectId: z.string().min(1),
  recipientType: z.enum(["CANDIDATE", "VENDOR"]),
  candidateId: z.string().nullish(),
  vendorId: z.string().nullish(),
  payableId: z.string().nullish(),
});

/** Creates an adjustment awaiting approval by a different finance user. */
export async function createAdjustment(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "finance:manage");
  const input = parse(adjustmentSchema, raw);
  if (input.amount.lte(0)) throw BadRequest("Enter the amount as a positive number; the type decides whether it adds or subtracts.", { amount: ["Must be positive"] });
  let sign = 1;
  if (ALWAYS_NEGATIVE.includes(input.type)) sign = -1;
  else if (!ALWAYS_POSITIVE.includes(input.type)) {
    if (!input.direction) throw BadRequest("Choose whether this adjustment increases or decreases the amount owed.", { direction: ["Required"] });
    sign = input.direction === "increase" ? 1 : -1;
  }
  const recipient = input.recipientType === "CANDIDATE" ? { candidateId: input.candidateId ?? null, vendorId: null } : { candidateId: null, vendorId: input.vendorId ?? null };
  if (!recipient.candidateId && !recipient.vendorId) throw BadRequest(`Choose the ${input.recipientType.toLowerCase()}.`);
  if (input.payableId) {
    const p = await prisma.payable.findUnique({ where: { id: input.payableId } });
    if (!p || p.projectId !== input.projectId || p.recipientType !== input.recipientType || p.candidateId !== recipient.candidateId || p.vendorId !== recipient.vendorId)
      throw BadRequest("The payment must belong to the same project and recipient.", { payableId: ["Mismatch"] });
    if (["PAID", "CANCELLED"].includes(p.status)) throw BadRequest(`${p.code} is ${p.status.toLowerCase()}; leave the payment empty to apply this to the next payable.`);
  }
  const adj = await prisma.$transaction(async (tx) => {
    const a = await tx.adjustment.create({
      data: { code: await nextCode(tx, "adjustment"), type: input.type, amount: input.amount.mul(sign), reason: input.reason, adjustmentDate: input.adjustmentDate, projectId: input.projectId, recipientType: input.recipientType, ...recipient, payableId: input.payableId ?? null, createdById: actor.id },
    });
    await audit(tx, { actorId: actor.id, action: "adjustment.created", entityType: "Adjustment", entityId: a.id, after: a, ipAddress: meta.ip });
    return a;
  });
  return adj;
}

const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(1000).optional(), payableId: z.string().nullish() });

/** Approves (applies) or rejects an adjustment. The approver must not be its creator. */
export async function decideAdjustment(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "finance:approve");
  const input = parse(decisionSchema, raw);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Adjustment" WHERE id = ${id} FOR UPDATE`;
    const a = await tx.adjustment.findUnique({ where: { id } });
    if (!a) throw NotFound("Adjustment");
    if (a.status !== "PENDING_APPROVAL") throw BadRequest(`This adjustment is already ${a.status.toLowerCase().replace("_", " ")}.`);
    if (a.createdById && a.createdById === actor.id) throw Forbidden("You cannot approve or reject an adjustment you created. Another finance user must review it.");
    if (input.decision === "reject") {
      if (!input.note) throw BadRequest("Give a reason for rejecting.", { note: ["Required"] });
      const u = await tx.adjustment.update({ where: { id }, data: { status: "REJECTED", approvedById: actor.id, approvedAt: new Date(), decisionNote: input.note } });
      await audit(tx, { actorId: actor.id, action: "adjustment.rejected", entityType: "Adjustment", entityId: id, after: { note: input.note }, ipAddress: meta.ip });
      return u;
    }
    // Apply to the chosen open payable, or the recipient's open PENDING payable, else leave for the next generation.
    let payableId = input.payableId ?? a.payableId;
    if (payableId) {
      const p = await tx.payable.findUnique({ where: { id: payableId } });
      if (!p || ["PAID", "CANCELLED"].includes(p.status)) payableId = null;
    }
    if (!payableId) {
      const open = await tx.payable.findFirst({ where: { projectId: a.projectId, recipientType: a.recipientType, candidateId: a.candidateId, vendorId: a.vendorId, status: { in: ["PENDING", "APPROVED", "PROCESSING", "PARTIALLY_PAID", "ADJUSTED", "ON_HOLD"] } }, orderBy: { createdAt: "desc" } });
      payableId = open?.id ?? null;
    }
    const u = await tx.adjustment.update({ where: { id }, data: { status: "APPROVED", approvedById: actor.id, approvedAt: new Date(), decisionNote: input.note ?? null, payableId } });
    if (payableId) {
      const before = await tx.payable.findUniqueOrThrow({ where: { id: payableId } });
      await recomputePayable(tx, payableId, `Adjustment ${a.code} (${a.type}) ${a.amount.toFixed(2)} applied`, actor.id);
      if (["APPROVED", "PROCESSING", "PARTIALLY_PAID"].includes(before.status)) {
        const after = await tx.payable.findUniqueOrThrow({ where: { id: payableId } });
        if (after.status !== "PAID") await tx.payable.update({ where: { id: payableId }, data: { status: "ADJUSTED" } });
      }
    }
    await audit(tx, { actorId: actor.id, action: "adjustment.approved", entityType: "Adjustment", entityId: id, after: { payableId, amount: a.amount.toString() }, ipAddress: meta.ip });
    return u;
  });
}

const adjListSchema = listQuery.extend({
  status: z.enum(["PENDING_APPROVAL", "APPROVED", "REJECTED"]).optional().catch(undefined),
  type: z.enum(["REWORK", "REJECTED_WORK", "ADVANCE", "DEDUCTION", "CORRECTION", "REFUND", "OTHER", "RECALCULATION"]).optional().catch(undefined),
  projectId: z.string().optional().transform((v) => v || undefined),
});

export async function listAdjustments(actor: Actor, raw: unknown) {
  assertFinance(actor);
  const q = parse(adjListSchema, raw);
  const where: Prisma.AdjustmentWhereInput = {
    ...(q.status ? { status: q.status } : {}), ...(q.type ? { type: q.type } : {}), ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { reason: { contains: q.q, mode: "insensitive" } }] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.adjustment.findMany({ where, include: { project: { select: { code: true } }, candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true, name: true } }, payable: { select: { id: true, code: true } }, workRecord: { select: { id: true, code: true } }, createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } }, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.adjustment.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

// ═══════════════════════ Batches ═══════════════════════

const batchCreateSchema = z.object({ name: z.string().trim().min(3).max(120), recipientType: z.enum(["CANDIDATE", "VENDOR"]), payableIds: z.array(z.string()).min(1, "Select at least one payment").max(2000) });

export async function createBatch(actor: Actor, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "finance:manage");
  const input = parse(batchCreateSchema, raw);
  const b = await prisma.$transaction(async (tx) => {
    const payables = await tx.payable.findMany({ where: { id: { in: input.payableIds } } });
    if (payables.length !== new Set(input.payableIds).size) throw BadRequest("Some selected payments were not found.");
    for (const p of payables) {
      if (p.recipientType !== input.recipientType) throw BadRequest(`${p.code} is a ${p.recipientType.toLowerCase()} payment. Candidate and vendor payments are batched separately.`);
      if (!["APPROVED", "PARTIALLY_PAID", "ADJUSTED"].includes(p.status)) throw BadRequest(`${p.code} is ${p.status.toLowerCase().replace("_", " ")}; only approved payments can be batched.`);
      if (p.pendingAmount.lte(0)) throw BadRequest(`${p.code} has nothing pending.`);
    }
    const total = payables.reduce((s, p) => s.add(p.pendingAmount), ZERO);
    const batch = await tx.paymentBatch.create({ data: { code: await nextCode(tx, "batch"), name: input.name, recipientType: input.recipientType, totalAmount: total, createdById: actor.id } });
    try {
      await tx.paymentBatchItem.createMany({ data: payables.map((p) => ({ batchId: batch.id, payableId: p.id, amount: p.pendingAmount })) });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw Conflict("One of the selected payments is already in another open batch.");
      throw e;
    }
    await audit(tx, { actorId: actor.id, action: "batch.created", entityType: "PaymentBatch", entityId: batch.id, after: { code: batch.code, items: payables.length, total: total.toString() }, ipAddress: meta.ip });
    return batch;
  });
  return getBatch(actor, b.id);
}

export async function getBatch(actor: Actor, id: string) {
  assertFinance(actor);
  const b = await prisma.paymentBatch.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true } }, approvedBy: { select: { name: true } },
      items: { include: { payable: { include: { candidate: { select: { code: true, fullName: true, bankAccountNumber: true, bankIfsc: true, upiId: true } }, vendor: { select: { code: true, name: true, bankAccountNumber: true, bankIfsc: true } }, project: { select: { code: true } } } } }, orderBy: { createdAt: "asc" } },
      transactions: { select: { id: true, code: true, amount: true, transactionReference: true, paymentDate: true, payableId: true } },
    },
  });
  if (!b) throw NotFound("Batch");
  const mask = (s: string | null | undefined) => (s ? `••••${s.slice(-4)}` : null);
  return {
    ...b,
    items: b.items.map((i) => {
      const r = i.payable.candidate ?? i.payable.vendor!;
      return {
        id: i.id, amount: i.amount, status: i.status, transactionId: i.transactionId,
        payable: { id: i.payable.id, code: i.payable.code, status: i.payable.status, pendingAmount: i.payable.pendingAmount, project: i.payable.project.code },
        recipient: { code: r.code, name: "fullName" in r ? r.fullName : r.name, account: mask(r.bankAccountNumber), ifsc: r.bankIfsc, upi: "upiId" in r ? r.upiId : null },
        transaction: b.transactions.find((t) => t.id === i.transactionId) ?? null,
      };
    }),
  };
}
export type BatchDetail = Awaited<ReturnType<typeof getBatch>>;

export async function listBatches(actor: Actor, raw: unknown) {
  assertFinance(actor);
  const q = parse(listQuery.extend({ status: z.enum(["DRAFT", "APPROVED", "COMPLETED", "CANCELLED"]).optional().catch(undefined) }), raw);
  const where: Prisma.PaymentBatchWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { name: { contains: q.q, mode: "insensitive" } }] } : {}) };
  const [items, total] = await prisma.$transaction([
    prisma.paymentBatch.findMany({ where, include: { createdBy: { select: { name: true } }, approvedBy: { select: { name: true } }, _count: { select: { items: { where: { status: { not: "REMOVED" } } } } } }, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.pageSize) }),
    prisma.paymentBatch.count({ where }),
  ]);
  return paged(items, total, q.page, q.pageSize);
}

async function refreshBatch(tx: Prisma.TransactionClient, batchId: string) {
  const items = await tx.paymentBatchItem.findMany({ where: { batchId, status: { not: "REMOVED" } } });
  const paid = await tx.paymentTransaction.aggregate({ where: { batchId }, _sum: { amount: true } });
  const total = items.reduce((s, i) => s.add(i.amount), ZERO);
  const allPaid = items.length > 0 && items.every((i) => i.status === "PAID");
  await tx.paymentBatch.update({ where: { id: batchId }, data: { totalAmount: total, paidAmount: paid._sum.amount ?? ZERO, ...(allPaid ? { status: "COMPLETED", completedAt: new Date() } : {}) } });
}

const batchActionSchema = z.object({ action: z.enum(["approve", "cancel", "remove_item"]), itemId: z.string().optional() });

export async function batchAction(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  const input = parse(batchActionSchema, raw);
  assertFinance(actor, input.action === "approve" ? "finance:approve" : "finance:manage");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PaymentBatch" WHERE id = ${id} FOR UPDATE`;
    const b = await tx.paymentBatch.findUnique({ where: { id }, include: { items: true } });
    if (!b) throw NotFound("Batch");
    if (input.action === "approve") {
      if (b.status !== "DRAFT") throw BadRequest("Only draft batches can be approved.");
      if (b.createdById === actor.id) throw Forbidden("You cannot approve a batch you created. Another finance user must approve it.");
      const live = b.items.filter((i) => i.status === "PLANNED");
      if (!live.length) throw BadRequest("The batch has no payments.");
      for (const i of live) {
        const p = await tx.payable.findUniqueOrThrow({ where: { id: i.payableId } });
        if (!["APPROVED", "PARTIALLY_PAID", "ADJUSTED"].includes(p.status) || p.pendingAmount.lt(i.amount))
          throw BadRequest(`${p.code} changed since the batch was created (now ${p.status.toLowerCase()}, pending ${p.pendingAmount}). Remove it and add it again.`);
        await tx.payable.update({ where: { id: p.id }, data: { status: "PROCESSING" } });
        await notifyUsers(tx, [await recipientUser(tx, p)], { type: "payment.processing", title: `Payment ${p.code} of ${p.currency} ${i.amount.toFixed(2)} is being processed`, link: "/dashboard" });
      }
      await tx.paymentBatch.update({ where: { id }, data: { status: "APPROVED", approvedById: actor.id, approvedAt: new Date() } });
    } else if (input.action === "remove_item") {
      if (b.status !== "DRAFT") throw BadRequest("Payments can only be removed from draft batches.");
      const it = b.items.find((i) => i.id === input.itemId && i.status === "PLANNED");
      if (!it) throw NotFound("Batch item");
      await tx.paymentBatchItem.update({ where: { id: it.id }, data: { status: "REMOVED" } });
      await refreshBatch(tx, id);
    } else {
      if (!["DRAFT", "APPROVED"].includes(b.status)) throw BadRequest(`A ${b.status.toLowerCase()} batch cannot be cancelled.`);
      if (b.items.some((i) => i.status === "PAID")) throw BadRequest("Payments were already recorded in this batch; it cannot be cancelled.");
      for (const i of b.items.filter((x) => x.status === "PLANNED")) {
        await tx.paymentBatchItem.update({ where: { id: i.id }, data: { status: "REMOVED" } });
        const p = await tx.payable.findUniqueOrThrow({ where: { id: i.payableId } });
        if (p.status === "PROCESSING") await tx.payable.update({ where: { id: p.id }, data: { status: p.paidAmount.gt(0) ? "PARTIALLY_PAID" : "APPROVED" } });
      }
      await tx.paymentBatch.update({ where: { id }, data: { status: "CANCELLED" } });
    }
    await audit(tx, { actorId: actor.id, action: `batch.${input.action}`, entityType: "PaymentBatch", entityId: id, after: { itemId: input.itemId }, ipAddress: meta.ip });
  });
  return getBatch(actor, id);
}

const batchPaySchema = z.object({
  paymentDate: dateStr,
  method: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "OTHER"]),
  items: z.array(z.object({ itemId: z.string(), transactionReference: z.string().trim().max(120).nullish() })).min(1).max(2000),
});

/** Records payments for approved batch items. Each item is its own transaction (one failure doesn't block the rest). */
export async function recordBatchPayments(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}) {
  assertFinance(actor, "finance:manage");
  const input = parse(batchPaySchema, raw);
  const b = await prisma.paymentBatch.findUnique({ where: { id }, include: { items: true } });
  if (!b) throw NotFound("Batch");
  if (b.status !== "APPROVED") throw BadRequest("Payments can only be recorded for approved batches.");
  const results: { itemId: string; ok: boolean; transaction?: string; error?: string }[] = [];
  for (const it of input.items) {
    const item = b.items.find((x) => x.id === it.itemId);
    if (!item || item.status !== "PLANNED") {
      results.push({ itemId: it.itemId, ok: false, error: "Not a payable item of this batch (already paid or removed)" });
      continue;
    }
    try {
      const r = await recordPayment(actor, item.payableId, { amount: item.amount.toString(), paymentDate: input.paymentDate.toISOString().slice(0, 10), method: input.method, transactionReference: it.transactionReference, idempotencyKey: `batch-item-${item.id}`, remarks: `Batch ${b.code}` }, meta, { batchItemId: item.id, batchId: b.id });
      results.push({ itemId: it.itemId, ok: true, transaction: r.transaction.code });
    } catch (e) {
      results.push({ itemId: it.itemId, ok: false, error: (e as Error).message });
    }
  }
  return { results, batch: await getBatch(actor, id) };
}

// ═══════════════════════ Dashboard ═══════════════════════

export async function financeDashboard(actor: Actor) {
  assertFinance(actor);
  const live: Prisma.PayableWhereInput = { status: { notIn: ["CANCELLED"] } };
  const [cand, vend, paid, held, unbilled, missing, batches, pendingAdj, adjByType, byProject, clientLines] = await Promise.all([
    prisma.payable.aggregate({ where: { ...live, recipientType: "CANDIDATE" }, _sum: { finalPayable: true, pendingAmount: true } }),
    prisma.payable.aggregate({ where: { ...live, recipientType: "VENDOR" }, _sum: { finalPayable: true, pendingAmount: true } }),
    prisma.paymentTransaction.aggregate({ _sum: { amount: true }, _count: { _all: true } }),
    prisma.payable.aggregate({ where: { status: "ON_HOLD" }, _sum: { pendingAmount: true }, _count: { _all: true } }),
    prisma.payoutLine.groupBy({ by: ["recipientType"], where: { status: "CALCULATED", issue: null, recipientType: { in: ["CANDIDATE", "VENDOR"] } }, _sum: { amount: true } }),
    prisma.payoutLine.count({ where: { status: "CALCULATED", issue: { not: null } } }),
    prisma.paymentBatch.groupBy({ by: ["status"], _count: { _all: true }, _sum: { totalAmount: true } }),
    prisma.adjustment.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.adjustment.groupBy({ by: ["type", "status"], _sum: { amount: true }, _count: { _all: true } }),
    prisma.payable.groupBy({ by: ["projectId", "recipientType"], where: live, _sum: { finalPayable: true, paidAmount: true, pendingAmount: true } }),
    prisma.payoutLine.groupBy({ by: ["projectId"], where: { recipientType: "CLIENT", status: { in: ["CALCULATED", "INCLUDED"] } }, _sum: { amount: true } }),
  ]);
  const projects = await prisma.project.findMany({ where: { id: { in: [...new Set([...byProject.map((p) => p.projectId), ...clientLines.map((c) => c.projectId)])] } }, select: { id: true, code: true, name: true } });
  const s = (d: Prisma.Decimal | null | undefined) => (d ?? ZERO).toString();
  return {
    candidatePayable: s(cand._sum.finalPayable), candidatePending: s(cand._sum.pendingAmount),
    vendorPayable: s(vend._sum.finalPayable), vendorPending: s(vend._sum.pendingAmount),
    totalPaid: s(paid._sum.amount), transactions: paid._count._all,
    pendingTotal: s((cand._sum.pendingAmount ?? ZERO).add(vend._sum.pendingAmount ?? ZERO)),
    onHold: s(held._sum.pendingAmount), onHoldCount: held._count._all,
    unbilled: Object.fromEntries(unbilled.map((u) => [u.recipientType, s(u._sum.amount)])),
    linesMissingRates: missing, pendingAdjustments: pendingAdj,
    batches: batches.map((b) => ({ status: b.status, count: b._count._all, total: s(b._sum.totalAmount) })),
    adjustments: adjByType.map((a) => ({ type: a.type, status: a.status, count: a._count._all, total: s(a._sum.amount) })),
    projects: projects.map((p) => {
      const g = (r: RecipientType) => byProject.find((x) => x.projectId === p.id && x.recipientType === r)?._sum;
      const c = g("CANDIDATE"), v = g("VENDOR");
      const billable = clientLines.find((x) => x.projectId === p.id)?._sum.amount ?? ZERO;
      const cost = (c?.finalPayable ?? ZERO).add(v?.finalPayable ?? ZERO);
      const row = { ...p, candidatePayable: s(c?.finalPayable), vendorPayable: s(v?.finalPayable), paid: s((c?.paidAmount ?? ZERO).add(v?.paidAmount ?? ZERO)), pending: s((c?.pendingAmount ?? ZERO).add(v?.pendingAmount ?? ZERO)), clientBillable: s(billable), margin: s(billable.sub(cost)) };
      // Client billing and margin are the Super Admin's only.
      return can(actor.role, "billing:view") ? row : { ...row, clientBillable: null, margin: null };
    }),
  };
}
