import type { Prisma } from "@prisma/client";
import type { Db } from "../db";
import { can, type Actor } from "../rbac";
import { effectiveRates, type Rates } from "../work/core";
import type { FieldError, ParsedReportRow } from "./fields";
import { ExternalIdResolver, type MappedAssignment } from "./resolver";

interface ProjectInfo {
  id: string;
  code: string;
  status: string;
  managerIds: Set<string>;
  candidateRate: Prisma.Decimal;
  vendorRate: Prisma.Decimal;
  clientBillingRate: Prisma.Decimal;
}

export interface ReportRowContext {
  projects: Map<string, ProjectInfo>; // by upper-case code
  languages: Map<string, { id: string; name: string }>;
  platforms: Map<string, { id: string; name: string }>;
  resolver: ExternalIdResolver;
}

const low = (s: string) => s.trim().toLowerCase();

export async function buildReportRowContext(db: Db, rows: ParsedReportRow[]): Promise<ReportRowContext> {
  const codes = [...new Set(rows.map((r) => r.projectCode.trim().toUpperCase()).filter(Boolean))];
  const [projects, languages, platforms] = await Promise.all([
    db.project.findMany({ where: { code: { in: codes } }, select: { id: true, code: true, status: true, candidateRate: true, vendorRate: true, clientBillingRate: true, managers: { select: { userId: true } } } }),
    db.language.findMany(),
    db.platform.findMany(),
  ]);
  const ctx: ReportRowContext = { projects: new Map(), languages: new Map(), platforms: new Map(), resolver: new ExternalIdResolver() };
  for (const p of projects) ctx.projects.set(p.code.toUpperCase(), { ...p, managerIds: new Set(p.managers.map((m) => m.userId)) });
  for (const l of languages) {
    ctx.languages.set(low(l.name), l);
    ctx.languages.set(low(l.code), l);
  }
  for (const p of platforms) ctx.platforms.set(low(p.name), p);
  const pairs = rows.flatMap((r) => {
    const p = ctx.projects.get(r.projectCode.trim().toUpperCase());
    return p && r.externalId ? [{ projectId: p.id, externalId: r.externalId }] : [];
  });
  ctx.resolver = await ExternalIdResolver.load(db, pairs);
  return ctx;
}

export type RowResolution =
  | { kind: "OK"; projectId: string; platformId: string | null; assignment: MappedAssignment; rates: Rates }
  | { kind: "UNMAPPED"; projectId: string; platformId: string | null; message: string }
  | { kind: "ERROR"; projectId: string | null; platformId: string | null; errors: FieldError[] };

export function resolveReportRow(ctx: ReportRowContext, actor: Actor, r: ParsedReportRow): RowResolution {
  const errors: FieldError[] = [];
  const project = ctx.projects.get(r.projectCode.trim().toUpperCase());
  if (!project) return { kind: "ERROR", projectId: null, platformId: null, errors: [{ field: "projectCode", message: `Project "${r.projectCode}" does not exist` }] };
  const canImport = can(actor.role, "assignment:manage_all") || (actor.role === "PROJECT_MANAGER" && project.managerIds.has(actor.id));
  if (actor.status !== "ACTIVE" || !canImport) errors.push({ field: "projectCode", message: `You are not authorised to import work for ${project.code}` });
  if (project.status === "ARCHIVED") errors.push({ field: "projectCode", message: `Project ${project.code} is archived` });
  let platformId: string | null = null;
  if (r.platform) {
    const pl = ctx.platforms.get(low(r.platform));
    if (!pl) errors.push({ field: "platform", message: `External platform "${r.platform}" is not recognised` });
    else platformId = pl.id;
  }
  let languageId: string | null = null;
  if (r.language) {
    const l = ctx.languages.get(low(r.language));
    if (!l) errors.push({ field: "language", message: `Language "${r.language}" is not recognised` });
    else languageId = l.id;
  }
  if (errors.length) return { kind: "ERROR", projectId: project.id, platformId, errors };

  const res = ctx.resolver.resolve({ projectId: project.id, externalId: r.externalId, platformId, languageId, languageLabel: r.language });
  if (res.kind === "UNMAPPED") return { kind: "UNMAPPED", projectId: project.id, platformId, message: res.reason };
  if (res.kind === "INVALID") return { kind: "ERROR", projectId: project.id, platformId, errors: [{ field: res.field === "platform" ? "platform" : res.field === "language" ? "language" : "externalCandidateId", message: res.message }] };
  return { kind: "OK", projectId: project.id, platformId, assignment: res.assignment, rates: effectiveRates(res.assignment, project) };
}
