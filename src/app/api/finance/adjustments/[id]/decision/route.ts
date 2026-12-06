import { authed, readJson } from "@/lib/api";
import { decideAdjustment } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { decision: approve | reject, note?, payableId? } — approver must not be the creator */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => decideAdjustment(actor, (await ctx.params).id, await readJson(req), meta));
