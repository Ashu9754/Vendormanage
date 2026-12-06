import { authed } from "@/lib/api";
import { reextractReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** Re-run extraction on the stored original file (unconfirmed reports only). */
export const POST = authed<P<"id">>(async ({ actor, meta, ctx }) => reextractReport(actor, (await ctx.params).id, meta));
