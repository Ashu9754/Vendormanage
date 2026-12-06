import { authed } from "@/lib/api";
import { getBatch } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getBatch(actor, (await ctx.params).id));
