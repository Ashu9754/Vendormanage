import { authed, readJson } from "@/lib/api";
import { validateImport } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => validateImport(actor, (await ctx.params).id, await readJson(req), meta));
