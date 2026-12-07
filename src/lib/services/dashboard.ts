/**
 * Role-based dashboards. Every figure is computed from database rows within the
 * actor's scope (no sample data). Money:
 *   earned   = live (non-superseded) eligible payout lines
 *   paid     = recorded payment transactions
 *   pending  = open payables' pending amount + eligible lines not yet on a payable
 *   revenue  = live client billing lines; margin = revenue − candidate − vendor earned
 */
import { Prisma, type WorkStatus } from "@prisma/client";
import { myTeamEarnings } from "./team-payouts";
import { cached } from "../cache";
import { prisma } from "../db";
import { can, type Actor } from "../rbac";
import { projectScope } from "./projects";
import { workScope } from "./work";

const D = (v: Prisma.Decimal | null | undefined) => v ?? new Prisma.Decimal(0);
const s = (v: Prisma.Decimal | null | undefined) => D(v).toString();
const PENDING_QC: WorkStatus[] = ["SUBMITTED", "UNDER_REVIEW", "QC_PENDING", "REWORK_SUBMITTED"];
const LIVE_LINE: Prisma.PayoutLineWhereInput = { status: { in: ["CALCULATED", "INCLUDED"] }, issue: null };

async function workTotals(where: Prisma.WorkRecordWhereInput) {
  const [sum, byStatus] = await Promise.all([
    prisma.workRecord.aggregate({ where, _sum: { submittedQty: true, approvedQty: true, rejectedQty: true, reworkQty: true, finalApprovedQty: true }, _count: { _all: true } }),
    prisma.workRecord.groupBy({ by: ["status"], where, _count: { _all: true } }),
  ]);
  const count = (st: WorkStatus[]) => byStatus.filter((b) => st.includes(b.status)).reduce((a, b) => a + b._count._all, 0);
  return {
    records: sum._count._all,
    submitted: s(sum._sum.submittedQty), approved: s(sum._sum.approvedQty), rejected: s(sum._sum.rejectedQty), rework: s(sum._sum.reworkQty), finalApproved: s(sum._sum.finalApprovedQty),
    pendingQc: count(PENDING_QC), reworkPending: count(["REWORK_REQUIRED"]), rejectedRecords: count(["REJECTED"]),
  };
}

async function moneyFor(lineWhere: Prisma.PayoutLineWhereInput, payableWhere: Prisma.PayableWhereInput, txWhere: Prisma.PaymentTransactionWhereInput) {
  const [earned, unbilled, open, paid] = await Promise.all([
    prisma.payoutLine.aggregate({ where: { ...LIVE_LINE, ...lineWhere }, _sum: { amount: true } }),
    prisma.payoutLine.aggregate({ where: { ...LIVE_LINE, status: "CALCULATED", ...lineWhere }, _sum: { amount: true } }),
    prisma.payable.aggregate({ where: { status: { notIn: ["CANCELLED"] }, ...payableWhere }, _sum: { pendingAmount: true, finalPayable: true } }),
    prisma.paymentTransaction.aggregate({ where: txWhere, _sum: { amount: true } }),
  ]);
  return { earned: s(earned._sum.amount), paid: s(paid._sum.amount), pending: s(D(open._sum.pendingAmount).add(D(unbilled._sum.amount))), payable: s(open._sum.finalPayable) };
}

async function projectFinancials(projectIds: string[] | null) {
  const where = projectIds ? { projectId: { in: projectIds } } : {};
  const rows = await prisma.payoutLine.groupBy({ by: ["projectId", "recipientType"], where: { ...LIVE_LINE, ...where }, _sum: { amount: true } });
  const ids = [...new Set(rows.map((r) => r.projectId))];
  const projects = await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, currency: true } });
  return projects.map((p) => {
    const g = (t: string) => D(rows.find((r) => r.projectId === p.id && r.recipientType === t)?._sum.amount);
    const rev = g("CLIENT"), c = g("CANDIDATE"), v = g("VENDOR");
    return { ...p, revenue: rev.toString(), candidate: c.toString(), vendor: v.toString(), margin: rev.sub(c).sub(v).toString() };
  });
}

async function systemHealth() {
  const started = Date.now();
  let db = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = "down";
  }
  const dbMs = Date.now() - started;
  let redis = process.env.REDIS_URL ? "unknown" : "not configured (in-process queue)";
  let queue: Record<string, number> | null = null;
  if (process.env.REDIS_URL) {
    try {
      const { Queue } = await import("bullmq");
      const u = new URL(process.env.REDIS_URL);
      const q = new Queue("assignment-imports", { connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, db: Number(u.pathname.slice(1) || 0), maxRetriesPerRequest: 1, connectTimeout: 2000 } });
      queue = await Promise.race([q.getJobCounts("waiting", "active", "failed", "delayed"), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500))]);
      await q.close();
      redis = "ok";
    } catch {
      redis = "unreachable";
    }
  }
  const [pendingEmails, failedEmails, stuckImports, stuckReports, migrations] = await Promise.all([
    prisma.notification.count({ where: { emailStatus: "PENDING" } }),
    prisma.notification.count({ where: { emailStatus: "FAILED" } }),
    prisma.assignmentImport.count({ where: { status: "PROCESSING", updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } } }),
    prisma.clientReport.count({ where: { status: "PROCESSING", updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } } }),
    prisma.$queryRaw<{ name: string; at: Date }[]>`SELECT migration_name AS name, finished_at AS at FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`,
  ]);
  return { db, dbMs, redis, queue, pendingEmails, failedEmails, stuckJobs: stuckImports + stuckReports, lastMigration: migrations[0]?.name ?? null, smtp: process.env.SMTP_HOST ? "configured" : "not configured" };
}

export async function dashboardStats(actor: Actor) {
  const pScope = projectScope(actor);
  const recentProjects = await prisma.project.findMany({ where: pScope, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, code: true, name: true, status: true, client: { select: { name: true } } } });
  const base = { role: actor.role, recentProjects };

  switch (actor.role) {
    case "SUPER_ADMIN":
    case "ADMIN": {
      const data = await cached(`dash:admin`, 30_000, async () => {
        const [candidates, pendingCandidates, vendors, pendingVendors, projectsByStatus, users, work, cand, vend, revenue, unmapped, failedImports, failedReports, imports] = await Promise.all([
          prisma.candidate.count({ where: { deletedAt: null } }),
          prisma.candidate.count({ where: { deletedAt: null, status: "PENDING_APPROVAL" } }),
          prisma.vendor.count({ where: { deletedAt: null } }),
          prisma.vendor.count({ where: { deletedAt: null, status: "PENDING_APPROVAL" } }),
          prisma.project.groupBy({ by: ["status"], _count: { _all: true } }),
          prisma.user.groupBy({ by: ["role"], where: { status: "ACTIVE" }, _count: { _all: true } }),
          workTotals({}),
          moneyFor({ recipientType: "CANDIDATE" }, { recipientType: "CANDIDATE" }, { recipientType: "CANDIDATE" }),
          moneyFor({ recipientType: "VENDOR" }, { recipientType: "VENDOR" }, { recipientType: "VENDOR" }),
          prisma.payoutLine.aggregate({ where: { ...LIVE_LINE, recipientType: "CLIENT" }, _sum: { amount: true } }),
          prisma.clientReportRow.groupBy({ by: ["projectId", "externalCandidateId"], where: { status: "UNMAPPED" } }),
          prisma.assignmentImport.count({ where: { OR: [{ status: "FAILED" }, { status: "PARTIALLY_SUCCESSFUL", failedCount: { gt: 0 } }] } }),
          prisma.clientReport.count({ where: { OR: [{ status: "FAILED" }, { status: "PARTIALLY_SUCCESSFUL", failedCount: { gt: 0 } }] } }),
          prisma.assignmentImport.aggregate({ where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, _count: { _all: true }, _sum: { totalRows: true, successCount: true, updatedCount: true, duplicateCount: true, failedCount: true } }),
        ]);
        const byStatus = Object.fromEntries(projectsByStatus.map((p) => [p.status, p._count._all]));
        const rev = D(revenue._sum.amount);
        return {
          candidates, pendingCandidates, vendors, pendingVendors, projectsByStatus: byStatus,
          projects: projectsByStatus.reduce((a, p) => a + p._count._all, 0),
          users: Object.fromEntries(users.map((u) => [u.role, u._count._all])),
          work,
          money: {
            revenue: rev.toString(), candidatePayable: cand.earned, vendorPayable: vend.earned,
            margin: rev.sub(new Prisma.Decimal(cand.earned)).sub(new Prisma.Decimal(vend.earned)).toString(),
            paid: new Prisma.Decimal(cand.paid).add(vend.paid).toString(), pending: new Prisma.Decimal(cand.pending).add(vend.pending).toString(),
          },
          unmappedIds: unmapped.length, failedImports: failedImports + failedReports,
          bulk30d: { imports: imports._count._all, rows: imports._sum.totalRows ?? 0, created: imports._sum.successCount ?? 0, updated: imports._sum.updatedCount ?? 0, duplicates: imports._sum.duplicateCount ?? 0, failed: imports._sum.failedCount ?? 0 },
        };
      });
      const extra = actor.role === "SUPER_ADMIN"
        ? {
            health: await systemHealth(),
            audit: await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, action: true, entityType: true, createdAt: true, actor: { select: { name: true } } } }),
          }
        : {};
      // The figures are cached for both admin roles: strip client revenue and margin for anyone but the Super Admin.
      const billing = can(actor.role, "billing:view");
      const money = billing ? data.money : { ...data.money, revenue: null, margin: null };
      return { ...base, kind: "admin" as const, superAdmin: actor.role === "SUPER_ADMIN", ...data, money, ...extra };
    }
    case "PROJECT_MANAGER": {
      const managed = (await prisma.projectManager.findMany({ where: { userId: actor.id }, select: { projectId: true } })).map((m) => m.projectId);
      const [projectsByStatus, candidates, vendors, work, financials] = await Promise.all([
        prisma.project.groupBy({ by: ["status"], where: { id: { in: managed } }, _count: { _all: true } }),
        prisma.candidateAssignment.findMany({ where: { projectId: { in: managed }, status: { not: "REMOVED" } }, distinct: ["candidateId"], select: { candidateId: true } }),
        prisma.vendorAssignment.count({ where: { projectId: { in: managed }, status: { not: "REMOVED" } } }),
        workTotals({ projectId: { in: managed } }),
        projectFinancials(managed),
      ]);
      const pmFinancials = financials.map((f) => (can(actor.role, "billing:view") ? f : { ...f, revenue: null, margin: null }));
      return { ...base, kind: "pm" as const, projects: managed.length, projectsByStatus: Object.fromEntries(projectsByStatus.map((p) => [p.status, p._count._all])), candidates: candidates.length, vendors, work, financials: pmFinancials };
    }
    case "FINANCE": {
      const { financeDashboard } = await import("./finance");
      const [fin, recent] = await Promise.all([
        financeDashboard(actor),
        prisma.paymentTransaction.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, code: true, amount: true, paymentDate: true, recipientType: true, payable: { select: { id: true, code: true, candidate: { select: { fullName: true } }, vendor: { select: { name: true } } } } } }),
      ]);
      return { ...base, kind: "finance" as const, fin, recent: recent.map((t) => ({ ...t, amount: t.amount.toString() })) };
    }
    case "VENDOR": {
      if (!actor.vendorId) return { ...base, kind: "vendor" as const, vendor: null };
      const vendorId = actor.vendorId;
      const [vendor, team, projects, work, money, perCandidate, payables, txns] = await Promise.all([
        prisma.vendor.findUnique({ where: { id: vendorId }, select: { code: true, name: true, status: true, contactPerson: true, email: true } }),
        prisma.candidate.groupBy({ by: ["status"], where: { vendorId, deletedAt: null }, _count: { _all: true } }),
        prisma.vendorAssignment.findMany({ where: { vendorId, status: { not: "REMOVED" }, project: { status: { not: "DRAFT" } } }, select: { project: { select: { id: true, code: true, name: true, status: true } } } }),
        workTotals(workScope(actor)),
        moneyFor({ recipientType: "VENDOR", vendorId }, { recipientType: "VENDOR", vendorId }, { recipientType: "VENDOR", vendorId }),
        prisma.workRecord.groupBy({ by: ["candidateId"], where: { vendorId }, _sum: { submittedQty: true, approvedQty: true, rejectedQty: true, reworkQty: true, finalApprovedQty: true, vendorPayout: true, teamPayout: true }, _count: { _all: true } }),
        prisma.payable.findMany({ where: { vendorId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, code: true, status: true, finalPayable: true, paidAmount: true, pendingAmount: true, project: { select: { code: true } } } }),
        prisma.paymentTransaction.findMany({ where: { vendorId }, orderBy: { paymentDate: "desc" }, take: 10, select: { id: true, code: true, amount: true, paymentDate: true, method: true } }),
      ]);
      const names = await prisma.candidate.findMany({ where: { id: { in: perCandidate.map((p) => p.candidateId) } }, select: { id: true, code: true, fullName: true } });
      return {
        ...base, kind: "vendor" as const, vendor,
        team: Object.fromEntries(team.map((t) => [t.status, t._count._all])), teamSize: team.reduce((a, t) => a + t._count._all, 0),
        projects: projects.map((p) => p.project), work, money,
        perCandidate: perCandidate.map((p) => ({ candidate: names.find((n) => n.id === p.candidateId), records: p._count._all, submitted: s(p._sum.submittedQty), approved: s(p._sum.approvedQty), rejected: s(p._sum.rejectedQty), rework: s(p._sum.reworkQty), finalApproved: s(p._sum.finalApprovedQty), vendorPayout: s(p._sum.vendorPayout), teamPayout: s(p._sum.teamPayout) })),
        payables: payables.map((p) => ({ ...p, finalPayable: p.finalPayable.toString(), paidAmount: p.paidAmount.toString(), pendingAmount: p.pendingAmount.toString() })),
        txns: txns.map((t) => ({ ...t, amount: t.amount.toString() })),
      };
    }
    case "CANDIDATE": {
      if (!actor.candidateId) return { ...base, kind: "candidate" as const, candidate: null };
      const candidateId = actor.candidateId;
      const [candidate, assignments, work, money, payables, txns] = await Promise.all([
        prisma.candidate.findUnique({ where: { id: candidateId }, select: { code: true, fullName: true, status: true, bankAccountNumber: true, upiId: true, vendor: { select: { name: true, code: true } }, languages: { select: { language: { select: { name: true } } } } } }),
        prisma.candidateAssignment.findMany({
          where: { candidateId, status: { not: "REMOVED" }, project: { status: { not: "DRAFT" } } },
          include: { project: { select: { id: true, code: true, name: true, status: true, currency: true } }, language: { select: { name: true } }, workType: { select: { name: true } }, platform: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        }),
        workTotals({ candidateId }),
        moneyFor({ recipientType: "CANDIDATE", candidateId }, { recipientType: "CANDIDATE", candidateId }, { recipientType: "CANDIDATE", candidateId }),
        prisma.payable.findMany({ where: { candidateId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, code: true, status: true, finalPayable: true, paidAmount: true, pendingAmount: true, project: { select: { code: true } } } }),
        prisma.paymentTransaction.findMany({ where: { candidateId }, orderBy: { paymentDate: "desc" }, take: 10, select: { id: true, code: true, amount: true, paymentDate: true, method: true } }),
      ]);
      // A vendor's candidate is paid by the vendor, not TSB: show the vendor's ledger instead.
      const team = candidate?.vendor ? await myTeamEarnings(actor) : null;
      const teamMoney = team?.vendor ? { earned: team.totals.earned, paid: team.totals.paid, pending: team.totals.pending, payable: team.totals.earned } : null;
      return {
        ...base, kind: "candidate" as const,
        paidBy: candidate?.vendor?.name ?? null,
        candidate: candidate && { code: candidate.code, fullName: candidate.fullName, status: candidate.status, vendor: candidate.vendor, languages: candidate.languages.map((l) => l.language.name), paymentOnFile: !!(candidate.bankAccountNumber || candidate.upiId) },
        assignments: assignments.map((a) => ({ id: a.id, code: a.code, status: a.status, externalCandidateId: a.externalCandidateId, platform: a.platform?.name ?? null, language: a.language.name, workType: a.workType.name, project: a.project })),
        work, money: teamMoney ?? money,
        payables: teamMoney ? [] : payables.map((p) => ({ ...p, finalPayable: p.finalPayable.toString(), paidAmount: p.paidAmount.toString(), pendingAmount: p.pendingAmount.toString() })),
        txns: team?.vendor ? team.payments.map((t) => ({ id: t.id, code: t.reference ?? "—", amount: t.amount, paymentDate: t.paidOn, method: t.method ?? "" })) : txns.map((t) => ({ ...t, amount: t.amount.toString() })),
      };
    }
  }
}
export type DashboardStats = Awaited<ReturnType<typeof dashboardStats>>;
