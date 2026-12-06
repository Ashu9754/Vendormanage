import { authed, searchParamsObject } from "@/lib/api";
import { listReportRows } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ req, actor, ctx }) => listReportRows(actor, (await ctx.params).id, searchParamsObject(req)));
