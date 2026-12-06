import { authed, searchParamsObject } from "@/lib/api";
import { listImportRows } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ req, actor, ctx }) => listImportRows(actor, (await ctx.params).id, searchParamsObject(req)));
