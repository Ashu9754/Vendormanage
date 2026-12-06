import { authed, readJson } from "@/lib/api";
import { validateReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => validateReport(actor, (await ctx.params).id, await readJson(req), meta));
