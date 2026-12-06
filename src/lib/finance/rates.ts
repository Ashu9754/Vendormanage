/**
 * Rate Management engine.
 *
 * A rate card applies to a project and optionally narrows to a language, a work
 * type and/or a single assignment, for one recipient type (candidate, vendor,
 * client), from an effective date. Cards are immutable (DB trigger): changing a
 * rate creates a new card and closes the previous one the day before, so the
 * full history stays queryable and old work keeps the rate that applied to it.
 *
 * Resolution for a work item picks the most specific ACTIVE card whose
 * effective range covers the work date:
 *   assignment (8) > language (2) + work type (1) > project default (0);
 * ties go to the later effective date.
 */
import { Prisma, type RateCard, type RateUnit, type RecipientType, type WorkUnit } from "@prisma/client";
import { BadRequest, Conflict } from "../errors";
import { nextCode } from "../ids";
import type { Db, Tx } from "../db";

export const RATE_UNITS: RateUnit[] = ["PER_HOUR", "PER_APPROVED_HOUR", "PER_TASK", "PER_IMAGE", "PER_VIDEO", "PER_PAGE", "PER_PAIR_HOUR", "PER_APPROVED_UNIT", "FIXED_AMOUNT", "PERCENTAGE", "OTHER"];
export const HOUR_UNITS: RateUnit[] = ["PER_HOUR", "PER_APPROVED_HOUR", "PER_PAIR_HOUR"];
export const COUNT_UNITS: RateUnit[] = ["PER_TASK", "PER_IMAGE", "PER_VIDEO", "PER_PAGE", "PER_APPROVED_UNIT", "OTHER"];

export const UNIT_LABEL: Record<RateUnit, string> = {
  PER_HOUR: "per hour", PER_APPROVED_HOUR: "per approved hour", PER_TASK: "per task", PER_IMAGE: "per image", PER_VIDEO: "per video",
  PER_PAGE: "per page", PER_PAIR_HOUR: "per pair hour", PER_APPROVED_UNIT: "per approved unit", FIXED_AMOUNT: "fixed amount", PERCENTAGE: "percent", OTHER: "per unit",
};

/** Is this rate unit applicable to work measured in `workUnit`? */
export function unitCompatible(rate: RateUnit, workUnit: WorkUnit) {
  if (rate === "FIXED_AMOUNT" || rate === "PERCENTAGE") return true;
  return workUnit === "HOURS" ? HOUR_UNITS.includes(rate) : COUNT_UNITS.includes(rate);
}

export interface RateScope {
  projectId: string;
  languageId: string;
  workTypeId: string;
  assignmentId: string;
  workDate: Date;
}

const DAY = 86_400_000;
export const utcToday = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const dayBefore = (d: Date) => new Date(d.getTime() - DAY);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "open");

export class RateBook {
  private cards: RateCard[] = [];
  static async load(db: Db, projectIds: string[]) {
    const b = new RateBook();
    b.cards = await db.rateCard.findMany({ where: { projectId: { in: [...new Set(projectIds)] }, status: "ACTIVE" } });
    return b;
  }
  resolve(recipient: RecipientType, s: RateScope): RateCard | null {
    let best: RateCard | null = null;
    let bestScore = -1;
    for (const c of this.cards) {
      if (c.recipientType !== recipient || c.projectId !== s.projectId) continue;
      if (c.effectiveFrom > s.workDate || (c.effectiveTo && c.effectiveTo < s.workDate)) continue;
      if (c.assignmentId && c.assignmentId !== s.assignmentId) continue;
      if (c.languageId && c.languageId !== s.languageId) continue;
      if (c.workTypeId && c.workTypeId !== s.workTypeId) continue;
      const score = (c.assignmentId ? 8 : 0) + (c.languageId ? 2 : 0) + (c.workTypeId ? 1 : 0);
      if (score > bestScore || (score === bestScore && best && c.effectiveFrom > best.effectiveFrom)) {
        best = c;
        bestScore = score;
      }
    }
    return best;
  }
}

export interface NewRateCard {
  recipientType: RecipientType;
  unit: RateUnit;
  unitLabel?: string | null;
  amount: Prisma.Decimal | number | string;
  currency?: string;
  projectId: string;
  languageId?: string | null;
  workTypeId?: string | null;
  assignmentId?: string | null;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  source?: string;
  notes?: string | null;
}

/**
 * Creates a rate card. If an ACTIVE card for exactly the same scope is open on
 * the new start date and started earlier, it is closed the day before (history
 * kept). Any other overlap is refused — retire the conflicting card first.
 */
export async function createRateCard(tx: Tx, input: NewRateCard, actorId: string | null) {
  const amount = new Prisma.Decimal(input.amount);
  if (amount.isNegative()) throw BadRequest("Rate amount cannot be negative.");
  if (input.unit === "PERCENTAGE" && amount.gt(100)) throw BadRequest("A percentage rate cannot exceed 100.");
  if (input.unit === "PERCENTAGE" && input.recipientType === "CLIENT") throw BadRequest("Client rates cannot be a percentage (percentages are taken of the client amount).");
  if (input.unit === "OTHER" && !input.unitLabel?.trim()) throw BadRequest("Name the custom unit.", { unitLabel: ["Required for Other"] });
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) throw BadRequest("Effective-to must be on or after effective-from.");
  const scope = { projectId: input.projectId, recipientType: input.recipientType, languageId: input.languageId ?? null, workTypeId: input.workTypeId ?? null, assignmentId: input.assignmentId ?? null };
  // Serialise changes to the same scope.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${JSON.stringify(scope)}))`;
  const overlapping = await tx.rateCard.findMany({
    where: {
      ...scope, status: "ACTIVE",
      AND: [
        { OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.effectiveFrom } }] },
        ...(input.effectiveTo ? [{ effectiveFrom: { lte: input.effectiveTo } }] : []),
      ],
    },
    orderBy: { effectiveFrom: "asc" },
  });
  let replacesId: string | null = null;
  for (const o of overlapping) {
    if (o.effectiveFrom < input.effectiveFrom && (!input.effectiveTo || !o.effectiveTo || o.effectiveTo >= input.effectiveFrom)) {
      await tx.rateCard.update({ where: { id: o.id }, data: { effectiveTo: dayBefore(input.effectiveFrom) } });
      replacesId = o.id;
    } else {
      throw Conflict(`Rate ${o.code} (${iso(o.effectiveFrom)} → ${iso(o.effectiveTo)}) already covers this scope from that date. Retire it first, or choose a later effective date.`);
    }
  }
  return tx.rateCard.create({
    data: {
      code: await nextCode(tx, "rate"), ...scope, unit: input.unit, unitLabel: input.unitLabel?.trim() || null, amount,
      currency: input.currency ?? "INR", effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null,
      source: input.source ?? "manual", notes: input.notes ?? null, replacesId, createdById: actorId,
    },
  });
}

/** Keeps the project's default (unscoped) cards in step with the project form's three rates. */
export async function syncProjectDefaultRates(
  tx: Tx,
  p: { id: string; currency: string; startDate: Date | null; candidateRate: Prisma.Decimal | number; vendorRate: Prisma.Decimal | number; clientBillingRate: Prisma.Decimal | number },
  actorId: string | null,
  mode: "create" | "update",
) {
  const wanted: [RecipientType, Prisma.Decimal][] = [["CANDIDATE", new Prisma.Decimal(p.candidateRate)], ["VENDOR", new Prisma.Decimal(p.vendorRate)], ["CLIENT", new Prisma.Decimal(p.clientBillingRate)]];
  const changed: RecipientType[] = [];
  for (const [recipientType, amount] of wanted) {
    const open = await tx.rateCard.findFirst({ where: { projectId: p.id, recipientType, languageId: null, workTypeId: null, assignmentId: null, status: "ACTIVE", effectiveTo: null }, orderBy: { effectiveFrom: "desc" } });
    if (open && open.amount.equals(amount)) continue;
    let from = mode === "create" ? p.startDate ?? new Date("2000-01-01T00:00:00Z") : utcToday();
    if (open && open.effectiveFrom >= from) {
      // Same-day correction of a card that has not taken effect yet: retire it (kept in history) instead of closing it.
      await tx.rateCard.update({ where: { id: open.id }, data: { status: "RETIRED", retiredAt: new Date(), retiredById: actorId } });
      from = open.effectiveFrom;
    }
    await createRateCard(tx, { recipientType, unit: open?.unit ?? "PER_APPROVED_HOUR", unitLabel: open?.unitLabel, amount, currency: p.currency, projectId: p.id, effectiveFrom: from, source: "project_default", notes: "Project default rate" }, actorId);
    changed.push(recipientType);
  }
  return changed;
}

/** Turns an assignment's rate overrides into assignment-scoped cards (effective from the assignment date). */
export async function syncAssignmentRates(
  tx: Tx,
  a: { id: string; projectId: string; languageId: string; workTypeId: string; assignmentDate: Date; candidateRate: Prisma.Decimal | null; vendorRate: Prisma.Decimal | null; clientBillingRate: Prisma.Decimal | null },
  actorId: string | null,
) {
  const changed: RecipientType[] = [];
  const project = await tx.project.findUniqueOrThrow({ where: { id: a.projectId }, select: { currency: true } });
  for (const [recipientType, amount] of [["CANDIDATE", a.candidateRate], ["VENDOR", a.vendorRate], ["CLIENT", a.clientBillingRate]] as [RecipientType, Prisma.Decimal | null][]) {
    const open = await tx.rateCard.findFirst({ where: { assignmentId: a.id, recipientType, status: "ACTIVE", effectiveTo: null }, orderBy: { effectiveFrom: "desc" } });
    if (amount === null) {
      if (open) {
        await tx.rateCard.update({ where: { id: open.id }, data: { status: "RETIRED", retiredAt: new Date(), retiredById: actorId } });
        changed.push(recipientType);
      }
      continue;
    }
    if (open && open.amount.equals(amount)) continue;
    let from = open ? utcToday() : a.assignmentDate;
    if (open && open.effectiveFrom >= from) {
      await tx.rateCard.update({ where: { id: open.id }, data: { status: "RETIRED", retiredAt: new Date(), retiredById: actorId } });
      from = open.effectiveFrom;
    }
    await createRateCard(tx, { recipientType, unit: open?.unit ?? "PER_APPROVED_HOUR", amount, currency: project.currency, projectId: a.projectId, languageId: a.languageId, workTypeId: a.workTypeId, assignmentId: a.id, effectiveFrom: from, source: "assignment_override", notes: "Assignment rate override" }, actorId);
    changed.push(recipientType);
  }
  return changed;
}
