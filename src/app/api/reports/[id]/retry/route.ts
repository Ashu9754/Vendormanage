import { authed, readJson } from "@/lib/api";
import { retryReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => retryReport(actor, (await ctx.params).id, await readJson(req), meta));
