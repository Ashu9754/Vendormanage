import { authed } from "@/lib/api";
import { confirmImport } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, meta, ctx }) => confirmImport(actor, (await ctx.params).id, meta));
