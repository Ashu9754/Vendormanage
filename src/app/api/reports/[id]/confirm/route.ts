import { authed } from "@/lib/api";
import { confirmReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, meta, ctx }) => confirmReport(actor, (await ctx.params).id, meta));
