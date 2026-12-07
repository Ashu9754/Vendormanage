/**
 * Finance reports, computed straight from the payable / transaction / adjustment
 * tables (no cached totals), exportable as CSV, XLSX or PDF.
 * Bank accounts and transaction references are masked to their last 4 characters.
 */
import { Prisma } from "@prisma/client";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import { prisma } from "../db";
import { BadRequest } from "../errors";
import { toCsv, toXlsx } from "../imports/files";
import { can, type Actor } from "../rbac";
import { assertFinance } from "../services/finance";
import { parse } from "../validation/parse";

export const FINANCE_REPORTS = {
  "candidate-payouts": "Candidate Payout Report",
  "vendor-payouts": "Vendor Payout Report",
  "project-financials": "Project Financial Report",
  "pending-payments": "Pending Payment Report",
  "payment-history": "Payment History",
  adjustments: "Adjustment Report",
  batch: "Payment Batch Report",
} as const;
export type FinanceReportType = keyof typeof FINANCE_REPORTS;

export interface ReportTable {
  title: string;
  subtitle: string;
  columns: string[];
  numeric: boolean[];
  rows: string[][];
  totals?: string[];
}

const D = (v: Prisma.Decimal.Value | null | undefined) => new Prisma.Decimal(v ?? 0);
const f2 = (v: Prisma.Decimal.Value | null | undefined) => D(v).toFixed(2);
const mask = (s: string | null | undefined) => (s ? `••••${s.slice(-4)}` : "");
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const dateOpt = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined).transform((v) => (v ? new Date(`${v}T00:00:00Z`) : undefined));
const filterSchema = z.object({
  projectId: z.string().optional().transform((v) => v || undefined),
  from: dateOpt,
  to: dateOpt,
  batchId: z.string().optional(),
});

function sumCols(rows: string[][], numeric: boolean[]) {
  return numeric.map((n, i) => (n ? rows.reduce((s, r) => s.add(D(r[i] || 0)), D(0)).toFixed(2) : i === 0 ? "Total" : ""));
}

async function recipientReport(kind: "CANDIDATE" | "VENDOR", f: z.infer<typeof filterSchema>): Promise<ReportTable> {
  const where: Prisma.PayableWhereInput = { recipientType: kind, status: { not: "CANCELLED" }, ...(f.projectId ? { projectId: f.projectId } : {}), ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: new Date(f.to.getTime() + 86_399_999) } : {}) } } : {}) };
  const groups = await prisma.payable.groupBy({
    by: [kind === "CANDIDATE" ? "candidateId" : "vendorId"], where,
    _sum: { grossAmount: true, adjustmentsTotal: true, deductionsTotal: true, advancesTotal: true, finalPayable: true, paidAmount: true, pendingAmount: true },
    _count: { _all: true },
  });
  const ids = groups.map((g) => (g as Record<string, unknown>)[kind === "CANDIDATE" ? "candidateId" : "vendorId"] as string);
  const names = new Map<string, [string, string, string]>();
  if (kind === "CANDIDATE") (await prisma.candidate.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true, bankAccountNumber: true, upiId: true } })).forEach((c) => names.set(c.id, [c.code, c.fullName, c.bankAccountNumber ? mask(c.bankAccountNumber) : c.upiId ? "UPI" : "missing"]));
  else (await prisma.vendor.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, bankAccountNumber: true } })).forEach((v) => names.set(v.id, [v.code, v.name, v.bankAccountNumber ? mask(v.bankAccountNumber) : "missing"]));
  const columns = [kind === "CANDIDATE" ? "Candidate ID" : "Vendor ID", "Name", "Bank a/c", "Payments", "Gross", "Adjustments", "Deductions", "Advances", "Final payable", "Paid", "Pending"];
  const numeric = [false, false, false, false, true, true, true, true, true, true, true];
  const rows = groups
    .map((g) => {
      const id = (g as Record<string, unknown>)[kind === "CANDIDATE" ? "candidateId" : "vendorId"] as string;
      const n = names.get(id) ?? [id, "", ""];
      const s = g._sum;
      return [n[0], n[1], n[2], String(g._count._all), f2(s.grossAmount), f2(s.adjustmentsTotal), f2(s.deductionsTotal), f2(s.advancesTotal), f2(s.finalPayable), f2(s.paidAmount), f2(s.pendingAmount)];
    })
    .sort((a, b) => a[0].localeCompare(b[0]));
  return { title: FINANCE_REPORTS[kind === "CANDIDATE" ? "candidate-payouts" : "vendor-payouts"], subtitle: "", columns, numeric, rows, totals: sumCols(rows, numeric) };
}

export async function buildFinanceReport(actor: Actor, type: string, raw: unknown): Promise<ReportTable> {
  assertFinance(actor);
  if (!(type in FINANCE_REPORTS)) throw BadRequest("Unknown report.");
  const f = parse(filterSchema, raw);
  const range = f.from || f.to ? `${day(f.from) || "start"} → ${day(f.to) || "today"}` : "All dates";
  const project = f.projectId ? await prisma.project.findUnique({ where: { id: f.projectId }, select: { code: true, name: true } }) : null;
  const subtitle = `${project ? `${project.code} · ${project.name}` : "All projects"} · ${range} · generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC`;
  let t: ReportTable;
  switch (type as FinanceReportType) {
    case "candidate-payouts":
      t = await recipientReport("CANDIDATE", f);
      break;
    case "vendor-payouts":
      t = await recipientReport("VENDOR", f);
      break;
    case "project-financials": {
      const projects = await prisma.project.findMany({ where: f.projectId ? { id: f.projectId } : {}, select: { id: true, code: true, name: true, currency: true }, orderBy: { code: "asc" } });
      const lineWhere = (r: "CANDIDATE" | "VENDOR" | "CLIENT"): Prisma.PayoutLineWhereInput => ({ recipientType: r, status: { in: ["CALCULATED", "INCLUDED"] }, issue: null, ...(f.from || f.to ? { workDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}) });
      const [client, cand, vend, paid] = await Promise.all([
        prisma.payoutLine.groupBy({ by: ["projectId"], where: lineWhere("CLIENT"), _sum: { amount: true } }),
        prisma.payoutLine.groupBy({ by: ["projectId"], where: lineWhere("CANDIDATE"), _sum: { amount: true } }),
        prisma.payoutLine.groupBy({ by: ["projectId"], where: lineWhere("VENDOR"), _sum: { amount: true } }),
        prisma.paymentTransaction.groupBy({ by: ["projectId"], where: f.from || f.to ? { paymentDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}, _sum: { amount: true } }),
      ]);
      const adj = await prisma.adjustment.groupBy({ by: ["projectId"], where: { status: "APPROVED" }, _sum: { amount: true } });
      const g = (arr: { projectId: string; _sum: { amount: Prisma.Decimal | null } }[], id: string) => D(arr.find((x) => x.projectId === id)?._sum.amount);
      const rows = projects.map((p) => {
        const billable = g(client, p.id), c = g(cand, p.id), v = g(vend, p.id), a = g(adj, p.id);
        return [p.code, p.name, p.currency, billable.toFixed(2), c.toFixed(2), v.toFixed(2), a.toFixed(2), billable.sub(c).sub(v).sub(a).toFixed(2), g(paid, p.id).toFixed(2)];
      }).filter((r) => r.slice(3).some((x) => !D(x).isZero()) || f.projectId);
      const numeric = [false, false, false, true, true, true, true, true, true];
      t = { title: FINANCE_REPORTS["project-financials"], subtitle: "", columns: ["Project", "Name", "Cur.", "Client billable", "Candidate cost", "Vendor cost", "Adjustments", "Gross margin", "Paid out"], numeric, rows, totals: sumCols(rows, numeric) };
      // Client billable (3) and gross margin (7) are the Super Admin's only.
      if (!can(actor.role, "billing:view")) {
        const keep = (_: unknown, i: number) => i !== 3 && i !== 7;
        t = { ...t, columns: t.columns.filter(keep), numeric: t.numeric.filter(keep), rows: t.rows.map((r) => r.filter(keep)), totals: t.totals?.filter(keep) };
      }
      break;
    }
    case "pending-payments": {
      const ps = await prisma.payable.findMany({
        where: { status: { notIn: ["CANCELLED", "PAID"] }, pendingAmount: { not: 0 }, ...(f.projectId ? { projectId: f.projectId } : {}) },
        include: { candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true, name: true } }, project: { select: { code: true } } },
        orderBy: { createdAt: "asc" },
      });
      const now = Date.now();
      const rows = ps.map((p) => [p.code, p.recipientType === "CANDIDATE" ? "Candidate" : "Vendor", p.candidate?.code ?? p.vendor?.code ?? "", p.candidate?.fullName ?? p.vendor?.name ?? "", p.project.code, p.status.replace(/_/g, " "), String(Math.floor((now - p.createdAt.getTime()) / 86_400_000)), f2(p.finalPayable), f2(p.paidAmount), f2(p.pendingAmount)]);
      const numeric = [false, false, false, false, false, false, false, true, true, true];
      t = { title: FINANCE_REPORTS["pending-payments"], subtitle: "", columns: ["Payment ID", "Type", "Recipient ID", "Name", "Project", "Status", "Age (days)", "Final payable", "Paid", "Pending"], numeric, rows, totals: sumCols(rows, numeric) };
      break;
    }
    case "payment-history": {
      const txs = await prisma.paymentTransaction.findMany({
        where: { ...(f.projectId ? { projectId: f.projectId } : {}), ...(f.from || f.to ? { paymentDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}) },
        include: { payable: { select: { code: true, candidate: { select: { code: true, fullName: true } }, vendor: { select: { code: true, name: true } }, project: { select: { code: true } } } }, batch: { select: { code: true } }, createdBy: { select: { name: true } } },
        orderBy: [{ paymentDate: "asc" }, { code: "asc" }],
      });
      const rows = txs.map((x) => [x.code, day(x.paymentDate), x.payable.code, x.recipientType === "CANDIDATE" ? "Candidate" : "Vendor", x.payable.candidate?.code ?? x.payable.vendor?.code ?? "", x.payable.candidate?.fullName ?? x.payable.vendor?.name ?? "", x.payable.project.code, x.method.replace("_", " "), mask(x.transactionReference), x.batch?.code ?? "", x.createdBy.name, f2(x.amount)]);
      const numeric = [false, false, false, false, false, false, false, false, false, false, false, true];
      t = { title: FINANCE_REPORTS["payment-history"], subtitle: "", columns: ["Txn ID", "Date", "Payment ID", "Type", "Recipient ID", "Name", "Project", "Method", "Reference", "Batch", "Recorded by", "Amount"], numeric, rows, totals: sumCols(rows, numeric) };
      break;
    }
    case "adjustments": {
      const adjs = await prisma.adjustment.findMany({
        where: { ...(f.projectId ? { projectId: f.projectId } : {}), ...(f.from || f.to ? { adjustmentDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}) },
        include: { project: { select: { code: true } }, candidate: { select: { code: true } }, vendor: { select: { code: true } }, payable: { select: { code: true } }, createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      });
      const rows = adjs.map((a) => [a.code, day(a.adjustmentDate), a.type.replace(/_/g, " "), a.status.replace(/_/g, " "), a.project.code, a.candidate?.code ?? a.vendor?.code ?? "", a.payable?.code ?? "unapplied", a.reason, a.createdBy?.name ?? "System", a.approvedBy?.name ?? "", f2(a.amount)]);
      const numeric = [false, false, false, false, false, false, false, false, false, false, true];
      t = { title: FINANCE_REPORTS.adjustments, subtitle: "", columns: ["Adj. ID", "Date", "Type", "Status", "Project", "Recipient", "Payment", "Reason", "Created by", "Decided by", "Amount"], numeric, rows, totals: sumCols(rows, numeric) };
      break;
    }
    case "batch": {
      if (!f.batchId) throw BadRequest("Choose a batch.");
      const b = await prisma.paymentBatch.findUnique({
        where: { id: f.batchId },
        include: { items: { where: { status: { not: "REMOVED" } }, include: { payable: { include: { candidate: { select: { code: true, fullName: true, bankAccountNumber: true, bankIfsc: true, upiId: true } }, vendor: { select: { code: true, name: true, bankAccountNumber: true, bankIfsc: true } }, project: { select: { code: true } } } } } }, transactions: true, createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
      });
      if (!b) throw BadRequest("Batch not found.");
      const rows = b.items.map((i) => {
        const r = i.payable.candidate ?? i.payable.vendor!;
        const tx = b.transactions.find((x) => x.id === i.transactionId);
        return [i.payable.code, r.code, "fullName" in r ? r.fullName : r.name, i.payable.project.code, mask(r.bankAccountNumber), r.bankIfsc ?? "", "upiId" in r ? r.upiId ?? "" : "", i.status, tx?.code ?? "", mask(tx?.transactionReference), f2(i.amount)];
      });
      const numeric = [false, false, false, false, false, false, false, false, false, false, true];
      return {
        title: `Payment Batch Statement — ${b.code}`,
        subtitle: `${b.name} · ${b.recipientType.toLowerCase()} payouts · ${b.status.toLowerCase()} · created by ${b.createdBy.name}${b.approvedBy ? `, approved by ${b.approvedBy.name}` : ""} · generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
        columns: ["Payment ID", "Recipient ID", "Name", "Project", "Bank a/c", "IFSC", "UPI", "Status", "Txn ID", "Reference", "Amount"], numeric, rows, totals: sumCols(rows, numeric),
      };
    }
  }
  return { ...t, subtitle };
}

// ─────────────── export ───────────────

/** Helvetica in PDFs only covers Latin-1: other characters are transliterated or replaced. */
const latin = (s: string) => s.replace(/•/g, "*").replace(/₹/g, "INR ").replace(/[–—]/g, "-").replace(/→/g, "->").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function toPdf(t: ReportTable): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 32, size = 7.5, rowH = 13;
  const all = [t.columns, ...t.rows, ...(t.totals ? [t.totals] : [])].map((r) => r.map((c) => latin(c ?? "")));
  // Column widths proportional to content, capped, scaled to the page.
  const raw = t.columns.map((_, i) => Math.min(160, Math.max(36, ...all.map((r) => font.widthOfTextAtSize(r[i] ?? "", size) + 8))));
  const scale = Math.min(1, (W - 2 * M) / raw.reduce((a, b) => a + b, 0));
  const widths = raw.map((w) => w * scale);
  const clip = (s: string, w: number, f = font) => {
    if (f.widthOfTextAtSize(s, size) <= w - 4) return s;
    let x = s;
    while (x.length > 1 && f.widthOfTextAtSize(x + "...", size) > w - 4) x = x.slice(0, -1);
    return x + "...";
  };
  let page = pdf.addPage([W, H]);
  let y = H - M;
  let pageNo = 1;
  const header = () => {
    page.drawText(latin(t.title), { x: M, y: y - 14, size: 14, font: bold });
    page.drawText(latin(t.subtitle), { x: M, y: y - 28, size: 8, font, color: rgb(0.35, 0.35, 0.4) });
    y -= 44;
    drawRow(all[0], true);
  };
  const drawRow = (r: string[], head = false, total = false) => {
    if (head || total) page.drawRectangle({ x: M, y: y - rowH + 3, width: W - 2 * M, height: rowH, color: rgb(0.93, 0.95, 0.98) });
    let x = M;
    r.forEach((c, i) => {
      const f = head || total ? bold : font;
      const txt = clip(c, widths[i], f);
      const tw = f.widthOfTextAtSize(txt, size);
      page.drawText(txt, { x: t.numeric[i] && !head ? x + widths[i] - tw - 3 : x + 2, y: y - rowH + 7, size, font: f });
      x += widths[i];
    });
    y -= rowH;
  };
  const footer = () => page.drawText(`TSB Technologies · Confidential · page ${pageNo}`, { x: M, y: 16, size: 7, font, color: rgb(0.5, 0.5, 0.55) });
  header();
  const body = all.slice(1, t.totals ? -1 : undefined);
  if (!body.length) page.drawText("No records for these filters.", { x: M, y: y - 14, size: 9, font });
  for (const r of body) {
    if (y < M + 30) {
      footer();
      page = pdf.addPage([W, H]);
      pageNo++;
      y = H - M;
      header();
    }
    drawRow(r);
  }
  if (t.totals) drawRow(all[all.length - 1], false, true);
  footer();
  return Buffer.from(await pdf.save());
}

export async function exportFinanceReport(actor: Actor, type: string, format: string, raw: unknown) {
  const t = await buildFinanceReport(actor, type, raw);
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `${type}-${stamp}`;
  const grid = [t.columns, ...t.rows, ...(t.totals ? [t.totals] : [])];
  if (format === "xlsx") return { buffer: toXlsx([{ name: "Report", rows: [[t.title], [t.subtitle], [], ...grid] }]), fileName: `${name}.xlsx`, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (format === "pdf") return { buffer: await toPdf(t), fileName: `${name}.pdf`, contentType: "application/pdf" };
  return { buffer: toCsv(grid), fileName: `${name}.csv`, contentType: "text/csv; charset=utf-8" };
}
