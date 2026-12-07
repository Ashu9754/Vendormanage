import { authed, readJson } from "@/lib/api";
import { voidTeamPayment } from "@/lib/services/team-payouts";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** Vendor only: { reason } — voids a mistaken payment entry. */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => voidTeamPayment(actor, (await ctx.params).id, await readJson(req), meta));
