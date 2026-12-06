import { authed, readJson } from "@/lib/api";
import { manageVendorTeam } from "@/lib/services/vendors";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => {
  await manageVendorTeam(actor, (await ctx.params).id, await readJson(req), meta);
  return { ok: true };
});
