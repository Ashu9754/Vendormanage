import { authed } from "@/lib/api";
import { retireRate } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, meta, ctx }) => retireRate(actor, (await ctx.params).id, meta));
