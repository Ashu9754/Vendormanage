import { authed } from "@/lib/api";
import { getImport } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getImport(actor, (await ctx.params).id));
