import { authed, readJson } from "@/lib/api";
import { resolveUnmapped } from "@/lib/services/external-ids";

/** { action: "link", assignmentId, confirmReplace? } | { action: "create", candidateId, languageId, workTypeId } | { action: "dismiss", reason } + projectId, externalCandidateId, platformId? */
export const POST = authed(async ({ req, actor }) => resolveUnmapped(actor, await readJson(req)));
