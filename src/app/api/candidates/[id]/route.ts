import { authed, readJson } from "@/lib/api";
import { deleteCandidate, getCandidate, updateCandidate } from "@/lib/services/candidates";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getCandidate(actor, (await ctx.params).id));
export const PATCH = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  updateCandidate(actor, (await ctx.params).id, await readJson(req), meta),
);
export const DELETE = authed<P<"id">>(async ({ actor, meta, ctx }) => {
  await deleteCandidate(actor, (await ctx.params).id, meta);
  return { ok: true };
});
