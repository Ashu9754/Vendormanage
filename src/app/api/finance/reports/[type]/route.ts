import { authed, searchParamsObject } from "@/lib/api";
import { buildFinanceReport, exportFinanceReport } from "@/lib/finance/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** ?format=json|csv|xlsx|pdf & projectId, from, to, batchId */
export const GET = authed<P<"type">>(async ({ req, actor, ctx }) => {
  const { type } = await ctx.params;
  const sp = searchParamsObject(req);
  if (!sp.format || sp.format === "json") return buildFinanceReport(actor, type, sp);
  const f = await exportFinanceReport(actor, type, sp.format, sp);
  return new Response(new Uint8Array(f.buffer), {
    headers: { "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${f.fileName}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
});
