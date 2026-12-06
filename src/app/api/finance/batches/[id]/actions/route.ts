import { authed, readJson } from "@/lib/api";
import { batchAction } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { action: approve | cancel | remove_item, itemId? } */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => batchAction(actor, (await ctx.params).id, await readJson(req), meta));
