import { authed, readJson } from "@/lib/api";
import { setTeamRate } from "@/lib/services/team-payouts";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** Vendor only: { teamRate: number | null } for one of its candidates' assignments. */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => setTeamRate(actor, (await ctx.params).id, await readJson(req), meta));
