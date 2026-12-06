import { authed, readJson } from "@/lib/api";
import { recordPayment } from "@/lib/services/finance";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** { amount, paymentDate, method, transactionReference?, idempotencyKey?, remarks? } */
export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) => {
  const r = await recordPayment(actor, (await ctx.params).id, await readJson(req), meta);
  return Response.json(r, { status: r.duplicate ? 200 : 201 });
});
