/**
 * Global search across Candidate ID/name, Vendor ID/name, Project ID, Assignment
 * ID, External platform ID and Task ID — each group restricted to what the
 * actor may see (same scope functions as the list pages).
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { can, type Actor } from "../rbac";
import { parse } from "../validation/parse";
import { candidateScope } from "./candidates";
import { projectScope } from "./projects";
import { vendorScope } from "./vendors";
import { workScope } from "./work";

const opt = z.string().trim().max(100).optional().transform((v) => v || undefined);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined).transform((v) => (v ? new Date(`${v}T00:00:00Z`) : undefined));
export const searchSchema = z.object({
  q: z.string().trim().max(100).default(""),
  projectId: opt, clientId: opt, vendorId: opt, languageId: opt, workTypeId: opt, managerId: opt,
  status: opt, paymentStatus: opt, from: date, to: date,
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

function assignmentScope(actor: Actor): Prisma.CandidateAssignmentWhereInput {
  if (can(actor.role, "candidate:read_all") && actor.role !== "PROJECT_MANAGER") return {};
  if (actor.role === "PROJECT_MANAGER") return { project: { managers: { some: { userId: actor.id } } } };
  if (actor.role === "VENDOR") return { vendorId: actor.vendorId ?? "__none__" };
  if (actor.role === "CANDIDATE") return { candidateId: actor.candidateId ?? "__none__" };
  return { id: "__none__" };
}

export async function globalSearch(actor: Actor, raw: unknown) {
  const f = parse(searchSchema, raw);
  const q = f.q;
  const hasFilter = !!(f.projectId || f.clientId || f.vendorId || f.languageId || f.workTypeId || f.managerId || f.status || f.paymentStatus || f.from || f.to);
  if (q.length < 2 && !hasFilter) return { q, groups: [], total: 0 };
  const ci = { contains: q, mode: "insensitive" as const };
  const range = f.from || f.to ? { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } : undefined;
  const internal = !["VENDOR", "CANDIDATE"].includes(actor.role);

  const projectFilter: Prisma.ProjectWhereInput = {
    ...(f.projectId ? { id: f.projectId } : {}), ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(f.managerId ? { managers: { some: { userId: f.managerId } } } : {}),
    ...(f.languageId ? { languages: { some: { languageId: f.languageId } } } : {}),
    ...(f.workTypeId ? { workTypes: { some: { workTypeId: f.workTypeId } } } : {}),
    ...(f.vendorId ? { vendorAssignments: { some: { vendorId: f.vendorId } } } : {}),
  };
  const asgProject: Prisma.CandidateAssignmentWhereInput = Object.keys(projectFilter).length ? { project: projectFilter } : {};

  const tasks: Promise<{ key: string; label: string; items: { id: string; title: string; subtitle: string; href: string; status?: string }[] }>[] = [];

  if (can(actor.role, "candidate:read_all") || actor.role === "VENDOR" || actor.role === "CANDIDATE")
    tasks.push(
      prisma.candidate.findMany({
        where: {
          AND: [candidateScope(actor),
            q ? { OR: [{ code: ci }, { fullName: ci }, { email: ci }, { mobile: { contains: q } }] } : {},
            f.vendorId ? { vendorId: f.vendorId } : {}, f.languageId ? { languages: { some: { languageId: f.languageId } } } : {},
            f.status ? { status: f.status as Prisma.EnumCandidateStatusFilter["equals"] } : {},
            Object.keys(projectFilter).length ? { assignments: { some: { project: projectFilter } } } : {},
            range ? { createdAt: range } : {}],
        },
        select: { id: true, code: true, fullName: true, city: true, status: true, vendor: { select: { name: true } } },
        take: f.limit, orderBy: { code: "asc" },
      }).then((r) => ({ key: "candidates", label: "Candidates", items: r.map((c) => ({ id: c.id, title: `${c.fullName}`, subtitle: `${c.code} · ${c.city}${c.vendor ? ` · ${c.vendor.name}` : ""}`, href: `/candidates/${c.id}`, status: c.status })) })),
    );

  if (can(actor.role, "vendor:read_all") || actor.role === "VENDOR")
    tasks.push(
      prisma.vendor.findMany({
        where: { AND: [vendorScope(actor), q ? { OR: [{ code: ci }, { name: ci }, { contactPerson: ci }, { gstin: ci }] } : {}, f.vendorId ? { id: f.vendorId } : {}, f.status ? { status: f.status as Prisma.EnumVendorStatusFilter["equals"] } : {}, Object.keys(projectFilter).length ? { assignments: { some: { project: projectFilter } } } : {}] },
        select: { id: true, code: true, name: true, contactPerson: true, status: true }, take: f.limit, orderBy: { code: "asc" },
      }).then((r) => ({ key: "vendors", label: "Vendors", items: r.map((v) => ({ id: v.id, title: v.name, subtitle: `${v.code} · ${v.contactPerson}`, href: `/vendors/${v.id}`, status: v.status })) })),
    );

  tasks.push(
    prisma.project.findMany({
      where: { AND: [projectScope(actor), q ? { OR: [{ code: ci }, { name: ci }, { client: { name: ci } }] } : {}, projectFilter, f.status ? { status: f.status as Prisma.EnumProjectStatusFilter["equals"] } : {}, range ? { createdAt: range } : {}] },
      select: { id: true, code: true, name: true, status: true, client: { select: { name: true } } }, take: f.limit, orderBy: { code: "asc" },
    }).then((r) => ({ key: "projects", label: "Projects", items: r.map((p) => ({ id: p.id, title: p.name, subtitle: `${p.code} · ${p.client.name}`, href: `/projects/${p.id}`, status: p.status })) })),
  );

  tasks.push(
    prisma.candidateAssignment.findMany({
      where: {
        AND: [assignmentScope(actor), q ? { OR: [{ code: ci }, { externalCandidateId: ci }, { candidate: { code: ci } }, { candidate: { fullName: ci } }] } : {}, asgProject,
          f.vendorId ? { vendorId: f.vendorId } : {}, f.languageId ? { languageId: f.languageId } : {}, f.workTypeId ? { workTypeId: f.workTypeId } : {},
          f.status ? { status: f.status as Prisma.EnumAssignmentStatusFilter["equals"] } : {}, range ? { assignmentDate: range } : {}],
      },
      select: { id: true, code: true, externalCandidateId: true, status: true, projectId: true, project: { select: { code: true } }, candidate: { select: { code: true, fullName: true } }, language: { select: { name: true } }, platform: { select: { name: true } } },
      take: f.limit, orderBy: { code: "asc" },
    }).then((r) => ({ key: "assignments", label: "Assignments & external IDs", items: r.map((a) => ({ id: a.id, title: `${a.code} · ${a.externalCandidateId}`, subtitle: `${a.candidate.fullName} (${a.candidate.code}) · ${a.project.code} · ${a.language.name}${a.platform ? ` · ${a.platform.name}` : ""}`, href: `/projects/${a.projectId}?q=${encodeURIComponent(a.code)}`, status: a.status })) })),
  );

  tasks.push(
    prisma.workRecord.findMany({
      where: {
        AND: [workScope(actor), q ? { OR: [{ code: ci }, { taskRef: ci }, { assignment: { externalCandidateId: ci } }] } : {},
          f.projectId ? { projectId: f.projectId } : {}, f.clientId ? { project: { clientId: f.clientId } } : {}, f.managerId ? { project: { managers: { some: { userId: f.managerId } } } } : {},
          f.vendorId ? { vendorId: f.vendorId } : {}, f.languageId ? { languageId: f.languageId } : {}, f.workTypeId ? { workTypeId: f.workTypeId } : {},
          f.status ? { status: f.status as Prisma.EnumWorkStatusFilter["equals"] } : {}, range ? { workDate: range } : {}],
      },
      select: { id: true, code: true, taskRef: true, status: true, workDate: true, project: { select: { code: true } }, candidate: { select: { fullName: true } } },
      take: f.limit, orderBy: { workDate: "desc" },
    }).then((r) => ({ key: "work", label: "Work records & task IDs", items: r.map((w) => ({ id: w.id, title: `${w.code}${w.taskRef ? ` · ${w.taskRef}` : ""}`, subtitle: `${w.candidate.fullName} · ${w.project.code} · ${w.workDate.toISOString().slice(0, 10)}`, href: `/work/${w.id}`, status: w.status })) })),
  );

  if (can(actor.role, "finance:view"))
    tasks.push(
      prisma.payable.findMany({
        where: {
          AND: [q ? { OR: [{ code: ci }, { candidate: { code: ci } }, { candidate: { fullName: ci } }, { vendor: { code: ci } }, { vendor: { name: ci } }, { transactions: { some: { code: ci } } }] } : {},
            f.projectId ? { projectId: f.projectId } : {}, f.vendorId ? { vendorId: f.vendorId } : {}, f.paymentStatus ? { status: f.paymentStatus as Prisma.EnumPayableStatusFilter["equals"] } : {}, range ? { createdAt: range } : {}],
        },
        select: { id: true, code: true, status: true, pendingAmount: true, currency: true, project: { select: { code: true } }, candidate: { select: { fullName: true } }, vendor: { select: { name: true } } },
        take: f.limit, orderBy: { createdAt: "desc" },
      }).then((r) => ({ key: "payments", label: "Payments", items: r.map((p) => ({ id: p.id, title: `${p.code} · ${p.candidate?.fullName ?? p.vendor?.name}`, subtitle: `${p.project.code} · pending ${p.currency} ${p.pendingAmount.toFixed(2)}`, href: `/finance/payments/${p.id}`, status: p.status })) })),
    );

  const groups = (await Promise.all(tasks)).filter((g) => g.items.length);
  void internal;
  return { q, groups, total: groups.reduce((a, g) => a + g.items.length, 0) };
}
