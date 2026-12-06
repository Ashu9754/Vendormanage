import { authed, readJson } from "@/lib/api";
import { editImportRow } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"id" | "rowId">>(async ({ req, actor, meta, ctx }) => {
  const { id, rowId } = await ctx.params;
  return editImportRow(actor, id, rowId, await readJson(req), meta);
});
