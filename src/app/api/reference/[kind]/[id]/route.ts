import { z } from "zod";
import { authed, readJson } from "@/lib/api";
import { toggleReference } from "@/lib/services/reference";
import { parse } from "@/lib/validation/parse";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"kind" | "id">>(async ({ req, actor, meta, ctx }) => {
  const { kind, id } = await ctx.params;
  const { isActive } = parse(z.object({ isActive: z.boolean() }), await readJson(req));
  await toggleReference(actor, kind, id, isActive, meta);
  return { ok: true };
});
