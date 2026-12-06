import { authed } from "@/lib/api";
import { resumeImport } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, meta, ctx }) => resumeImport(actor, (await ctx.params).id, meta));
