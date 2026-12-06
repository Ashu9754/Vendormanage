import { authed } from "@/lib/api";
import { getReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getReport(actor, (await ctx.params).id));
