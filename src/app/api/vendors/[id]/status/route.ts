import { authed, readJson } from "@/lib/api";
import { changeVendorStatus } from "@/lib/services/vendors";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  changeVendorStatus(actor, (await ctx.params).id, await readJson(req), meta),
);
