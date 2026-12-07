import { Prisma, type WorkStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { BadRequest, Forbidden, NotFound } from "../errors";
import { notifyUsers } from "../notify";
import { can, type Actor } from "../rbac";
import { listQuery } from "../validation/common";
import { parse } from "../validation/parse";
import { QTY_FIELDS } from "../work/core";
import { recalcWorkFinance } from "../finance/engine";
import { QC_TRANSITIONS, WORK_STATUSES } from "../work/statuses";
import { assertCanWrite, paged, paginate } from "./context";

const D = (n: number | string | Prisma.Decimal) => new Prisma.Decimal(n);

// ─────────────── Scope & visibility ───────────────

export function workScope(actor: Actor): Prisma.WorkRecordWhereInput {
  if (can(actor.role, "work:read_all")) return {};
  switch (actor.role) {
    case "PROJECT_MANAGER":
      return { project: { managers: { some: { userId: actor.id } } } };
    case "VENDOR":
      return { vendorId: actor.vendorId ?? "__none__" };
    case "CANDIDATE":
      return { candidateId: actor.candidateId ?? "__none__" };
    default:
      return { id: "__none__" };
  }
}

function money(actor: Actor) {
  // Client money (billable amount, client amount) is the Super Admin's only.
  // `team`: vendors and candidates see the candidate's earning as candidatePayout (TSB-paid) +
  // teamPayout (vendor-paid; zero on direct work). TSB roles see only TSB's candidatePayout,
  // which is zero on vendor work — the vendor's team rate is none of TSB's business.
  return { candidate: true, vendor: actor.role !== "CANDIDATE", client: can(actor.role, "billing:view"), team: actor.role === "VENDOR" || actor.role === "CANDIDATE" };
}

const listInclude = {
  project: { select: { id: true, code: true, name: true, currency: true } },
  candidate: { select: { id: true, code: true, fullName: true } },
  vendor: { select: { id: true, code: true, name: true } },
  language: { select: { id: true, name: true } },
  workType: { select: { id: true, name: true } },
  assignment: { select: { id: true, code: true, externalCandidateId: true } },
} satisfies Prisma.WorkRecordInclude;
type ListRow = Prisma.WorkRecordGetPayload<{ include: typeof listInclude }>;

export function toWorkDTO(w: ListRow, actor: Actor) {
  const m = money(actor);
  return {
    id: w.id, code: w.code, status: w.status, unit: w.unit, workDate: w.workDate, taskRef: w.taskRef,
    project: w.project, candidate: w.candidate, vendor: w.vendor, language: w.language, workType: w.workType, assignment: w.assignment,
    submittedQty: w.submittedQty.toString(), approvedQty: w.approvedQty.toString(), rejectedQty: w.rejectedQty.toString(),
    reworkQty: w.reworkQty.toString(), finalApprovedQty: w.finalApprovedQty.toString(), eligibleQty: w.eligibleQty.toString(),
    qcRemarks: w.qcRemarks, approvalDate: w.approvalDate,
    candidatePayout: m.team ? w.candidatePayout.add(w.teamPayout).toString() : w.vendorId ? null : w.candidatePayout.toString(),
    vendorPayout: m.vendor ? w.vendorPayout.toString() : null,
    clientBillable: m.client ? w.clientBillable.toString() : null,
    clientAmount: m.client ? w.clientAmount?.toString() ?? null : null,
    updatedAt: w.updatedAt,
  };
}
export type WorkDTO = ReturnType<typeof toWorkDTO>;

// ─────────────── Filters ───────────────

const optStr = z.string().trim().max(100).optional().transform((v) => v || undefined);
const optDate = z.string().trim().optional().transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : undefined));
export const workFilterSchema = listQuery.extend({
  projectId: optStr,
  candidateId: optStr,
  vendorId: optStr,
  languageId: optStr,
  workTypeId: optStr,
  status: z.enum(WORK_STATUSES as [WorkStatus, ...WorkStatus[]]).optional().catch(undefined),
  from: optDate,
  to: optDate,
});
export type WorkFilters = z.infer<typeof workFilterSchema>;

function filterWhere(actor: Actor, f: WorkFilters): Prisma.WorkRecordWhereInput {
  const and: Prisma.WorkRecordWhereInput[] = [workScope(actor)];
  if (f.projectId) and.push({ projectId: f.projectId });
  if (f.candidateId) and.push({ OR: [{ candidateId: f.candidateId }, { candidate: { code: f.candidateId } }] });
  if (f.vendorId) and.push({ vendorId: f.vendorId });
  if (f.languageId) and.push({ languageId: f.languageId });
  if (f.workTypeId) and.push({ workTypeId: f.workTypeId });
  if (f.status) and.push({ status: f.status });
  if (f.from) and.push({ workDate: { gte: f.from } });
  if (f.to) and.push({ workDate: { lte: f.to } });
  if (f.q)
    and.push({
      OR: [
        { code: { contains: f.q, mode: "insensitive" } },
        { taskRef: { contains: f.q, mode: "insensitive" } },
        { assignment: { externalCandidateId: { contains: f.q, mode: "insensitive" } } },
        { assignment: { code: { contains: f.q, mode: "insensitive" } } },
        { candidate: { fullName: { contains: f.q, mode: "insensitive" } } },
      ],
    });
  return { AND: and };
}

export async function listWork(actor: Actor, raw: unknown) {
  const f = parse(workFilterSchema, raw);
  const where = filterWhere(actor, f);
  const [rows, total] = await prisma.$transaction([
    prisma.workRecord.findMany({ where, include: listInclude, orderBy: [{ workDate: "desc" }, { code: "desc" }], ...paginate(f.page, f.pageSize) }),
    prisma.workRecord.count({ where }),
  ]);
  return paged(rows.map((r) => toWorkDTO(r, actor)), total, f.page, f.pageSize);
}

const SUM = { submittedQty: true, approvedQty: true, rejectedQty: true, reworkQty: true, finalApprovedQty: true, eligibleQty: true, candidatePayout: true, teamPayout: true, vendorPayout: true, clientBillable: true } as const;
export type SummaryGroup = "project" | "candidate" | "vendor" | "language" | "workType" | "status";
const GROUP_FIELD: Record<SummaryGroup, "projectId" | "candidateId" | "vendorId" | "languageId" | "workTypeId" | "status"> = {
  project: "projectId", candidate: "candidateId", vendor: "vendorId", language: "languageId", workType: "workTypeId", status: "status",
};

type Sums = Record<Exclude<keyof typeof SUM, "teamPayout">, string | null>;
function sums(s: Partial<Record<keyof typeof SUM, Prisma.Decimal | null>>, actor: Actor): Sums {
  const m = money(actor);
  const v = (k: keyof typeof SUM) => (s[k] ?? D(0)).toString();
  return {
    submittedQty: v("submittedQty"), approvedQty: v("approvedQty"), rejectedQty: v("rejectedQty"), reworkQty: v("reworkQty"),
    finalApprovedQty: v("finalApprovedQty"), eligibleQty: v("eligibleQty"),
    candidatePayout: m.team ? (s.candidatePayout ?? D(0)).add(s.teamPayout ?? D(0)).toString() : v("candidatePayout"), vendorPayout: m.vendor ? v("vendorPayout") : null, clientBillable: m.client ? v("clientBillable") : null,
  };
}

/** Totals plus a breakdown by project / candidate / vendor / language / work type / status, for the same filters. */
export async function workSummary(actor: Actor, raw: unknown, group: SummaryGroup = "project") {
  const f = parse(workFilterSchema, raw);
  const where = filterWhere(actor, f);
  const field = GROUP_FIELD[group];
  const [totals, groups] = await Promise.all([
    prisma.workRecord.aggregate({ where, _sum: SUM, _count: { _all: true } }),
    prisma.workRecord.groupBy({ by: [field], where, _sum: SUM, _count: { _all: true }, orderBy: { _sum: { submittedQty: "desc" } }, take: 100 }),
  ]);
  const ids = groups.map((g) => (g as Record<string, unknown>)[field] as string | null).filter((x): x is string => !!x);
  const labels = new Map<string, string>();
  if (group === "project") (await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } })).forEach((p) => labels.set(p.id, `${p.code} · ${p.name}`));
  if (group === "candidate") (await prisma.candidate.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true } })).forEach((p) => labels.set(p.id, `${p.code} · ${p.fullName}`));
  if (group === "vendor") (await prisma.vendor.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } })).forEach((p) => labels.set(p.id, `${p.code} · ${p.name}`));
  if (group === "language") (await prisma.language.findMany({ where: { id: { in: ids } } })).forEach((p) => labels.set(p.id, p.name));
  if (group === "workType") (await prisma.workType.findMany({ where: { id: { in: ids } } })).forEach((p) => labels.set(p.id, p.name));
  return {
    group,
    totals: { records: totals._count._all, ...sums(totals._sum, actor) },
    rows: groups.map((g) => {
      const key = (g as Record<string, unknown>)[field] as string | null;
      return { key, label: key ? labels.get(key) ?? key.replace(/_/g, " ") : group === "vendor" ? "Direct (no vendor)" : "—", records: g._count._all, ...sums(g._sum, actor) };
    }),
  };
}

export async function getWorkRecord(actor: Actor, id: string) {
  const w = await prisma.workRecord.findFirst({ where: { AND: [workScope(actor), { id }] }, include: listInclude });
  if (!w) throw NotFound("Work record");
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const [history, revisions, rows] = await Promise.all([
    prisma.workStatusHistory.findMany({ where: { workRecordId: id }, include: { actor: { select: { name: true } }, report: { select: { id: true, code: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.workRecordRevision.findMany({ where: { workRecordId: id }, include: { actor: { select: { name: true } }, report: { select: { id: true, code: true, reportType: true, version: true } } }, orderBy: { createdAt: "asc" } }),
    internal ? prisma.clientReportRow.findMany({ where: { workRecordId: id }, include: { report: { select: { id: true, code: true, reportType: true, version: true } } }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
  ]);
  const seeClient = can(actor.role, "billing:view");
  const seeTeam = actor.role === "VENDOR" || actor.role === "CANDIDATE";
  const hideMoney = (o: unknown) => {
    if (!o || typeof o !== "object") return o;
    if (seeClient) {
      const { teamPayout: _t, ...rest } = o as Record<string, unknown>;
      void _t;
      return rest;
    }
    const { clientAmount: _c, clientBillable: _b, teamPayout: _t, ...rest } = o as Record<string, unknown>;
    void _c;
    void _b;
    void _t;
    return seeTeam ? { ...rest, ...(_t !== undefined ? { teamPayout: _t } : {}) } : rest;
  };
  return {
    ...toWorkDTO(w, actor),
    history: history.map((h) => ({ id: h.id, from: h.fromStatus, to: h.toStatus, action: h.action, remarks: h.remarks, quantity: h.quantity?.toString() ?? null, report: h.report, actor: h.actor?.name ?? null, at: h.createdAt })),
    revisions: revisions.map((r) => ({ id: r.id, source: r.source, report: r.report, before: hideMoney(r.before), after: hideMoney(r.after), actor: r.actor?.name ?? null, at: r.createdAt })),
    reportRows: rows.map((r) => ({ id: r.id, rowNumber: r.rowNumber, status: r.status, report: r.report })),
    allowedActions: allowedActions(actor, w, actor.role === "PROJECT_MANAGER" && (await prisma.projectManager.count({ where: { projectId: w.projectId, userId: actor.id } })) > 0),
  };
}
export type WorkDetail = Awaited<ReturnType<typeof getWorkRecord>>;

// ─────────────── QC actions ───────────────

export const QC_ACTIONS = {
  review: { to: "UNDER_REVIEW", perm: "qc" },
  qc_pending: { to: "QC_PENDING", perm: "qc" },
  approve: { to: "APPROVED", perm: "qc" },
  partial_approve: { to: "PARTIALLY_APPROVED", perm: "qc" },
  reject: { to: "REJECTED", perm: "qc" },
  require_rework: { to: "REWORK_REQUIRED", perm: "qc" },
  submit_rework: { to: "REWORK_SUBMITTED", perm: "rework" },
  approve_rework: { to: "REWORK_APPROVED", perm: "qc" },
  final_approve: { to: "FINAL_APPROVED", perm: "qc" },
  hold: { to: "ON_HOLD", perm: "qc" },
  resume: { to: null, perm: "qc" },
  payment_pending: { to: "PAYMENT_PENDING", perm: "payment" },
  payment_processing: { to: "PAYMENT_PROCESSING", perm: "payment" },
  paid: { to: "PAID", perm: "payment" },
  adjust: { to: "ADJUSTED", perm: "admin" },
} as const satisfies Record<string, { to: WorkStatus | null; perm: string }>;
export type QcAction = keyof typeof QC_ACTIONS;

function hasPerm(actor: Actor, perm: string, w: { project: { id: string }; candidateId: string }, managed: boolean) {
  if (actor.status !== "ACTIVE") return false;
  if (perm === "admin") return actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  if (perm === "payment") return can(actor.role, "payment:manage");
  const qc = can(actor.role, "assignment:manage_all") || (actor.role === "PROJECT_MANAGER" && managed);
  if (perm === "rework") return qc || actor.candidateId === w.candidateId;
  return qc;
}

function allowedActions(actor: Actor, w: ListRow & { project: { id: string } }, managed: boolean) {
  return (Object.keys(QC_ACTIONS) as QcAction[]).filter((a) => {
    const def = QC_ACTIONS[a];
    if (!hasPerm(actor, def.perm, w, managed)) return false;
    if (a === "resume") return w.status === "ON_HOLD";
    return QC_TRANSITIONS[w.status].includes(def.to as WorkStatus);
  });
}

const actionSchema = z.object({
  action: z.enum(Object.keys(QC_ACTIONS) as [QcAction, ...QcAction[]]),
  quantity: z.coerce.number().min(0).max(1_000_000).optional(),
  remarks: z.string().trim().max(2000).optional(),
  finalApprovedQty: z.coerce.number().min(0).optional(),
  clientAmount: z.coerce.number().min(0).optional(),
});

/** Applies one QC / payment action with strict transition rules and full history. */
export async function qcAction(actor: Actor, id: string, raw: unknown) {
  assertCanWrite(actor);
  const input = parse(actionSchema, raw);
  const def = QC_ACTIONS[input.action];
  const w = await prisma.workRecord.findFirst({ where: { AND: [workScope(actor), { id }] }, include: { ...listInclude, project: { select: { id: true, code: true, name: true, currency: true, candidateRate: true, vendorRate: true, clientBillingRate: true, managers: { select: { userId: true } } } }, assignment: { select: { id: true, code: true, externalCandidateId: true, candidateRate: true, vendorRate: true, clientBillingRate: true } } } });
  if (!w) throw NotFound("Work record");
  const managed = w.project.managers.some((m) => m.userId === actor.id);
  if (!hasPerm(actor, def.perm, w, managed)) throw Forbidden(`You are not allowed to perform "${input.action.replace(/_/g, " ")}" on this record.`);

  let to: WorkStatus;
  if (input.action === "resume") {
    if (w.status !== "ON_HOLD") throw BadRequest("Only records on hold can be resumed.");
    const held = await prisma.workStatusHistory.findFirst({ where: { workRecordId: id, toStatus: "ON_HOLD" }, orderBy: { createdAt: "desc" } });
    to = held?.fromStatus ?? "SUBMITTED";
  } else {
    to = def.to as WorkStatus;
    if (!QC_TRANSITIONS[w.status].includes(to)) throw BadRequest(`A record that is ${w.status.toLowerCase().replace(/_/g, " ")} cannot move to ${to.toLowerCase().replace(/_/g, " ")}.`);
  }
  if (["reject", "require_rework", "hold", "adjust", "partial_approve"].includes(input.action) && !input.remarks)
    throw BadRequest("Remarks are required for this action.", { remarks: ["Remarks are required"] });

  const sub = w.submittedQty;
  const data: Prisma.WorkRecordUpdateInput = { status: to };
  let qty: Prisma.Decimal | null = input.quantity !== undefined ? D(input.quantity) : null;
  switch (input.action) {
    case "approve":
      data.approvedQty = qty ?? sub;
      if (qty && qty.gt(sub)) throw BadRequest(`Approved quantity cannot exceed submitted (${sub}).`);
      data.rejectedQty = sub.minus(qty ?? sub);
      qty = qty ?? sub;
      break;
    case "partial_approve":
      if (!qty || qty.lte(0) || qty.gte(sub)) throw BadRequest(`Partial approval needs a quantity greater than 0 and less than submitted (${sub}).`, { quantity: ["Invalid quantity"] });
      data.approvedQty = qty;
      data.rejectedQty = sub.minus(qty);
      break;
    case "reject":
      data.approvedQty = 0;
      data.rejectedQty = sub;
      qty = sub;
      break;
    case "require_rework":
      qty = qty ?? sub.minus(w.approvedQty);
      if (qty.lte(0)) throw BadRequest("Rework quantity must be greater than 0.", { quantity: ["Required"] });
      data.reworkQty = qty;
      break;
    case "submit_rework":
      qty = qty ?? w.reworkQty;
      data.reworkQty = qty;
      break;
    case "approve_rework": {
      qty = qty ?? w.reworkQty;
      // Approved rework adds to the approved quantity, capped at what was submitted.
      const raised = w.approvedQty.add(qty);
      const approved = sub.gt(0) ? Prisma.Decimal.min(sub, raised) : raised;
      data.approvedQty = approved;
      data.rejectedQty = Prisma.Decimal.max(D(0), sub.minus(approved));
      break;
    }
    case "final_approve":
      qty = qty ?? w.approvedQty;
      if (sub.gt(0) && qty.gt(sub)) throw BadRequest(`Final approved quantity cannot exceed submitted (${sub}).`);
      data.finalApprovedQty = qty;
      data.approvalDate = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
      break;
    case "adjust":
      if (input.finalApprovedQty === undefined && input.clientAmount === undefined) throw BadRequest("An adjustment must change the final approved quantity or the client amount.");
      if (input.finalApprovedQty !== undefined) data.finalApprovedQty = input.finalApprovedQty;
      if (input.clientAmount !== undefined) {
        if (!can(actor.role, "billing:view")) throw Forbidden("Only the Super Admin can change the client amount.");
        data.clientAmount = input.clientAmount;
      }
      break;
  }
  if (input.remarks) data.qcRemarks = input.remarks;

  const changedKeys = ["status", ...QTY_FIELDS.filter((f) => data[f] !== undefined), ...(data.clientAmount !== undefined ? ["clientAmount"] : []), ...(input.remarks ? ["qcRemarks"] : [])];
  const snap = (o: Record<string, unknown>) => Object.fromEntries(changedKeys.map((k) => [k, o[k] instanceof Prisma.Decimal ? (o[k] as Prisma.Decimal).toString() : (o[k] as string | null) ?? null]));

  const updated = await prisma.$transaction(async (tx) => {
    // Optimistic guard: the status we validated against must still be current.
    const res = await tx.workRecord.updateMany({ where: { id, status: w.status }, data: data as Prisma.WorkRecordUpdateManyMutationInput });
    if (res.count !== 1) throw BadRequest("This record was changed by someone else. Reload and try again.");
    await recalcWorkFinance(tx, id, { actorId: actor.id, reason: `QC: ${input.action.replace(/_/g, " ")}` });
    const u = await tx.workRecord.findUniqueOrThrow({ where: { id } });
    await tx.workRecordRevision.create({ data: { workRecordId: id, source: input.action === "adjust" ? "adjustment" : "qc_action", before: snap(w as unknown as Record<string, unknown>), after: snap(u as unknown as Record<string, unknown>), actorId: actor.id } });
    await tx.workStatusHistory.create({ data: { workRecordId: id, fromStatus: w.status, toStatus: to, action: input.action, remarks: input.remarks ?? null, quantity: qty, actorId: actor.id } });
    await audit(tx, { actorId: actor.id, action: `work.${input.action}`, entityType: "WorkRecord", entityId: id, before: { status: w.status }, after: { status: to, quantity: qty?.toString(), remarks: input.remarks } });
    if (["approve", "partial_approve", "require_rework", "final_approve", "reject", "paid"].includes(input.action)) {
      const cand = await tx.candidate.findUnique({ where: { id: w.candidateId }, select: { userId: true } });
      const vend = w.vendorId && ["require_rework", "reject", "final_approve"].includes(input.action) ? await tx.vendor.findUnique({ where: { id: w.vendorId }, select: { userId: true } }) : null;
      await notifyUsers(tx, [cand?.userId, vend?.userId], { type: `work.${input.action}`, title: `${w.code} (${w.project.code}): ${to.toLowerCase().replace(/_/g, " ")}`, body: input.remarks, link: `/work/${id}` });
    }
    return u;
  });
  return getWorkRecord(actor, updated.id);
}

/** Recomputes payout lines for a project's work (e.g. after its rates change). Each record in its own transaction. */
export async function recalculateProjectPayouts(projectId: string, actorId: string | null = null, reason = "Rates changed") {
  let n = 0;
  for (let cursor: string | undefined; ; ) {
    const batch = await prisma.workRecord.findMany({ where: { projectId }, select: { id: true }, take: 200, orderBy: { id: "asc" }, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
    if (!batch.length) break;
    for (const w of batch) await prisma.$transaction((tx) => recalcWorkFinance(tx, w.id, { actorId, reason }));
    n += batch.length;
    cursor = batch[batch.length - 1].id;
  }
  return n;
}
