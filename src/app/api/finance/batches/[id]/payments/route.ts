import { authed, readJson } from "@/lib/api";
import { recordBatchPayments } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { paymentDate, method, items: [{ itemId, transactionReference? }] } */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => recordBatchPayments(actor, (await ctx.params).id, await readJson(req), meta));
