import { authed, readJson } from "@/lib/api";
import { editReportRow } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"id" | "rowId">>(async ({ req, actor, meta, ctx }) => {
  const { id, rowId } = await ctx.params;
  return editReportRow(actor, id, rowId, await readJson(req), meta);
});
