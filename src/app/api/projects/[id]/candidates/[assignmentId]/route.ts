import { authed, readJson } from "@/lib/api";
import { setCandidateAssignmentStatus } from "@/lib/services/projects";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"id" | "assignmentId">>(async ({ req, actor, meta, ctx }) => {
  const { id, assignmentId } = await ctx.params;
  await setCandidateAssignmentStatus(actor, id, assignmentId, await readJson(req), meta);
  return { ok: true };
});
