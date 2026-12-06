import { authed, readJson } from "@/lib/api";
import { deleteVendor, getVendor, updateVendor } from "@/lib/services/vendors";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getVendor(actor, (await ctx.params).id));
export const PATCH = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  updateVendor(actor, (await ctx.params).id, await readJson(req), meta),
);
export const DELETE = authed<P<"id">>(async ({ actor, meta, ctx }) => {
  await deleteVendor(actor, (await ctx.params).id, meta);
  return { ok: true };
});
