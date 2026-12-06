import { authed, readJson } from "@/lib/api";
import { qcAction } from "@/lib/services/work";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { action, quantity?, remarks?, finalApprovedQty?, clientAmount? } — see QC_ACTIONS */
export const POST = authed<P<"id">>(async ({ req, actor, ctx }) => qcAction(actor, (await ctx.params).id, await readJson(req)));
