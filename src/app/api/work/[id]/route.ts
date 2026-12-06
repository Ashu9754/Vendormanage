import { authed } from "@/lib/api";
import { getWorkRecord } from "@/lib/services/work";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getWorkRecord(actor, (await ctx.params).id));
