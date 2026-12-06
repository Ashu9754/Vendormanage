import { authed, readJson } from "@/lib/api";
import { deleteTemplate, saveTemplate } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"id">>(async ({ req, actor, ctx }) => saveTemplate(actor, { ...((await readJson(req)) as Record<string, unknown>), id: (await ctx.params).id }));
export const DELETE = authed<P<"id">>(async ({ actor, ctx }) => {
  await deleteTemplate(actor, (await ctx.params).id);
  return { ok: true };
});
