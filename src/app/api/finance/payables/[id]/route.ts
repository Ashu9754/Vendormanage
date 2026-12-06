import { authed } from "@/lib/api";
import { getPayable } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getPayable(actor, (await ctx.params).id));
