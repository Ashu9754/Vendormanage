import { authed, readJson } from "@/lib/api";
import { changeCandidateStatus } from "@/lib/services/candidates";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  changeCandidateStatus(actor, (await ctx.params).id, await readJson(req), meta),
);
