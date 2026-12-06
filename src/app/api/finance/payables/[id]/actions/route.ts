import { authed, readJson } from "@/lib/api";
import { payableAction } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { action: approve | hold | release | cancel, remarks? } */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => payableAction(actor, (await ctx.params).id, await readJson(req), meta));
