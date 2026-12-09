/**
 * External ID → assignment resolution.
 *
 * Rules (non-negotiable):
 *  - Resolution is an exact lookup of (project, external candidate ID) against
 *    existing assignments. There is no fuzzy matching, no name matching and no
 *    "closest candidate" guess — an unknown ID is UNMAPPED and goes to the queue.
 *  - External IDs are scoped per project (the same person may have different
 *    IDs on different projects) and never replace the TSB Candidate ID.
 */
import type { Db } from "../db";

export interface MappedAssignment {
  id: string;
  code: string;
  projectId: string;
  candidateId: string;
  candidateCode: string;
  vendorId: string | null;
  languageId: string;
  languageName: string;
  workTypeId: string;
  platformId: string | null;
  externalCandidateId: string;
  status: string;
  candidateRate: string | null;
  vendorRate: string | null;
  clientBillingRate: string | null;
}

export type Resolution =
  | { kind: "MAPPED"; assignment: MappedAssignment }
  | { kind: "UNMAPPED"; reason: string }
  | { kind: "INVALID"; field: "externalCandidateId" | "language" | "platform"; message: string };

/** Exact (case-sensitive, trimmed) match only — "hin-1" and "HIN-1" are different IDs. */
const key = (projectId: string, ext: string) => `${projectId}|${ext.trim()}`;

export class ExternalIdResolver {
  private byKey = new Map<string, MappedAssignment>();

  /** Preloads every assignment that could match the given (project, external ID) pairs in one query. */
  static async load(db: Db, pairs: { projectId: string; externalId: string }[]) {
    const r = new ExternalIdResolver();
    const projectIds = [...new Set(pairs.map((p) => p.projectId))];
    const exts = [...new Set(pairs.map((p) => p.externalId.trim()))].filter(Boolean);
    if (!projectIds.length || !exts.length) return r;
    const rows = await db.candidateAssignment.findMany({
      where: { projectId: { in: projectIds }, externalCandidateId: { in: exts } },
      include: { candidate: { select: { code: true } }, language: { select: { name: true } } },
    });
    for (const a of rows) {
      if (!a.externalCandidateId) continue;
      r.byKey.set(key(a.projectId, a.externalCandidateId), {
        id: a.id, code: a.code, projectId: a.projectId, candidateId: a.candidateId, candidateCode: a.candidate.code, vendorId: a.vendorId,
        languageId: a.languageId, languageName: a.language.name, workTypeId: a.workTypeId, platformId: a.platformId,
        externalCandidateId: a.externalCandidateId, status: a.status,
        candidateRate: a.candidateRate?.toString() ?? null, vendorRate: a.vendorRate?.toString() ?? null, clientBillingRate: a.clientBillingRate?.toString() ?? null,
      });
    }
    return r;
  }

  resolve(input: { projectId: string; externalId: string; platformId?: string | null; languageId?: string | null; languageLabel?: string }): Resolution {
    const a = this.byKey.get(key(input.projectId, input.externalId));
    if (!a) return { kind: "UNMAPPED", reason: `External ID ${input.externalId} is not mapped to any assignment on this project` };
    if (input.platformId && a.platformId && input.platformId !== a.platformId)
      return { kind: "INVALID", field: "platform", message: `External ID ${a.externalCandidateId} is mapped on a different platform (assignment ${a.code})` };
    if (input.languageId && input.languageId !== a.languageId)
      return {
        kind: "INVALID",
        field: "language",
        message: `External ID ${a.externalCandidateId} is mapped to ${a.languageName} (${a.code} · ${a.candidateCode}), but the report says ${input.languageLabel ?? "another language"}`,
      };
    if (a.status === "REMOVED")
      return { kind: "INVALID", field: "externalCandidateId", message: `External ID ${a.externalCandidateId} belongs to removed assignment ${a.code}; reactivate it first` };
    return { kind: "MAPPED", assignment: a };
  }
}
