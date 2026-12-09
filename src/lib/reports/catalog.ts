/**
 * Reports & Exports catalogue. Every report reads live rows inside the actor's
 * scope (work: workScope; imports: uploader/managed projects; finance: Finance
 * and Admin only) and renders to the shared CSV / XLSX / PDF exporters.
 */
import { Prisma, type WorkStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { BadRequest, Forbidden } from "../errors";
import { buildFinanceReport, toPdf, type ReportTable } from "../finance/reports";
import { toCsv, toXlsx } from "../imports/files";
import { can, type Actor } from "../rbac";
import { workScope } from "../services/work";
import { parse } from "../validation/parse";

type Access = "work" | "imports" | "finance";
export const REPORT_CATALOG: Record<string, { title: string; group: string; access: Access; description: string }> = {
  "candidate-work": { title: "Candidate-wise work", group: "Work", access: "work", description: "Submitted, approved, rejected, rework and final-approved quantities per candidate" },
  "vendor-work": { title: "Vendor-wise work", group: "Work", access: "work", description: "Work totals per vendor (direct candidates grouped separately)" },
  "project-work": { title: "Project-wise work", group: "Work", access: "work", description: "Work totals and eligible payouts per project" },
  "language-work": { title: "Language-wise work", group: "Work", access: "work", description: "Work totals per language" },
  "date-work": { title: "Date-wise work", group: "Work", access: "work", description: "Work totals per work date" },
  "approved-work": { title: "Approved work", group: "QC", access: "work", description: "Records approved or partially approved" },
  "rework": { title: "Rework", group: "QC", access: "work", description: "Records in rework (required, submitted or approved)" },
  "rejected-work": { title: "Rejected work", group: "QC", access: "work", description: "Rejected records with QC remarks" },
  "final-approval": { title: "Final approval", group: "QC", access: "work", description: "Final-approved (payout-eligible) records with eligible payouts" },
  "bulk-assignments": { title: "Bulk assignment imports", group: "Imports", access: "imports", description: "Every bulk assignment import with row outcomes" },
  "import-errors": { title: "Import errors", group: "Imports", access: "imports", description: "Failed and unmapped rows across bulk imports and client reports, with exact errors" },
  "candidate-payouts": { title: "Candidate payouts", group: "Finance", access: "finance", description: "Gross, adjustments, deductions, advances, paid and pending per candidate" },
  "vendor-payouts": { title: "Vendor payouts", group: "Finance", access: "finance", description: "The same per vendor" },
  "pending-payments": { title: "Pending payments", group: "Finance", access: "finance", description: "Unpaid amounts with ageing" },
  "payment-history": { title: "Payment history", group: "Finance", access: "finance", description: "Every recorded transaction (references masked)" },
  "project-financials": { title: "Project financials", group: "Finance", access: "finance", description: "Candidate and vendor cost per project (client billable and margin for the Super Admin)" },
  "adjustments": { title: "Adjustments", group: "Finance", access: "finance", description: "All adjustments with approval trail" },
};

export function canRun(actor: Actor, access: Access) {
  if (access === "finance") return can(actor.role, "finance:view");
  if (access === "imports") return can(actor.role, "assignment:import") || can(actor.role, "reports:import");
  return actor.role !== "CANDIDATE";
}

const opt = z.string().optional().transform((v) => v || undefined);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined).transform((v) => (v ? new Date(`${v}T00:00:00Z`) : undefined));
const filterSchema = z.object({ projectId: opt, vendorId: opt, languageId: opt, workTypeId: opt, from: date, to: date });
type Filters = z.infer<typeof filterSchema>;

const f2 = (v: Prisma.Decimal | null | undefined) => (v ?? new Prisma.Decimal(0)).toFixed(2);
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const MAX_ROWS = 50_000;

function workWhere(actor: Actor, f: Filters, statuses?: WorkStatus[]): Prisma.WorkRecordWhereInput {
  return {
    AND: [workScope(actor),
      f.projectId ? { projectId: f.projectId } : {}, f.vendorId ? { vendorId: f.vendorId } : {}, f.languageId ? { languageId: f.languageId } : {}, f.workTypeId ? { workTypeId: f.workTypeId } : {},
      f.from || f.to ? { workDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {},
      statuses ? { status: { in: statuses } } : {}],
  };
}

const SUMS = { submittedQty: true, approvedQty: true, rejectedQty: true, reworkQty: true, finalApprovedQty: true, candidatePayout: true, vendorPayout: true, clientBillable: true } as const;

async function grouped(actor: Actor, f: Filters, by: "candidateId" | "vendorId" | "projectId" | "languageId" | "workDate", title: string): Promise<ReportTable> {
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);
  const billing = can(actor.role, "billing:view"); // client billable: Super Admin only
  const money = can(actor.role, "finance:view") || actor.role === "SUPER_ADMIN" || actor.role === "ADMIN" || actor.role === "PROJECT_MANAGER";
  const groups = await prisma.workRecord.groupBy({ by: [by], where: workWhere(actor, f), _sum: SUMS, _count: { _all: true }, orderBy: by === "workDate" ? { workDate: "asc" } : { _sum: { submittedQty: "desc" } }, take: MAX_ROWS });
  const ids = groups.map((g) => (g as Record<string, unknown>)[by]).filter((x): x is string => typeof x === "string");
  const label = new Map<string, string[]>();
  if (by === "candidateId") (await prisma.candidate.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true } })).forEach((c) => label.set(c.id, [c.code, c.fullName]));
  if (by === "vendorId") (await prisma.vendor.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } })).forEach((v) => label.set(v.id, [v.code, v.name]));
  if (by === "projectId") (await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } })).forEach((p) => label.set(p.id, [p.code, p.name]));
  if (by === "languageId") (await prisma.language.findMany({ where: { id: { in: ids } } })).forEach((l) => label.set(l.id, [l.code, l.name]));
  const keyCols = by === "workDate" ? ["Work date"] : by === "languageId" ? ["Code", "Language"] : ["ID", "Name"];
  const cols = [...keyCols, "Records", "Submitted", "Approved", "Rejected", "Rework", "Final approved", ...(money ? ["Candidate payout", ...(internal ? ["Vendor payout"] : []), ...(billing ? ["Client billable"] : [])] : [])];
  const rows = groups.map((g) => {
    const k = (g as Record<string, unknown>)[by];
    const key = by === "workDate" ? [day(k as Date)] : k ? label.get(k as string) ?? [String(k), ""] : ["—", by === "vendorId" ? "Direct (no vendor)" : ""];
    const s = g._sum;
    return [...key, String(g._count._all), f2(s.submittedQty), f2(s.approvedQty), f2(s.rejectedQty), f2(s.reworkQty), f2(s.finalApprovedQty), ...(money ? [f2(s.candidatePayout), ...(internal ? [f2(s.vendorPayout)] : []), ...(billing ? [f2(s.clientBillable)] : [])] : [])];
  });
  const numeric = cols.map((_, i) => i >= keyCols.length);
  const totals = numeric.map((nm, i) => (nm ? rows.reduce((a, r) => a.add(r[i] || 0), new Prisma.Decimal(0)).toFixed(i === keyCols.length ? 0 : 2) : i === 0 ? "Total" : ""));
  return { title, subtitle: "", columns: cols, numeric, rows, totals };
}

async function recordList(actor: Actor, f: Filters, statuses: WorkStatus[], title: string, withPayout = false): Promise<ReportTable> {
  const recs = await prisma.workRecord.findMany({
    where: workWhere(actor, f, statuses),
    select: { code: true, workDate: true, taskRef: true, status: true, unit: true, submittedQty: true, approvedQty: true, rejectedQty: true, reworkQty: true, finalApprovedQty: true, qcRemarks: true, approvalDate: true, candidatePayout: true, teamPayout: true, project: { select: { code: true } }, candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true } }, language: { select: { name: true } }, assignment: { select: { code: true, externalCandidateId: true } } },
    orderBy: [{ workDate: "asc" }, { code: "asc" }], take: MAX_ROWS,
  });
  const cols = ["Work ID", "Date", "Project", "Candidate", "Name", "Vendor", "Assignment", "External ID", "Language", "Task", "Status", "Submitted", "Approved", "Rejected", "Rework", "Final", "QC remarks", ...(withPayout ? ["Approval date", "Candidate payout"] : [])];
  // Vendors and candidates see the vendor-paid team payout too; TSB roles only TSB's own payout.
  const team = actor.role === "VENDOR" || actor.role === "CANDIDATE";
  const rows = recs.map((w) => [w.code, day(w.workDate), w.project.code, w.candidate.code, w.candidate.fullName, w.vendor?.code ?? "", w.assignment.code, w.assignment.externalCandidateId ?? "", w.language.name, w.taskRef, w.status.replace(/_/g, " "), f2(w.submittedQty), f2(w.approvedQty), f2(w.rejectedQty), f2(w.reworkQty), f2(w.finalApprovedQty), w.qcRemarks ?? "", ...(withPayout ? [day(w.approvalDate), f2(team ? w.candidatePayout.add(w.teamPayout) : w.candidatePayout)] : [])]);
  const numeric = cols.map((c) => ["Submitted", "Approved", "Rejected", "Rework", "Final", "Candidate payout"].includes(c));
  const totals = numeric.map((nm, i) => (nm ? rows.reduce((a, r) => a.add(r[i] || 0), new Prisma.Decimal(0)).toFixed(2) : i === 0 ? `Total (${rows.length})` : ""));
  return { title, subtitle: "", columns: cols, numeric, rows, totals };
}

export async function buildCatalogReport(actor: Actor, type: string, raw: unknown): Promise<ReportTable> {
  const def = REPORT_CATALOG[type];
  if (!def) throw BadRequest("Unknown report.");
  if (!canRun(actor, def.access)) throw Forbidden("You are not allowed to run this report.");
  if (def.access === "finance") return buildFinanceReport(actor, type, raw);
  const f = parse(filterSchema, raw);
  const project = f.projectId ? await prisma.project.findUnique({ where: { id: f.projectId }, select: { code: true } }) : null;
  const subtitle = `${project?.code ?? "All accessible projects"} · ${f.from || f.to ? `${day(f.from) || "start"} → ${day(f.to) || "today"}` : "all dates"} · generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
  let t: ReportTable;
  switch (type) {
    case "candidate-work": t = await grouped(actor, f, "candidateId", def.title); break;
    case "vendor-work": t = await grouped(actor, f, "vendorId", def.title); break;
    case "project-work": t = await grouped(actor, f, "projectId", def.title); break;
    case "language-work": t = await grouped(actor, f, "languageId", def.title); break;
    case "date-work": t = await grouped(actor, f, "workDate", def.title); break;
    case "approved-work": t = await recordList(actor, f, ["APPROVED", "PARTIALLY_APPROVED"], def.title); break;
    case "rework": t = await recordList(actor, f, ["REWORK_REQUIRED", "REWORK_SUBMITTED", "REWORK_APPROVED"], def.title); break;
    case "rejected-work": t = await recordList(actor, f, ["REJECTED"], def.title); break;
    case "final-approval": t = await recordList(actor, f, ["FINAL_APPROVED", "PAYMENT_PENDING", "PAYMENT_PROCESSING", "PAID", "ADJUSTED"], def.title, true); break;
    case "bulk-assignments": {
      const scope: Prisma.AssignmentImportWhereInput = can(actor.role, "assignment:manage_all") ? {} : { uploadedById: actor.id };
      const imps = await prisma.assignmentImport.findMany({
        where: { ...scope, ...(f.projectId ? { projectId: f.projectId } : {}), ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: new Date(f.to.getTime() + 86_399_999) } : {}) } } : {}) },
        include: { uploadedBy: { select: { name: true } }, project: { select: { code: true } }, _count: { select: { runs: true } } }, orderBy: { createdAt: "asc" }, take: MAX_ROWS,
      });
      const rows = imps.map((i) => [i.code, day(i.createdAt), i.fileName, i.project?.code ?? "per row", i.mode, i.uploadedBy.name, i.status.replace(/_/g, " "), String(i._count.runs), String(i.totalRows), String(i.successCount), String(i.updatedCount), String(i.duplicateCount), String(i.failedCount)]);
      const numeric = [false, false, false, false, false, false, false, true, true, true, true, true, true];
      t = { title: def.title, subtitle: "", columns: ["Import ID", "Date", "File", "Project", "Mode", "Uploaded by", "Status", "Runs", "Rows", "Created", "Updated", "Duplicates", "Failed"], numeric, rows, totals: numeric.map((nm, i) => (nm ? String(rows.reduce((a, r) => a + Number(r[i]), 0)) : i === 0 ? "Total" : "")) };
      break;
    }
    case "import-errors": {
      const admin = can(actor.role, "assignment:manage_all");
      const [ir, rr] = await Promise.all([
        prisma.assignmentImportRow.findMany({ where: { status: "FAILED", import: { ...(admin ? {} : { uploadedById: actor.id }), ...(f.projectId ? { projectId: f.projectId } : {}) } }, include: { import: { select: { code: true, fileName: true } } }, orderBy: { createdAt: "asc" }, take: MAX_ROWS }),
        prisma.clientReportRow.findMany({ where: { status: { in: ["FAILED", "UNMAPPED"] }, report: admin ? {} : { OR: [{ uploadedById: actor.id }, { project: { managers: { some: { userId: actor.id } } } }] }, ...(f.projectId ? { projectId: f.projectId } : {}) }, include: { report: { select: { code: true, version: true, reportType: true } } }, orderBy: { createdAt: "asc" }, take: MAX_ROWS }),
      ]);
      const msg = (e: unknown) => ((e ?? []) as { message: string }[]).map((x) => x.message).join(" | ");
      const rows = [
        ...ir.map((r) => ["Bulk assignment", r.import.code, r.import.fileName, String(r.rowNumber), r.status, String((r.data as Record<string, string>).candidateCode ?? ""), String((r.data as Record<string, string>).externalCandidateId ?? ""), msg(r.errors)]),
        ...rr.map((r) => [`Client report (${r.report.reportType.replace(/_/g, " ").toLowerCase()})`, `${r.report.code} v${r.report.version}`, "", String(r.rowNumber), r.status, "", r.externalCandidateId ?? String((r.data as Record<string, string>).externalCandidateId ?? ""), msg(r.errors)]),
      ];
      t = { title: def.title, subtitle: "", columns: ["Source", "Import / report", "File", "Row", "Status", "Candidate ID", "External ID", "Errors"], numeric: [false, false, false, false, false, false, false, false], rows, totals: [`Total (${rows.length})`, "", "", "", "", "", "", ""] };
      break;
    }
    default:
      throw BadRequest("Unknown report.");
  }
  return { ...t, subtitle };
}

export async function exportCatalogReport(actor: Actor, type: string, format: string, raw: unknown) {
  const t = await buildCatalogReport(actor, type, raw);
  const name = `${type}-${new Date().toISOString().slice(0, 10)}`;
  const grid = [t.columns, ...t.rows, ...(t.totals ? [t.totals] : [])];
  if (format === "xlsx") return { buffer: toXlsx([{ name: "Report", rows: [[t.title], [t.subtitle], [], ...grid] }]), fileName: `${name}.xlsx`, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (format === "pdf") return { buffer: await toPdf(t), fileName: `${name}.pdf`, contentType: "application/pdf" };
  return { buffer: toCsv(grid), fileName: `${name}.csv`, contentType: "text/csv; charset=utf-8" };
}
